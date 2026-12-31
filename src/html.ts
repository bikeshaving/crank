import {createElement, Portal, Renderer} from "./crank.js";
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
	// The children of an element which have been written to a stream.
	written?: Array<TextNode | string>;
	// The children of an element whose value is only its tags. They are printed
	// when the element is read, because components inside it can refresh.
	children?: Array<TextNode | string>;
	// Defined once the element has been arranged.
	closing?: string;
}

/**
 * The root of a render into a stream.
 *
 * The renderer commits nodes in document order, so the adapter writes each
 * node the first time it is committed: the opening tag of an element when it
 * is patched, text when it is created, and the closing tag of an element when
 * it is arranged. Nothing which has been written can change, so the render
 * fails if it does.
 */
class StreamRoot {
	/** The elements which have been opened and not closed, after the root. */
	declare parents: Array<TextNode>;
	/** The children of the root which have been written. */
	declare written: Array<TextNode | string>;
	/**
	 * An element whose contents are not its children as they are committed:
	 * the innerHTML prop replaces them, and the contents of style and script
	 * elements are escaped as a whole. Nothing is written until the element is
	 * arranged, when its contents are written with its closing tag.
	 */
	declare held: TextNode | undefined;
	/** Whether the document is done. Later updates are ignored. */
	declare done: boolean;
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
	/** What has been written but not flushed to the stream. */
	declare buffer: string;
	declare timer: ReturnType<typeof setTimeout> | undefined;
	/** The number of boundaries which have been created. */
	declare boundaries: number;
	/** Boundaries whose contents have not been written or abandoned. */
	declare pending: Set<Promise<unknown>>;
	/**
	 * The contents of boundaries which were ready before the document was
	 * finished. They are written after the document, because a template can
	 * only replace a placeholder from the top level of the body.
	 */
	declare patches: Array<string> | undefined;
	/** Whether the contents of any boundary have been written. */
	declare patched: boolean;
	/**
	 * The nonce of the first script element which was written with one. The
	 * scripts which replace fallbacks are written with the same nonce.
	 */
	declare nonce: string | undefined;
	constructor(
		renderer: HTMLRenderer,
		writer: WritableStreamDefaultWriter<string>,
	) {
		this.parents = [this as TextNode];
		this.written = [];
		this.held = undefined;
		this.done = false;
		this.renderer = renderer;
		this.sent = "";
		this.sending = undefined;
		this.writer = writer;
		this.error = undefined;
		this.failed = false;
		this.finished = new Promise((resolve) => (this.finish = resolve));
		this.buffer = "";
		this.timer = undefined;
		this.boundaries = 0;
		this.pending = new Set();
		this.patches = [];
		this.patched = false;
		this.nonce = undefined;
	}

	write(chunk: string): void {
		if (chunk) {
			this.buffer += chunk;
			if (this.timer === undefined) {
				// The commit only resumes from promises, so by the time a timer
				// fires, it has written everything it can without waiting for a
				// component.
				this.timer = setTimeout(() => this.flush());
			}
		}
	}

	/** Whether nodes are written as they are committed. */
	get writing(): boolean {
		return !this.done && !this.held;
	}

	/** Writes a node as the next child of the last element which is open. */
	add(node: TextNode | string, html: string): void {
		if (node !== "") {
			this.parents[this.parents.length - 1].written!.push(node);
			this.write(html);
		}
	}

	/** Checks that the children of an element are the ones which were written. */
	check(node: TextNode, children: Array<TextNode | string>): void {
		const written = node.written!;
		if (
			children.length !== written.length ||
			children.some((child, i) => getWritten(child) !== written[i])
		) {
			this.reject();
		}
	}

	/** Called when something which has been written changes. */
	reject(): never {
		const err = new Error(
			"HTML changed after it was written to a stream. Put components which render more than once in a Suspense component, or render to a string.",
		);
		this.fail(err);
		throw err;
	}

	flush(): void {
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
		if (this.error === undefined) {
			this.error = err;
		}
	}

	/**
	 * Creates a boundary: a part of the document whose contents may be written
	 * after the document, replacing a placeholder.
	 */
	boundary(parent?: Boundary): Boundary {
		return new Boundary(this, parent, "crank-" + this.boundaries++);
	}

	/**
	 * Writes a template which replaces the placeholder of a boundary, after
	 * the document.
	 */
	patch(name: string, contents: string): void {
		// The script which defines $crank() is only written once.
		const patch =
			`<template for="${name}">${contents}</template>` +
			`${OPEN_SCRIPT}${this.nonce === undefined ? "" : ` nonce="${escape(this.nonce)}"`}>` +
			`${this.patched ? "" : PATCH_SCRIPT}$crank("${name}")</script>`;
		this.patched = true;
		if (this.patches) {
			this.patches.push(patch);
		} else {
			this.write(patch);
		}
	}

	/**
	 * Writes the contents of the boundaries which were not in place as they are
	 * ready, and closes the stream.
	 */
	async end(): Promise<string> {
		const patches = this.patches!;
		this.patches = undefined;
		for (let i = 0; i < patches.length; i++) {
			this.write(patches[i]);
		}

		while (this.pending.size) {
			await Promise.all(this.pending);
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

// This module can end up inlined in a script element, where a "<script"
// which follows a "<!--" keeps the element from being closed.
const OPEN_SCRIPT = ["<", "script"].join("");

/**
 * Replaces the placeholder of a boundary with its contents in browsers which
 * do not support <template for>. These browsers parse the processing
 * instructions which mark the placeholder as comments.
 */
const PATCH_SCRIPT =
	"function $crank(n){" +
	"var t=document.querySelector('template[for=\"'+n+'\"]'),w=document.createTreeWalker(document,128),s,e,d=0;" +
	"document.currentScript.remove();" +
	"if(!t)return;" +
	"while((s=w.nextNode())&&s.data!=='?start name=\"'+n+'\"');" +
	"if(!s)return;" +
	"while(e=s.nextSibling){" +
	"e.remove();" +
	"if(e.nodeType===8)" +
	"if(!e.data.indexOf('?start'))d++;" +
	"else if(e.data==='?end'&&!d--)break" +
	"}" +
	"s.replaceWith(t.content);" +
	"t.remove()" +
	"}";

/**
 * The placeholder of a boundary: its fallback, between two processing
 * instructions which mark what the contents are going to replace.
 *
 * The placeholder is passed to a Raw element as a node, which reads its value
 * when it is committed.
 */
class Placeholder {
	declare boundary: Boundary;
	/** The fallback. */
	declare text: string;
	declare printed: string | undefined;
	constructor(boundary: Boundary) {
		this.boundary = boundary;
		this.text = "";
		this.printed = undefined;
	}

	get value(): string {
		if (this.printed === undefined) {
			const boundary = this.boundary;
			boundary.deferred = true;
			this.printed = boundary.mark(boundary.showing ? this.text : "");
		}

		return this.printed;
	}

	render(children: Children, ctx: Context): Promise<void> | void {
		return then(renderPart(this, children, ctx), (html) => {
			// Rendering nothing unmounts what was rendered.
			if (children != null) {
				this.text = html;
			}
		});
	}
}

// What was written for a child. The contents of a boundary can replace its
// placeholder in the tree after the placeholder has been written.
function getWritten(child: TextNode | string): TextNode | string {
	return child instanceof Placeholder ? child.boundary : child;
}

/** Returns the stream which something is rendered for. */
function getStream(root: unknown): StreamRoot | undefined {
	return root instanceof StreamRoot
		? root
		: root instanceof Boundary
			? root.stream
			: root instanceof Placeholder
				? root.boundary.stream
				: undefined;
}

/**
 * Renders the fallback or the contents of a boundary to a string. They can
 * change until it is done.
 */
function renderPart(
	root: Boundary | Placeholder,
	children: Children,
	ctx: Context,
): Promise<string> | string {
	return Renderer.prototype.render.call(
		getStream(root)!.renderer,
		children,
		root,
		ctx,
	) as Promise<string> | string;
}

/**
 * A part of a document whose contents may be written after the rest of the
 * document. The Suspense component renders its children into a boundary.
 *
 * If the contents are ready when the commit reaches the boundary, they can be
 * written in place. Otherwise the placeholder is written in place, and the
 * contents are written after the document in a template which the browser
 * replaces the placeholder with.
 */
class Boundary {
	declare stream: StreamRoot;
	/** The contents. */
	declare text: string;
	/** The boundary whose contents this boundary is in. */
	declare parent: Boundary | undefined;
	declare name: string;
	declare placeholder: Placeholder;
	/** Whether the placeholder has the fallback in it. */
	declare showing: boolean;
	/** Whether the placeholder has been written. */
	declare deferred: boolean;
	/** Whether the contents took longer than the timeout of the fallback. */
	declare late: boolean;
	/**
	 * What is written in place. The boundary is passed to a Raw element as a
	 * node, which reads its value when it is committed.
	 */
	declare value: string;
	/** Whether the value was written by the placeholder. */
	declare isWritten: boolean;
	/**
	 * Templates for the boundaries in the contents of this one, which cannot
	 * replace anything until the contents are in the document.
	 */
	declare queue: Array<[string, string]> | undefined;
	declare settle: () => void;
	constructor(stream: StreamRoot, parent: Boundary | undefined, name: string) {
		this.stream = stream;
		this.text = "";
		this.parent = parent;
		this.name = name;
		this.placeholder = new Placeholder(this);
		this.showing = true;
		this.deferred = false;
		this.late = false;
		this.value = "";
		this.isWritten = false;
		this.queue = [];
		const pending = new Promise<void>((resolve) => (this.settle = resolve));
		stream.pending.add(pending);
		pending.then(() => stream.pending.delete(pending));
	}

	render(children: Children, ctx: Context): Promise<void> | void {
		return then(renderPart(this, children, ctx), (html) => {
			// Rendering nothing unmounts what was rendered.
			if (children != null) {
				this.text = html;
			}
		});
	}

	/**
	 * Creates a boundary for something in the contents of this one.
	 */
	boundary(): Boundary {
		return this.stream.boundary(this);
	}

	mark(fallback: string): string {
		return `<?start name="${this.name}">${fallback}<?end>`;
	}

	/**
	 * Writes a template for this boundary, or for a boundary in its contents,
	 * once the contents of the boundaries around it are in the document.
	 */
	patch(name: string, contents: string): void {
		if (this.queue) {
			this.queue.push([name, contents]);
		} else if (this.parent) {
			this.parent.patch(name, contents);
		} else {
			this.stream.patch(name, contents);
		}
	}

	/**
	 * Called when the contents have been rendered. They are
	 * written in place if that is allowed and the placeholder has not been
	 * written. Otherwise the placeholder is, and the contents are held until
	 * reveal() is called.
	 *
	 * @returns Whether the contents were written in place.
	 */
	close(inline: boolean): boolean {
		if (!this.queue) {
			return !this.deferred;
		} else if (inline && !this.deferred) {
			this.value = this.text;
			this.finish();
			return true;
		}

		this.isWritten = this.deferred;
		this.value = this.placeholder.value;
		return false;
	}

	/**
	 * Writes the contents which close() held.
	 */
	reveal(): void {
		if (this.queue) {
			const queue = this.queue;
			this.queue = undefined;
			this.patch(this.name, this.text);
			this.queue = queue;
			this.finish();
		}
	}

	/**
	 * Called when the fallback of a placeholder which was written without it
	 * can be shown.
	 */
	fallback(): void {
		this.showing = true;
		if (this.deferred && this.queue) {
			const queue = this.queue;
			this.queue = undefined;
			this.patch(this.name, this.mark(this.placeholder.text));
			this.queue = queue;
		}
	}

	/**
	 * Called when the contents have failed to render. If they were late, the
	 * rest of the document is still written, and the render rejects with the
	 * error when the stream has closed.
	 *
	 * @returns Whether the boundary took the error.
	 */
	abort(err: unknown): boolean {
		if (this.late && this.queue) {
			if (this.stream.error === undefined) {
				this.stream.error = err;
			}

			this.abandon();
		}

		return this.late;
	}

	/**
	 * Called when the contents are never going to be in the document, so that
	 * the stream does not wait for them.
	 */
	abandon(): void {
		if (this.queue) {
			// Nothing can replace the placeholders in the contents.
			this.queue = [];
			this.finish();
		}
	}

	/**
	 * The contents are in the document, or are never going to be.
	 */
	finish(): void {
		const queue = this.queue!;
		this.queue = undefined;
		for (let i = 0; i < queue.length; i++) {
			this.patch(queue[i][0], queue[i][1]);
		}

		this.settle();
	}
}

const SuspenseBoundaries = Symbol.for("crank.SuspenseBoundaries");

/**
 * Tells Suspense components that there is nothing to show a fallback on: they
 * render into a boundary of the stream, or wait for their children when
 * there is no stream.
 */
function BoundaryProvider(
	this: Context,
	{stream, children}: {stream?: StreamRoot; children: Children},
): Children {
	this.provide(SuspenseBoundaries as any, () => stream && stream.boundary());
	return children;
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

function print(node: TextNode | string): string {
	return typeof node === "string"
		? node
		: node.children
			? node.value + join(node.children) + node.closing
			: node.value || "";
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

export const impl: Partial<RenderAdapter<TextNode, string, TextNode, string>> =
	{
		scope({
			scope,
			tag,
			props,
		}: {
			scope: string | undefined;
			tag: string | symbol;
			props: Record<string, any>;
			root: TextNode | undefined;
		}): string | undefined {
			if (tag === Portal) {
				return undefined;
			}

			switch (tag) {
				case "svg":
					return "svg";
				case "math":
					return "math";
				case "foreignObject":
					return undefined;
				case "select":
					return props.value == null ? undefined : SELECT_SCOPE + props.value;
			}

			return scope;
		},

		create(): TextNode {
			return {value: ""};
		},

		text({
			value,
			oldNode,
			root,
		}: {
			value: string;
			oldNode: TextNode | undefined;
			root: unknown;
		}): TextNode {
			if (root instanceof StreamRoot && root.writing && oldNode) {
				return oldNode.raw === value ? oldNode : root.reject();
			}

			const node = {value: escape(value), raw: value};
			if (root instanceof StreamRoot && root.writing) {
				root.add(node, node.value);
			}

			return node;
		},

		raw({
			value,
			root,
		}: {
			value: string | TextNode;
			root: unknown;
		}): ElementValue<TextNode> {
			if (
				root instanceof StreamRoot &&
				root.writing &&
				!(value instanceof Boundary && value.isWritten)
			) {
				const html = print(value);
				root.add(typeof value === "string" ? value : getWritten(value), html);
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
			scope: string | undefined;
			root: unknown;
		}): void {
			if (typeof tag !== "string") {
				return;
			}

			const stream = getStream(root);
			if (
				stream &&
				stream.nonce === undefined &&
				tag === "script" &&
				typeof props.nonce === "string"
			) {
				stream.nonce = props.nonce;
			}

			if (!(root instanceof StreamRoot) || root.done) {
				return;
			} else if (node.open !== undefined) {
				if (
					node.props !== props &&
					node.open !== printOpen(tag, props, scope, [])
				) {
					root.reject();
				}

				return;
			} else if (root.held || node.closing !== undefined) {
				return;
			}

			if (
				tag === "option" &&
				props.value == null &&
				scope &&
				scope.startsWith(SELECT_SCOPE)
			) {
				// Its text decides whether it is selected, so nothing is written
				// until it is arranged.
				root.add(node, "");
				root.held = node;
				return;
			}

			node.open = printOpen(tag, props, scope, []);
			node.props = props;
			root.add(node, node.open);
			if (voidTags.has(tag)) {
				return;
			} else if (hasOwnContents(tag, props, scope)) {
				root.held = node;
			} else {
				node.written = [];
				root.parents.push(node);
			}
		},

		read(value: ElementValue<TextNode>): string {
			if (Array.isArray(value)) {
				return join(value);
			}

			return value === undefined ? "" : print(value);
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
			scope: string | undefined;
			root: unknown;
		}): void {
			if (tag === Portal) {
				if (root === node && root instanceof StreamRoot && root.writing) {
					root.check(node, children);
				}

				return;
			} else if (typeof tag !== "string") {
				throw new Error(`Unknown tag: ${tagName}`);
			}

			const open =
				node.props === props
					? node.open!
					: printOpen(tag, props, scope, children);
			const stream =
				root instanceof StreamRoot && (root.writing || root.held === node)
					? root
					: undefined;
			const isClosed = node.closing !== undefined;
			if (voidTags.has(tag)) {
				node.value = open;
				node.closing = "";
				return;
			} else if (stream ? node.written : !hasOwnContents(tag, props, scope)) {
				node.value = open;
				node.children = children;
				node.closing = `</${tag}>`;
				if (stream) {
					stream.check(node, children);
					if (!isClosed) {
						stream.parents.pop();
						stream.write(node.closing);
					}
				}

				return;
			}

			const html = printInnerHTML(props);
			let contents =
				html !== undefined
					? html
					: rawTextTags.has(tag) && scope !== "svg"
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

			const result = `${open}${contents}</${tag}>`;
			if (stream && !isClosed) {
				stream.held = undefined;
				stream.write(
					node.open === undefined ? result : result.slice(open.length),
				);
			} else if (stream && node.value !== result) {
				stream.reject();
			}

			node.value = result;
			node.children = undefined;
			node.closing = "";
		},

		finalize(root: unknown): void {
			if (root instanceof StreamRoot) {
				root.done = true;
			}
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
			scope: string | undefined,
		): Definition | undefined {
			return typeof tag === "string" && scope === undefined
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
				impl.patch!({...data, props: omitInnerHTML(props)});
				if (!isNew || node.open === undefined) {
					return;
				} else if (isLight(definition)) {
					// Its children are not printed, so nothing in them is written.
					const stream = root as unknown as StreamRoot;
					stream.parents.pop();
					stream.held = node;
					node.written = undefined;
				} else {
					const placeholder = createPlaceholder(node, definition, props);
					(root as unknown as StreamRoot).add(placeholder, placeholder.value!);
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
				const stream = getStream(data.root);
				if (id !== undefined && stream) {
					// A fallback can be unmounted before its HTML is sent.
					stream.finished.then(() => placeholders.delete(id));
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
			const html = super.render(
				// Rendering nothing unmounts the tree of a root.
				children == null
					? children
					: createElement(BoundaryProvider, null, children),
				root,
				bridge,
			);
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
					createElement(BoundaryProvider, {stream}, children),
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
				stream.done = true;
				super.render(null, stream, bridge);
				stream.abort(err);
				throw err;
			});
	}
}

export const renderer = new HTMLRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
