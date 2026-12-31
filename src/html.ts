import {Portal, Renderer} from "./crank.js";
import type {
	Children,
	ComponentOutput,
	Context,
	ElementValue,
	RenderAdapter,
} from "./crank.js";
import {camelToKebabCase, formatStyleValue} from "./_css.js";
import {formatBoolean, getAttributeName} from "./_attrs.js";
import {fromReactName, fromReactValue, hasInnerHTML} from "./_react.js";
import {isSpecialProp, wrap} from "./_utils.js";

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
 *
 * TextNode is never actually
 */
interface TextNode {
	value?: string;
	raw?: string;
	// The opening tag of an element which has been written to a stream, and the
	// props it was printed from.
	open?: string;
	props?: Record<string, any>;
}

/**
 * The root of a render into a stream.
 *
 * The renderer commits nodes in document order, so the adapter writes each
 * node the first time it is committed: the opening tag of an element when it
 * is patched, text when it is created, and the closing tag of an element when
 * it is arranged.
 */
class StreamRoot {
	declare renderer: HTMLRenderer;
	declare writer: WritableStreamDefaultWriter<string>;
	/** Everything which has been written, with placeholders. */
	declare text: string;
	/** Everything which has been sent to the stream. */
	declare sent: string;
	/** Settles when everything flushed has been sent, if any of it is async. */
	declare sending: Promise<void> | undefined;
	/**
	 * An element whose contents are not its children as they are committed:
	 * the innerHTML prop replaces them, and the contents of style and script
	 * elements are escaped as a whole. Nothing is written until the element is
	 * arranged, when its contents are written with its closing tag.
	 */
	declare held: TextNode | undefined;
	declare error: unknown;
	/** What has been written but not flushed to the stream. */
	declare buffer: string;
	declare timer: ReturnType<typeof setTimeout> | undefined;
	/** HTML which is not ready, by the id of the placeholder written for it. */
	declare replacements: Map<string, Promise<string>>;
	constructor(
		renderer: HTMLRenderer,
		writer: WritableStreamDefaultWriter<string>,
	) {
		this.renderer = renderer;
		this.writer = writer;
		this.text = "";
		this.sent = "";
		this.sending = undefined;
		this.held = undefined;
		this.error = undefined;
		this.buffer = "";
		this.timer = undefined;
		this.replacements = new Map();
	}

	write(chunk: string): void {
		if (chunk) {
			this.text += chunk;
			this.buffer += chunk;
			if (this.timer === undefined) {
				// The commit only resumes from promises, so by the time a timer
				// fires, it has written everything it can without waiting for a
				// component.
				this.timer = setTimeout(() => this.flush());
			}
		}
	}

	/** Replaces what has been written since start, if it has not been flushed. */
	replace(start: number, html: Promise<string> | string): void {
		const flushed = this.text.length - this.buffer.length;
		if (start >= flushed) {
			this.buffer = this.buffer.slice(0, start - flushed);
			this.text = this.text.slice(0, start);
			if (html instanceof Promise) {
				const id = `r${this.replacements.size}`;
				const replacement = html
					.then((html) =>
						Promise.all(expand(this.renderer, html, this.replacements)),
					)
					.then((parts) => parts.join(""));
				replacement.catch(() => {});
				this.replacements.set(id, replacement);
				html = printPlaceholder(this.renderer, id);
			}

			this.write(html);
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
				for (const part of expand(this.renderer, buffer, this.replacements)) {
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
		if (html && this.error === undefined) {
			this.sent += html;
			this.writer.write(html).catch((err) => this.fail(err));
		}
	}

	fail(err: unknown): void {
		if (this.error === undefined) {
			this.error = err;
		}
	}

	/** Sends whatever has not been sent, and closes the stream. */
	async end(): Promise<string> {
		this.flush();
		await this.sending;
		if (this.error === undefined) {
			await this.writer.close();
		}

		if (this.error !== undefined) {
			throw this.error;
		}

		return this.sent;
	}

	abort(reason: unknown): void {
		clearTimeout(this.timer);
		this.writer.abort(reason).catch(() => {});
	}
}

// Holds a stream while nothing which is committed should be written.
const PAUSED: TextNode = {};

/**
 * What a component has written to a stream.
 */
class StreamOutput implements ComponentOutput<TextNode> {
	declare root: StreamRoot;
	declare start: number;
	constructor(root: StreamRoot) {
		this.root = root;
		this.start = root.text.length;
	}

	get started(): boolean {
		return this.root.text.length > this.start;
	}

	pause(): TextNode | undefined {
		const held = this.root.held;
		this.root.held = PAUSED;
		return held;
	}

	resume(held: TextNode | undefined): void {
		this.root.held = held;
	}

	replace(
		value: Promise<ElementValue<TextNode>> | ElementValue<TextNode>,
	): void {
		if (!this.root.held) {
			this.root.replace(
				this.start,
				value instanceof Promise
					? value.then((value) => join(wrap(value)))
					: join(wrap(value)),
			);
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

function join(children: Array<TextNode | string>): string {
	let result = "";
	for (let i = 0; i < children.length; i++) {
		const child = children[i];
		result += typeof child === "string" ? child : child.value;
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
			typeof child === "string"
				? child
				: child.raw != null
					? child.raw
					: child.value;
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
			if (root instanceof StreamRoot && !root.held && !oldNode) {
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
				root.write(typeof value === "string" ? value : value.value || "");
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
			if (
				!(root instanceof StreamRoot) ||
				root.held ||
				typeof tag !== "string"
			) {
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
				root.held = node;
				return;
			} else if (node.open === undefined) {
				node.open = printOpen(tag, props, scope, []);
				node.props = props;
				root.write(node.open);
			}

			if (!voidTags.has(tag) && hasOwnContents(tag, props, scope)) {
				root.held = node;
			}
		},

		read(value: ElementValue<TextNode>): string {
			if (Array.isArray(value)) {
				return join(value);
			} else if (typeof value === "undefined") {
				return "";
			} else if (typeof value === "string") {
				return value;
			} else {
				return value.value || "";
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
			let result: string;
			if (voidTags.has(tag)) {
				result = open;
			} else {
				const close = `</${tag}>`;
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

				result = `${open}${contents}${close}`;
				if (root instanceof StreamRoot) {
					if (root.held === node) {
						root.held = undefined;
						if (!node.value) {
							root.write(
								node.open === undefined ? result : `${contents}${close}`,
							);
						}
					} else if (!root.held && !node.value) {
						root.write(close);
					}
				}
			}

			node.value = result;
		},

		output(root: unknown): StreamOutput | undefined {
			return root instanceof StreamRoot ? new StreamOutput(root) : undefined;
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

function printPlaceholder(renderer: HTMLRenderer, id: string): string {
	return `<!--crank-element:${states.get(renderer)!.nonce}:${id}-->`;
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
	pending?: Map<string, Promise<string>>,
): Array<Promise<string> | string> {
	const {registry, placeholders, pattern} = states.get(renderer)!;
	if (!registry.size && !(pending && pending.size)) {
		return [html];
	}

	const parts: Array<Promise<string> | string> = [];
	let last = 0;
	for (const match of html.matchAll(pattern)) {
		parts.push(html.slice(last, match.index));
		last = match.index + match[0].length;
		const placeholder = placeholders.get(match[1]);
		const part = placeholder
			? renderContents(renderer, placeholder)
			: pending && pending.get(match[1]);
		if (part !== undefined) {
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
		): string {
			let id = ids.get(node);
			if (id === undefined) {
				id = String(nextId++);
				ids.set(node, id);
			}

			placeholders.set(id, {definition, props});
			return `<!--crank-element:${nonce}:${id}-->`;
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
					(root as unknown as StreamRoot).write(
						createPlaceholder(node, definition, props),
					);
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
						{value: createPlaceholder(node, definition, props)},
						...(isLight(definition) ? [] : children),
					],
				});
			},
			remove(data) {
				const id = ids.get(data.node);
				if (id !== undefined) {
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
			return then(super.render(children, root, bridge), (html) => {
				const parts = expand(this, html);
				return parts.some((part) => part instanceof Promise)
					? Promise.all(parts).then((parts) => parts.join(""))
					: parts.join("");
			});
		}

		const stream = new StreamRoot(this, writer);
		return new Promise<string>((resolve) =>
			resolve(super.render(children, stream, bridge)),
		)
			.then(() => {
				// Renders without a root unmount when they finish, and the stream
				// is not a root anything can render into again.
				super.render(null, stream, bridge);
				return stream.end();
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
