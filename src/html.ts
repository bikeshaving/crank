import {createElement, getRunning, Portal, Renderer} from "./crank.js";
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
}

/**
 * The root of a render into a stream.
 *
 * The renderer commits nodes in document order, so the adapter writes each
 * node the first time it is committed: the opening tag of an element when it
 * is patched, text when it is created, and the closing tag of an element when
 * it is arranged. What has been written cannot change, so whatever a later
 * render changes is written again, after everything else.
 */
class StreamRoot {
	/**
	 * An element whose contents are not its children as they are committed:
	 * the innerHTML prop replaces them, and the contents of style and script
	 * elements are escaped as a whole. Also an element which is written again.
	 * Nothing is written until the element is arranged.
	 */
	declare held: TextNode | undefined;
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
		this.held = undefined;
		this.renderer = renderer;
		this.sent = "";
		this.sending = undefined;
		this.writer = writer;
		this.error = undefined;
		this.failed = false;
		this.finished = new Promise((resolve) => (this.finish = resolve));
		this.buffer = "";
		this.timer = undefined;
		this.placeholders = 0;
		this.hasScript = false;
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
	 * Creates the HTML which stands in for something which is late, and the HTML
	 * which goes around it when it is written.
	 */
	placeholder(): Placeholder {
		const name = "crank-" + this.placeholders++;
		const placeholder: Placeholder = {
			isLate: false,
			isShown: false,
			fail: (err) => {
				if (this.error === undefined) {
					this.error = err;
				}
			},
			start: `<?start name="${name}">`,
			end: "<?end>",
			before: {
				get value() {
					return placeholder.isShown ? `<template for="${name}">` : "";
				},
			},
			after: {
				value: "",
			},
		};
		Object.defineProperty(placeholder.after, "value", {
			get: () => (placeholder.isShown ? this.printEnd(name) : ""),
		});
		return placeholder;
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
		try {
			for (let running; (running = getRunning(this.renderer, this)); ) {
				await running;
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
	"s.replaceWith(t.content);" +
	"t.remove()" +
	"}";
interface Placeholder {
	/** Set when the timeout has passed. */
	isLate: boolean;
	/** Set when the fallback has been written. */
	isShown: boolean;
	/** Makes the render reject once the document is finished. */
	fail(err: unknown): void;
	start: string;
	end: string;
	/** Nodes which are empty if the placeholder was not written. */
	before: TextNode;
	after: TextNode;
}

const Placeholders = Symbol.for("crank.Placeholders");

/** Provides the HTML which Suspense components show while they wait. */
function PlaceholderProvider(
	this: Context,
	{stream, children}: {stream: StreamRoot; children: Children},
): Children {
	this.provide(Placeholders as any, () => stream.placeholder());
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
			const node = {value: escape(value), raw: value};
			if (
				root instanceof StreamRoot &&
				!root.held &&
				!(oldNode && oldNode.raw === value)
			) {
				root.write(node.value);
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
			if (root instanceof StreamRoot && !root.held) {
				root.write(print(value));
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
			if (!(root instanceof StreamRoot) || typeof tag !== "string") {
				return;
			} else if (
				root.nonce === undefined &&
				tag === "script" &&
				typeof props.nonce === "string"
			) {
				root.nonce = props.nonce;
			}

			if (root.held) {
				return;
			} else if (node.closing !== undefined) {
				root.held = node;
				return;
			} else if (node.open !== undefined) {
				return;
			} else if (
				tag === "option" &&
				props.value == null &&
				scope &&
				scope.startsWith(SELECT_SCOPE)
			) {
				// Its text decides whether it is selected, so nothing is written
				// until it is arranged.
				root.held = node;
				return;
			}

			node.open = printOpen(tag, props, scope, []);
			node.props = props;
			root.write(node.open);
			if (!voidTags.has(tag) && hasOwnContents(tag, props, scope)) {
				root.held = node;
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
				return;
			} else if (typeof tag !== "string") {
				throw new Error(`Unknown tag: ${tagName}`);
			}

			const open =
				node.props === props
					? node.open!
					: printOpen(tag, props, scope, children);
			const isHeld = root instanceof StreamRoot && root.held === node;
			// What has been written of the element if it is held.
			const written =
				isHeld && node.closing === undefined ? node.open || "" : "";
			const isClosing =
				root instanceof StreamRoot && !root.held && node.closing === undefined;
			if (voidTags.has(tag)) {
				node.value = open;
				node.closing = "";
			} else if (!hasOwnContents(tag, props, scope)) {
				node.value = open;
				node.children = children;
				node.closing = `</${tag}>`;
				if (isClosing) {
					(root as StreamRoot).write(node.closing);
				}
			} else {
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

				node.value = `${open}${contents}</${tag}>`;
				node.children = undefined;
				node.closing = "";
			}

			if (isHeld) {
				(root as StreamRoot).held = undefined;
				(root as StreamRoot).write(print(node).slice(written.length));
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
					(root as unknown as StreamRoot).held = node;
				} else {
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
					createElement(PlaceholderProvider, {stream}, children),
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

export const renderer = new HTMLRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
