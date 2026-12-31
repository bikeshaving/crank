import {createElement, Portal, Raw, Renderer} from "./crank.js";
import type {Children, Context, ElementValue, RenderAdapter} from "./crank.js";
import {camelToKebabCase, formatStyleValue} from "./_css.js";
import {formatBoolean, getAttributeName} from "./_attrs.js";
import {fromReactName, fromReactValue, hasInnerHTML} from "./_react.js";
import {isSpecialProp} from "./_utils.js";

const voidTags = new Set([
	"area",
	"base",
	"br",
	"col",
	"command",
	"embed",
	"hr",
	"img",
	"input",
	"keygen",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr",
]);

function escape(text: string): string {
	return text.replace(/[&<>"']/g, (match) => {
		switch (match) {
			case "&":
				return "&amp;";
			case "<":
				return "&lt;";
			case ">":
				return "&gt;";
			case '"':
				return "&quot;";
			case "'":
				return "&#039;";
			default:
				return "";
		}
	});
}

function printStyleObject(style: Record<string, any>): string {
	const cssStrings = [];
	for (const [name, value] of Object.entries(style)) {
		if (value != null) {
			const cssName = camelToKebabCase(name);
			const cssValue = formatStyleValue(cssName, value);
			cssStrings.push(`${cssName}:${cssValue};`);
		}
	}

	return cssStrings.join("");
}

// class={{"foo bar": true, "baz": false}} syntax
function printClasses(value: Record<string, unknown>): string {
	return Object.keys(value)
		.filter((name) => value[name])
		.join(" ");
}

function printInnerHTML(props: Record<string, any>): string | undefined {
	if (!hasInnerHTML(props)) {
		return;
	}

	const name =
		props.innerHTML != null ? "innerHTML" : "dangerouslySetInnerHTML";
	const value = fromReactValue(name, props[name]);
	return value == null || value === false ? "" : String(value);
}

// The scope of the children of a select with a value, followed by the value. The
// options are printed before the select, so this is how they know of it.
const SELECT_SCOPE = "select:";

function printAttrs(
	tag: string,
	props: Record<string, any>,
	isSVG?: boolean,
): string {
	const attrs: string[] = [];
	for (let [name, value] of Object.entries(props)) {
		if (isSpecialProp(name)) {
			continue;
		}

		const domName = fromReactName(name, !!isSVG, false);
		if (domName !== name) {
			if (props[domName] != null) {
				continue;
			}

			name = domName;
		}

		if (
			name === "innerHTML" ||
			name.startsWith("prop:") ||
			// These are printed as the selected option and as text.
			((tag === "select" || tag === "textarea") &&
				(name === "value" || name === "defaultValue")) ||
			// The attribute has the current state if there is one.
			(/^default[A-Z]/.test(name) && props[getAttributeName(name)] != null)
		) {
			continue;
		} else if (name === "htmlFor") {
			if ("for" in props || value == null || value === false) {
				continue;
			}

			attrs.push(`for="${escape(String(value === true ? "" : value))}"`);
		} else if (name === "style") {
			if (typeof value === "string") {
				attrs.push(`style="${escape(value)}"`);
			} else if (typeof value === "object" && value !== null) {
				attrs.push(`style="${escape(printStyleObject(value))}"`);
			}
		} else if (name === "className") {
			if ("class" in props || (typeof value !== "string" && value !== true)) {
				continue;
			}

			attrs.push(`class="${escape(value === true ? "" : value)}"`);
		} else if (name === "class") {
			if (typeof value === "string" || value === true) {
				attrs.push(`class="${escape(value === true ? "" : value)}"`);
			} else if (typeof value === "object" && value !== null) {
				const classes = printClasses(value);
				if (classes) {
					attrs.push(`class="${escape(classes)}"`);
				}
			}
		} else {
			if (name.startsWith("attr:")) {
				name = name.slice("attr:".length);
			} else {
				name = getAttributeName(name);
			}

			if (typeof value === "boolean") {
				// true is kept for attributes which only have to be present
				value = formatBoolean(name, value) || value;
			}

			if (typeof value === "string") {
				attrs.push(`${escape(name)}="${escape(value)}"`);
			} else if (typeof value === "number") {
				attrs.push(`${escape(name)}="${value}"`);
			} else if (value === true) {
				attrs.push(`${escape(name)}`);
			}
		}
	}

	return attrs.join(" ");
}

/**
 * The equivalent of DOM Node for the HTML Renderer. Not to be confused with
 * the DOM's Text node. It's just an object with value string so that
 * we can reference the value of the HTML by reference, not value.
 */
interface TextNode {
	value?: string;
	raw?: string;
	// The opening tag of an element which has been written to a stream, and the
	// props it was printed from.
	open?: string;
	props?: Record<string, any>;
	// The children of an element whose value is only its tags. They are printed
	// when the element is read, because components inside it can refresh.
	children?: Array<TextNode | string>;
	// Defined once the element has been arranged.
	closing?: string;
	// The element which an element in a stream was opened in. It is only defined
	// until the element is closed.
	parent?: TextNode;
	// Whether the element is going to be written to a stream as a whole, so
	// nothing in it is written by itself.
	isHeld?: boolean;
	// Whether the element is in the late nodes of a stream.
	isLate?: boolean;
	// Whether a template starts or ends with this node.
	isTemplate?: boolean;
	// Returns what is written to a stream, if it is not the value.
	write?(): string;
}

/**
 * The scope of the children of an element in a stream, which is how the
 * adapter knows which element something is in.
 */
interface StreamScope {
	/** The scope in a render to a string. */
	name: string | undefined;
	parent: StreamScope | undefined;
	/** The element, or the root. It is defined when the element is patched. */
	node: TextNode | undefined;
}

interface LateNode {
	node: TextNode;
	scope: StreamScope;
	isTemplate: boolean;
}

/** Whether an element, or one which it is in, is held. */
function isHeld(scope: StreamScope | undefined): boolean {
	for (; scope; scope = scope.parent) {
		if (scope.node && scope.node.isHeld) {
			return true;
		}
	}

	return false;
}

function getScopeName(
	scope: StreamScope | string | undefined,
): string | undefined {
	return typeof scope === "object" ? scope.name : scope;
}

/**
 * The root of a render into a stream.
 *
 * The renderer commits nodes in document order, so the adapter writes each
 * node the first time it is committed: the opening tag of an element when it
 * is patched, text when it is created, and the closing tag of an element when
 * it is arranged. What has been written cannot change, so whatever a later
 * render changes is written again: in its parent if that is still open, once
 * nothing in the parent is, and after the document otherwise.
 */
class StreamRoot {
	/** The innermost element which is open, or the root. */
	declare current: TextNode;
	/**
	 * What is written when its parent is the innermost element again, or with
	 * the next flush when the document is done. Nodes are printed when they are written, so updates to
	 * them until then do not have to be written again.
	 */
	declare late: Array<LateNode>;
	/** Whether nodes which are added are in a template. */
	declare isTemplate: boolean;
	/** Whether the document is done. */
	declare isDone: boolean;
	declare renderer: HTMLRenderer;
	declare writer: WritableStreamDefaultWriter<string>;
	/** Everything which has been sent to the stream. */
	declare sent: string;
	/** Settles when everything flushed has been sent, if any of it is async. */
	declare sending: Promise<void> | undefined;
	declare error: unknown;
	/** Whether nothing more can be sent. */
	declare failed: boolean;
	/** Resolves when nothing more is going to be sent. */
	declare finished: Promise<void>;
	declare finish: () => void;
	/** Stops waiting for components which are still running. */
	declare stop: (() => void) | undefined;
	/** What has been written but not flushed to the stream. */
	declare buffer: string;
	declare timer: ReturnType<typeof setTimeout> | undefined;
	/** The number of placeholders which have been created. */
	declare placeholders: number;
	/** Whether the script which replaces placeholders has been written. */
	declare hasScript: boolean;
	/**
	 * The nonce of the first script element which was written with one. The
	 * scripts which replace fallbacks are written with the same nonce.
	 */
	declare nonce: string | undefined;
	constructor(
		renderer: HTMLRenderer,
		writer: WritableStreamDefaultWriter<string>,
	) {
		this.current = this as unknown as TextNode;
		this.late = [];
		this.isTemplate = false;
		this.isDone = false;
		this.renderer = renderer;
		this.sent = "";
		this.sending = undefined;
		this.writer = writer;
		this.error = undefined;
		this.failed = false;
		this.finished = new Promise((resolve) => (this.finish = resolve));
		this.stop = undefined;
		this.buffer = "";
		this.timer = undefined;
		this.placeholders = 0;
		this.hasScript = false;
		this.nonce = undefined;
	}

	/** Writes a node which is in an element. */
	add(node: TextNode, scope: StreamScope): void {
		if (node.isLate) {
			return;
		}

		node.isHeld = false;
		if (isHeld(scope)) {
			// It is written with the element which it is in.
			return;
		} else if (scope.node === this.current) {
			this.write(printWrite(node));
		} else {
			const isTemplate = this.isTemplate || !!node.isTemplate;
			this.isTemplate = node.isTemplate ?? this.isTemplate;
			node.isLate = node.isHeld = true;
			this.late.push({node, scope, isTemplate});
			this.schedule();
		}
	}

	/** Holds an element until it is arranged, when it is written as a whole. */
	hold(node: TextNode, scope: StreamScope): void {
		if (this.late.length && !isHeld(scope.parent)) {
			// What is late in the element is written with it. Templates are not
			// dropped, because they replace something which has been written.
			this.late = this.late.filter((late) => {
				let s: StreamScope | undefined = late.scope;
				while (s && s.node !== node) {
					s = s.parent;
				}

				if (!s || late.isTemplate) {
					return true;
				}

				late.node.isLate = late.node.isHeld = false;
				return false;
			});
		}

		node.isHeld = true;
	}

	/** Writes the late nodes which are in an element, or all of them. */
	writeLate(parent?: TextNode): void {
		const late = this.late;
		if (late.length) {
			this.late = [];
			for (const late1 of late) {
				const {node, scope} = late1;
				if (!parent || scope.node === parent) {
					node.isLate = node.isHeld = false;
					this.write(printWrite(node));
				} else {
					this.late.push(late1);
				}
			}
		}
	}

	open(node: TextNode, html: string): void {
		node.parent = this.current;
		node.open = html;
		this.current = node;
		this.write(html);
	}

	/** Closes an element, and whatever is still open in it. */
	close(node: TextNode): void {
		for (let isDone = false; !isDone; ) {
			const {current} = this;
			isDone = current === node;
			this.current = current.parent!;
			current.parent = undefined;
			this.write(`</${/^<([^\s>]+)/.exec(current.open!)![1]}>`);
		}

		this.writeLate(this.current);
	}

	write(chunk: string): void {
		if (chunk) {
			this.buffer += chunk;
			this.schedule();
		}
	}

	schedule(): void {
		if (this.timer === undefined) {
			// The commit only resumes from promises, so by the time a timer
			// fires, it has written everything it can without waiting for a
			// component.
			this.timer = setTimeout(() => this.flush());
		}
	}

	flush(): void {
		if (this.isDone) {
			this.writeLate();
		}

		clearTimeout(this.timer);
		this.timer = undefined;
		if (this.buffer) {
			const buffer = this.buffer;
			this.buffer = "";
			try {
				let html = "";
				for (const part of expand(this.renderer, buffer)) {
					if (part instanceof Promise) {
						this.send(html);
						this.send(part);
						html = "";
					} else {
						html += part;
					}
				}

				this.send(html);
			} catch (err) {
				this.fail(err);
			}
		}
	}

	/** Sends HTML to the stream, after everything sent before it. */
	send(html: Promise<string> | string): void {
		if (this.sending || html instanceof Promise) {
			this.sending = Promise.all([html, this.sending]).then(
				([html]) => this.sendNow(html),
				(err) => this.fail(err),
			);
		} else {
			this.sendNow(html);
		}
	}

	sendNow(html: string): void {
		if (html && !this.failed) {
			this.sent += html;
			this.writer.write(html).catch((err) => this.fail(err));
		}
	}

	fail(err: unknown): void {
		this.failed = true;
		if (this.stop) {
			this.stop();
		}

		if (this.error === undefined) {
			this.error = err;
		}
	}

	/** See the streamFallback() function. */
	streamFallback(fallback: Children, children: Children): [Children, Children] {
		const name = "crank-" + this.placeholders++;
		const state = {isLate: false, isShown: false, isWritten: false};
		const start: TextNode = {
			value: `<?start name="${name}">`,
			write() {
				state.isWritten = true;
				return this.value!;
			},
		};
		// These are only written if the fallback was.
		const before: TextNode = {
			isTemplate: true,
			write: () => (state.isWritten ? `<template for="${name}">` : ""),
		};
		const after: TextNode = {
			isTemplate: false,
			write: () => (state.isWritten ? this.printEnd(name) : ""),
		};
		return [
			createElement(MarkedFallback, {state, start, children: fallback}),
			createElement(MarkedChildren, {
				stream: this,
				state,
				before,
				after,
				fallback,
				children,
			}),
		];
	}

	printEnd(name: string): string {
		const nonce =
			this.nonce === undefined ? "" : ` nonce="${escape(this.nonce)}"`;
		// The script which defines $crank() is only written once.
		const script = this.hasScript ? "" : PATCH_SCRIPT;
		this.hasScript = true;
		return `</template>${OPEN_SCRIPT}${nonce}>${script}$crank("${name}")</script>`;
	}

	/** Closes the stream when no component is going to write anything else. */
	async end(): Promise<string> {
		this.isDone = true;
		this.schedule();
		try {
			for (
				let running;
				!this.failed && (running = getRunning(this.renderer.cache.get(this)));
			) {
				await new Promise((resolve, reject) => {
					this.stop = resolve as () => void;
					running.then(resolve, reject);
				});
				// What has been diffed is committed.
				await new Promise((resolve) => setTimeout(resolve));
			}
		} catch (err) {
			// The document is complete without what failed.
			if (this.error === undefined) {
				this.error = err;
			}
		}

		this.flush();
		await this.sending;
		if (!this.failed) {
			await this.writer.close();
		}

		if (this.error !== undefined) {
			throw this.error;
		}

		this.finish();
		return this.sent;
	}

	abort(reason: unknown): void {
		this.finish();
		clearTimeout(this.timer);
		this.writer.abort(reason).catch(() => {});
	}
}

/**
 * Finds something which is still rendering: children which have not been
 * diffed, a schedule() callback, or an async generator component which is
 * running, as opposed to waiting for new props.
 *
 * @returns A promise which settles when it is done.
 */
function getRunning(
	ret: ReturnType<HTMLRenderer["cache"]["get"]>,
): Promise<unknown> | undefined {
	for (let child = ret && ret.children; child; child = child.fallback) {
		const async = child.ctx && child.ctx.async;
		const running =
			(child.onNextDiff && child.pendingDiff) ||
			(async && async.schedule && async.schedule.promise) ||
			(async && async.pull && !async.onPropsProvided && async.pull.diff) ||
			getRunning(child);
		if (running) {
			return running;
		}
	}
}

// This module can end up inlined in a script element, where a "<script"
// which follows a "<!--" keeps the element from being closed.
const OPEN_SCRIPT = ["<", "script"].join("");

/**
 * Replaces a placeholder with the contents of its template in browsers which
 * do not support <template for>. These browsers parse the processing
 * instructions which mark the placeholder as comments.
 */
const PATCH_SCRIPT =
	"function $crank(n){" +
	"var t=document.querySelector('template[for=\"'+n+'\"]'),w=document.createTreeWalker(document,192),s,e,d=0," +
	"g=function(c){return c.nodeType===7?'?'+c.target+(c.data?' '+c.data:''):c.nodeType===8?c.data:''};" +
	"document.currentScript.remove();" +
	"if(!t)return;" +
	"while((s=w.nextNode())&&g(s)!=='?start name=\"'+n+'\"');" +
	"if(!s)return;" +
	"while(e=s.nextSibling){" +
	"e.remove();" +
	"if(!g(e).indexOf('?start'))d++;" +
	"else if(g(e)==='?end'&&!d--)break" +
	"}" +
	"s.replaceWith(...(t.content||t).childNodes);" +
	"t.remove()" +
	"}";
// This is only used by StreamProvider and streamFallback().
const Stream = Symbol.for("crank.Stream") as any;

/**
 * Marks a fallback and the children which replace it, for components which
 * show a fallback first. What has been sent to a stream cannot be removed, so
 * the browser replaces the fallback when the children arrive.
 *
 * @param ctx - The context of the component.
 * @returns The fallback and the children to render instead, or undefined if
 * the component is not being rendered to a stream.
 */
export function streamFallback(
	ctx: Context,
	fallback: Children,
	children: Children,
): [Children, Children] | undefined {
	const stream: StreamRoot | undefined = ctx.consume(Stream);
	return stream && stream.streamFallback(fallback, children);
}

function StreamProvider(
	this: Context,
	{stream, children}: {stream: StreamRoot; children: Children},
): Children {
	this.provide(Stream, stream);
	return children;
}

interface MarkState {
	/** Whether the fallback has been asked for. */
	isLate: boolean;
	/** Whether the fallback has been rendered. */
	isShown: boolean;
	/** Whether the fallback has been written. */
	isWritten: boolean;
}

function MarkedFallback(
	this: Context,
	{
		state,
		start,
		children,
	}: {state: MarkState; start: TextNode; children: Children},
): Children {
	state.isLate = true;
	this.schedule(() => (state.isShown = true));
	return [
		createElement(Raw, {value: start}),
		children,
		createElement(Raw, {value: "<?end>"}),
	];
}

function* MarkedChildren(
	this: Context,
	{
		stream,
		state,
		before,
		after,
		fallback,
		children,
	}: {
		stream: StreamRoot;
		state: MarkState;
		before: TextNode;
		after: TextNode;
		fallback: Children;
		children: Children;
	},
): Generator<Children> {
	for ({state, before, after, fallback, children, stream} of this) {
		try {
			yield [
				createElement(Raw, {value: before}),
				children,
				createElement(Raw, {value: after}),
			];
		} catch (err) {
			if (!state.isLate) {
				throw err;
			}

			// The rest of the document does not need the children. The render
			// rejects when it is finished.
			if (stream.error === undefined) {
				stream.error = err;
			}

			yield state.isShown ? null : fallback;
		}
	}
}

/**
 * Returns a writer for a root which is a stream: a WritableStream, or a
 * Node.js writable stream such as an http.ServerResponse.
 */
function getWriter(root: any): WritableStreamDefaultWriter<string> | undefined {
	if (root == null) {
		return undefined;
	} else if (typeof root.getWriter === "function") {
		return root.getWriter();
	} else if (
		typeof root.write === "function" &&
		typeof root.end === "function"
	) {
		return new WritableStream<string>({
			write(chunk) {
				return new Promise((resolve, reject) =>
					root.write(chunk, (err: unknown) => (err ? reject(err) : resolve())),
				);
			},
			close() {
				return new Promise((resolve) => root.end(resolve));
			},
			abort(reason) {
				root.destroy(reason);
			},
		}).getWriter();
	}
}

function printOpen(
	tag: string,
	props: Record<string, any>,
	scope: string | undefined,
	children: Array<TextNode | string>,
): string {
	if (tag === "option" && scope && scope.startsWith(SELECT_SCOPE)) {
		const value = scope.slice(SELECT_SCOPE.length);
		props = {
			...props,
			selected:
				props.value == null
					? // Browsers collapse the whitespace of the text of an option.
						join(children)
							.replace(/[\t\n\f\r ]+/g, " ")
							.replace(/^ | $/g, "") === escape(value)
					: String(props.value) === value,
		};
	}

	const attrs = printAttrs(
		tag,
		props,
		scope === "svg" || tag === "foreignObject",
	);
	return `<${tag}${attrs.length ? " " : ""}${attrs}>`;
}

// Whether the contents of an element are something other than its children.
function hasOwnContents(
	tag: string,
	props: Record<string, any>,
	scope: string | undefined,
): boolean {
	return (
		hasInnerHTML(props) ||
		tag === "textarea" ||
		(rawTextTags.has(tag) && scope !== "svg")
	);
}

// Whether the text of an option decides if it is selected.
function isSelectedByText(
	tag: string,
	props: Record<string, any>,
	scope: string | undefined,
): boolean {
	return (
		tag === "option" &&
		props.value == null &&
		!!scope &&
		scope.startsWith(SELECT_SCOPE)
	);
}

function print(node: TextNode | string): string {
	return typeof node === "string"
		? node
		: node.children
			? node.value + join(node.children) + node.closing
			: node.value || "";
}

/** Prints a node which is being written to a stream. */
function printWrite(node: TextNode | string): string {
	if (typeof node === "string") {
		return node;
	} else if (node.write) {
		return node.write();
	} else if (!node.children) {
		return node.value || "";
	}

	let result = node.value!;
	for (const child of node.children) {
		// What is in an element which is written as a whole is already in place.
		if (typeof child === "string" || child.isTemplate === undefined) {
			result += printWrite(child);
		}
	}

	return result + node.closing;
}

function join(children: Array<TextNode | string>): string {
	let result = "";
	for (let i = 0; i < children.length; i++) {
		result += print(children[i]);
	}

	return result;
}

// style and script hold raw text in HTML: the parser never decodes character
// references inside them, and only the element's own closing tag can end them.
const rawTextTags = new Set(["style", "script"]);

function isJSONScriptType(type: unknown): boolean {
	if (typeof type !== "string") {
		return false;
	}

	const type1 = type.trim().toLowerCase();
	return (
		type1 === "importmap" ||
		type1 === "speculationrules" ||
		type1.includes("json")
	);
}

function joinRawText(
	children: Array<TextNode | string>,
	tag: string,
	type: unknown,
): string {
	let result = "";
	for (let i = 0; i < children.length; i++) {
		const child = children[i];
		result +=
			typeof child === "object" && child.raw != null ? child.raw : print(child);
	}

	// In valid JSON, < can only appear inside a string, where \u003C is a
	// lossless escape, so JSON scripts can neutralize every parser-significant
	// sequence at once.
	if (tag === "script" && isJSONScriptType(type)) {
		return result
			.replace(/</g, "\\u003C")
			.replace(/\u2028/g, "\\u2028")
			.replace(/\u2029/g, "\\u2029");
	}

	// <\/style and <\/script are identity escapes in CSS, JavaScript strings,
	// and JSON, so neutralizing the closing tag preserves the text's meaning.
	return result.replace(
		new RegExp(`</${tag}`, "gi"),
		(match) => "<\\" + match.slice(1),
	);
}

function printScope(
	tag: string | symbol,
	props: Record<string, any>,
	scope: string | undefined,
): string | undefined {
	switch (tag) {
		case "svg":
			return "svg";
		case "math":
			return "math";
		case Portal:
		case "foreignObject":
			return undefined;
		case "select":
			return props.value == null ? undefined : SELECT_SCOPE + props.value;
	}

	return scope;
}

export const impl: Partial<RenderAdapter<TextNode, string, TextNode, string>> =
	{
		scope({
			scope,
			tag,
			props,
			root,
		}: {
			scope: any;
			tag: string | symbol;
			props: Record<string, any>;
			root: unknown;
		}): any {
			const name = printScope(tag, props, getScopeName(scope));
			return root instanceof StreamRoot
				? {name, parent: scope, node: tag === Portal ? root : undefined}
				: name;
		},

		create(): TextNode {
			return {value: ""};
		},

		text({
			value,
			oldNode,
			scope,
			root,
		}: {
			value: string;
			oldNode: TextNode | undefined;
			scope: any;
			root: unknown;
		}): TextNode {
			const node = {value: escape(value), raw: value};
			if (root instanceof StreamRoot && !(oldNode && oldNode.raw === value)) {
				root.add(node, scope);
			}

			return node;
		},

		raw({
			value,
			scope,
			root,
		}: {
			value: string | TextNode;
			scope: any;
			root: unknown;
		}): ElementValue<TextNode> {
			if (root instanceof StreamRoot) {
				if (typeof value === "string") {
					value = {value};
				}

				root.add(value, scope);
			}

			return value as ElementValue<TextNode>;
		},

		patch({
			tag,
			node,
			props,
			scope,
			root,
		}: {
			tag: string | symbol;
			node: TextNode;
			props: Record<string, any>;
			scope: any;
			root: unknown;
		}): void {
			if (!(root instanceof StreamRoot) || typeof tag !== "string") {
				return;
			} else if (
				root.nonce === undefined &&
				tag === "script" &&
				typeof props.nonce === "string"
			) {
				root.nonce = props.nonce;
			}

			const {name, parent} = scope as StreamScope;
			scope.node = node;
			if (node.parent) {
				// It is still open.
				return;
			} else if (
				node.closing === undefined &&
				parent!.node === root.current &&
				!parent!.node.isHeld &&
				!voidTags.has(tag) &&
				!node.isHeld &&
				!hasOwnContents(tag, props, name) &&
				!isSelectedByText(tag, props, name)
			) {
				node.props = props;
				root.open(node, printOpen(tag, props, name, []));
			} else if (typeof props.copy !== "string") {
				root.hold(node, scope);
			}
		},

		arrange({
			tag,
			tagName,
			node,
			props,
			children,
			scope,
			root,
		}: {
			tag: string | symbol;
			tagName: string;
			node: TextNode;
			props: Record<string, any>;
			children: Array<TextNode | string>;
			scope: any;
			root: unknown;
		}): void {
			if (tag === Portal) {
				return;
			} else if (typeof tag !== "string") {
				throw new Error(`Unknown tag: ${tagName}`);
			}

			const name = getScopeName(scope);
			const open =
				node.props === props
					? node.open!
					: printOpen(tag, props, name, children);
			if (voidTags.has(tag)) {
				node.value = open;
				node.closing = "";
			} else if (!hasOwnContents(tag, props, name)) {
				node.value = open;
				node.children = children;
				node.closing = `</${tag}>`;
			} else {
				const html = printInnerHTML(props);
				let contents =
					html !== undefined
						? html
						: rawTextTags.has(tag) && name !== "svg"
							? joinRawText(children, tag, props["type"])
							: join(children);
				if (tag === "textarea") {
					const value = props.value ?? props.defaultValue;
					if (value != null) {
						contents = escape(String(value));
					}

					if (contents.startsWith("\n")) {
						// The HTML parser drops the first newline of a textarea.
						contents = "\n" + contents;
					}
				}

				node.value = `${open}${contents}</${tag}>`;
				node.children = undefined;
				node.closing = "";
			}

			if (!(root instanceof StreamRoot)) {
				return;
			} else if (node.isHeld) {
				root.add(node, scope.parent);
			} else if (node.parent) {
				root.close(node);
			}
		},

		remove({node, root}: {node: TextNode; root: unknown}): void {
			if (root instanceof StreamRoot && node.parent) {
				root.close(node);
			}
		},

		read(value: ElementValue<TextNode>): string {
			if (Array.isArray(value)) {
				return join(value);
			}

			return value === undefined ? "" : print(value);
		},
	};

// Classes which can render on the server (CrankHTMLElement) expose a function
// under this key. Given a tag name, it returns a function which prepares an
// element for rendering from its props. The HTML renderer never imports the
// web components module.
const _ServerRender = Symbol.for("crank.ServerRender");

interface ServerRender {
	children: Children;
	template: Record<string, unknown> | null;
}

interface Definition {
	ctor: Function;
	prepare(props: Record<string, any>): ServerRender;
}

interface ContentsPlaceholder {
	definition: Definition;
	props: Record<string, any>;
}

interface CustomElementState {
	registry: Map<string, Definition>;
	// By id. An entry lives as long as its node, because a node Crank keeps
	// across renders (copy, a reused element) expands again.
	placeholders: Map<string, ContentsPlaceholder>;
	nonce: string;
	pattern: RegExp;
}

const states = new WeakMap<HTMLRenderer, CustomElementState>();

const reservedNames = new Set([
	"annotation-xml",
	"color-profile",
	"font-face",
	"font-face-src",
	"font-face-uri",
	"font-face-format",
	"font-face-name",
	"missing-glyph",
]);

// A simplified version of the HTML spec's valid custom element name.
function isValidElementName(name: string): boolean {
	return (
		/^[a-z][^\sA-Z/>=]*-[^\sA-Z/>=]*$/.test(name) && !reservedNames.has(name)
	);
}

function then<T, U>(
	value: Promise<T> | T,
	fn: (value: T) => Promise<U> | U,
): Promise<U> | U {
	return value instanceof Promise ? value.then(fn) : fn(value as T);
}

// Splits rendered HTML at its placeholders, and replaces each with the contents
// of its element, rendered in a root of their own as they would be in a
// browser.
function expand(
	renderer: HTMLRenderer,
	html: string,
): Array<Promise<string> | string> {
	const {registry, placeholders, pattern} = states.get(renderer)!;
	if (!registry.size) {
		return [html];
	}

	const parts: Array<Promise<string> | string> = [];
	let last = 0;
	for (const match of html.matchAll(pattern)) {
		parts.push(html.slice(last, match.index));
		last = match.index + match[0].length;
		const placeholder = placeholders.get(match[1]);
		if (placeholder) {
			const part = renderContents(renderer, placeholder);
			if (part instanceof Promise) {
				// Whoever reads the parts may fail before it gets to this one.
				part.catch(() => {});
			}

			parts.push(part);
		}
	}

	parts.push(html.slice(last));
	return parts;
}

// Turns the props which are printed in a different form into attributes, so
// that render reads the same values from the element as the browser would.
function normalizeProps(props: Record<string, any>): Record<string, any> {
	props = {...props};
	if (typeof props.style === "object" && props.style !== null) {
		props.style = printStyleObject(props.style);
	}

	if ("className" in props) {
		if (!("class" in props)) {
			props.class = props.className;
		}

		delete props.className;
	}

	if (typeof props.class === "object" && props.class !== null) {
		props.class = printClasses(props.class) || undefined;
	}

	return props;
}

function renderContents(
	renderer: HTMLRenderer,
	{definition, props}: ContentsPlaceholder,
): Promise<string> | string {
	const {children, template} = definition.prepare(normalizeProps(props));
	const contents = renderer.render(children);
	if (template === null) {
		return contents;
	}

	return then(
		contents,
		(contents) =>
			`<template ${printAttrs("template", template)}>${contents}</template>`,
	);
}

function isLight({ctor}: Definition): boolean {
	return (ctor as any).shadow == null;
}

// What is in a defined element always comes from the element.
function omitInnerHTML(props: Record<string, any>): Record<string, any> {
	if ("innerHTML" in props || "dangerouslySetInnerHTML" in props) {
		props = {...props};
		delete props.innerHTML;
		delete props.dangerouslySetInnerHTML;
	}

	return props;
}

export class HTMLRenderer extends Renderer<TextNode, string, any, string> {
	constructor() {
		const registry = new Map<string, Definition>();
		const placeholders = new Map<string, ContentsPlaceholder>();
		const nonce = Math.random().toString(36).slice(2);
		const ids = new WeakMap<TextNode, string>();
		const nodes = new WeakMap<TextNode, TextNode>();
		let nextId = 0;
		let removed: Array<string> = [];

		// Inside SVG and MathML, a hyphenated tag is a foreign element, not a
		// custom element.
		function getDefinition(
			tag: string | symbol,
			scope: StreamScope | string | undefined,
		): Definition | undefined {
			return typeof tag === "string" && getScopeName(scope) === undefined
				? registry.get(tag)
				: undefined;
		}

		// The contents of a defined element render in a root of their own once
		// the HTML around it is ready, so until then a placeholder stands for them.
		// Text is escaped, so no rendered text can contain one.
		function createPlaceholder(
			node: TextNode,
			definition: Definition,
			props: Record<string, any>,
		): TextNode {
			let id = ids.get(node);
			if (id === undefined) {
				id = String(nextId++);
				ids.set(node, id);
				nodes.set(node, {value: `<!--crank-element:${nonce}:${id}-->`});
			}

			placeholders.set(id, {definition, props});
			return nodes.get(node)!;
		}

		super({
			...impl,
			patch(data) {
				const {tag, node, props, scope, root} = data;
				const definition = getDefinition(tag, scope);
				if (!definition) {
					return impl.patch!(data);
				}

				const isNew = node.open === undefined;
				if (isNew && isLight(definition)) {
					// Its children are not printed, so nothing in them is written.
					node.isHeld = true;
				}

				impl.patch!({...data, props: omitInnerHTML(props)});
				if (isNew && node.parent) {
					const placeholder = createPlaceholder(node, definition, props);
					(root as unknown as StreamRoot).write(placeholder.value!);
				}
			},
			arrange(data) {
				const {tag, node, props, children, scope} = data;
				const definition = getDefinition(tag, scope);
				if (!definition) {
					return impl.arrange!(data);
				} else if ("innerHTML" in props || "dangerouslySetInnerHTML" in props) {
					console.error(
						`<${tag as string}> is a defined custom element, so its innerHTML is ignored.`,
					);
				}

				if (isLight(definition) && children.length) {
					console.error(
						`<${tag as string}> renders into itself, so its children are ignored. Use a shadow root and a <slot> to show them.`,
					);
				}

				impl.arrange!({
					...data,
					props: omitInnerHTML(props),
					children: [
						createPlaceholder(node, definition, props),
						...(isLight(definition) ? [] : children),
					],
				});
			},
			remove(data) {
				const id = ids.get(data.node);
				const root: unknown = data.root;
				if (id !== undefined && root instanceof StreamRoot) {
					// It can be unmounted before its HTML is sent.
					root.finished.then(() => placeholders.delete(id));
				} else if (id !== undefined) {
					// A render without a root removes its nodes before its HTML is
					// expanded, so the placeholders have to outlive them.
					if (!removed.length) {
						setTimeout(() => {
							for (const id of removed) {
								placeholders.delete(id);
							}

							removed = [];
						});
					}

					removed.push(id);
				}

				impl.remove?.(data);
			},
		});
		states.set(this, {
			registry,
			placeholders,
			nonce,
			pattern: new RegExp(`<!--crank-element:${nonce}:(\\w+)-->`, "g"),
		});
	}

	/**
	 * Registers a custom element class with this renderer, the server's
	 * equivalent of `customElements.define`. A shadow DOM element renders its
	 * contents as a declarative shadow root, in a root of its own as in a
	 * browser. A light DOM element renders its contents inside its tag, and
	 * ignores children passed to it. Both hydrate in the browser.
	 *
	 * Defining the same tag with the same class again does nothing.
	 */
	define(tagName: string, ctor: CustomElementConstructor): void {
		const {registry} = states.get(this)!;
		const existing = registry.get(tagName);
		if (existing && existing.ctor === ctor) {
			return;
		} else if (existing) {
			throw new Error(`<${tagName}> has already been defined`);
		} else if (!isValidElementName(tagName)) {
			throw new SyntaxError(`"${tagName}" is not a valid custom element name`);
		} else if (typeof (ctor as any)[_ServerRender] !== "function") {
			throw new TypeError(
				`Cannot define <${tagName}>: ${ctor.name || "class"} is not a CrankHTMLElement`,
			);
		}

		for (const [name, definition] of registry) {
			if (definition.ctor === ctor) {
				throw new Error(
					`${ctor.name || "class"} has already been defined as <${name}>`,
				);
			}
		}

		registry.set(tagName, {
			ctor,
			prepare: (ctor as any)[_ServerRender](tagName),
		});
	}

	/**
	 * Renders an element tree to a string of HTML.
	 *
	 * @param root - An optional WritableStream of strings, or a Node.js
	 * writable stream. When it is passed, the HTML is also written to the
	 * stream as it is rendered: everything before an async component is
	 * written without waiting for the component. The stream is closed when the
	 * render finishes and aborted if it fails, and the render always returns a
	 * promise. Any other object is a key, as for other renderers: rendering
	 * with the same key updates the same tree.
	 */
	render(
		children: Children,
		root?: unknown,
		bridge?: Context | undefined,
	): Promise<string> | string {
		const writer = getWriter(root);
		if (writer === undefined) {
			const html = super.render(children, root, bridge);
			return then(html, (html) => {
				const parts = expand(this, html);
				return parts.some((part) => part instanceof Promise)
					? Promise.all(parts).then((parts) => parts.join(""))
					: parts.join("");
			});
		}

		const stream = new StreamRoot(this, writer);
		return new Promise<string>((resolve) =>
			resolve(
				super.render(
					createElement(StreamProvider, {stream}, children),
					stream,
					bridge,
				),
			),
		)
			.then(() => stream.end())
			.then((text) => {
				// Renders without a root unmount when they finish, and the stream
				// is not a root anything can render into again.
				super.render(null, stream, bridge);
				return text;
			})
			.catch((err) => {
				super.render(null, stream, bridge);
				stream.abort(err);
				throw err;
			});
	}
}

// Suspense imports from this module, so the renderer has to be dropped from
// bundles which do not use it.
export const renderer = /* @__PURE__ */ new HTMLRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
