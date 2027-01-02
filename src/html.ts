import {Portal, Renderer} from "./crank.js";
import type {Children, Context, ElementValue, RenderAdapter} from "./crank.js";
import {camelToKebabCase, formatStyleValue} from "./_css.js";
import {formatBoolean, getAttributeName} from "./_attrs.js";
import {fromReactName, fromReactValue, hasInnerHTML} from "./_react.js";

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

		text({value}: {value: string}): TextNode {
			return {value: escape(value), raw: value};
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
		}: {
			tag: string | symbol;
			tagName: string;
			node: TextNode;
			props: Record<string, any>;
			children: Array<TextNode | string>;
			scope: string | undefined;
			root: TextNode | undefined;
		}): void {
			if (tag === Portal) {
				return;
			} else if (typeof tag !== "string") {
				throw new Error(`Unknown tag: ${tagName}`);
			}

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
			const open = `<${tag}${attrs.length ? " " : ""}${attrs}>`;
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
			}

			node.value = result;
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

interface Placeholder {
	tag: string;
	definition: Definition;
	props: Record<string, any>;
	children: string;
}

interface CustomElementState {
	registry: Map<string, Definition>;
	// By id, for each root. An entry lives as long as its node, because a node
	// Crank keeps across renders (copy, a reused element) expands again.
	getPlaceholders(root: unknown): Map<string, Placeholder>;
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

// Replaces each placeholder in rendered HTML with its element, rendered in a
// root of its own as it would be in a browser.
function expand(
	renderer: HTMLRenderer,
	html: Promise<string> | string,
	root: unknown,
): Promise<string> | string {
	return then(html, (html) => {
		const {registry, getPlaceholders, pattern} = states.get(renderer)!;
		if (!registry.size) {
			return html;
		}

		const placeholders = getPlaceholders(root);
		const parts: Array<Promise<string> | string> = [];
		let isAsync = false;
		let last = 0;
		for (const match of html.matchAll(pattern)) {
			parts.push(html.slice(last, match.index));
			last = match.index + match[0].length;
			const placeholder = placeholders.get(match[1]);
			if (placeholder) {
				const part = expandElement(renderer, placeholder, root);
				if (part instanceof Promise) {
					// A later element may throw before anything reads this one.
					part.catch(() => {});
					isAsync = true;
				}

				parts.push(part);
			}
		}

		parts.push(html.slice(last));
		return isAsync
			? Promise.all(parts).then((parts) => parts.join(""))
			: parts.join("");
	});
}

// Turns the props which are printed in a different form into attributes, so
// that render reads the same values from the element as the browser would.
function normalizeProps(original: Record<string, any>): Record<string, any> {
	const props: Record<string, any> = {};
	for (const name in original) {
		const attr = getAttributeName(name);
		if (attr !== name && original[attr] != null) {
			continue;
		}

		const value = original[name];
		props[attr] =
			typeof value === "boolean"
				? // true is kept for attributes which only have to be present
					formatBoolean(attr.replace(/^attr:/, ""), value) || value
				: value;
	}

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

function expandElement(
	renderer: HTMLRenderer,
	{tag, definition, props, children}: Placeholder,
	root: unknown,
): Promise<string> | string {
	const prepared = definition.prepare(normalizeProps(props));
	if (prepared.template === null) {
		if (children) {
			console.error(
				`<${tag}> renders into itself, so its children are ignored. Use a shadow root and a <slot> to show them.`,
			);
		}

		return then(renderer.render(prepared.children), print);
	}

	// Light children follow the declarative shadow root, where slots project
	// them.
	const template = printAttrs("template", prepared.template);
	const inner = expand(renderer, children, root);
	if (inner instanceof Promise) {
		// The contents may throw before anything reads the children.
		inner.catch(() => {});
	}

	return then(renderer.render(prepared.children), (contents) =>
		then(inner, (children) =>
			print(`<template ${template}>${contents}</template>${children}`),
		),
	);

	function print(inner: string): string {
		// The tag's attributes come from its props, as for any element.
		const attrs = printAttrs(tag, props);
		return `<${tag}${attrs.length ? " " : ""}${attrs}>${inner}</${tag}>`;
	}
}

export class HTMLRenderer extends Renderer<TextNode, string, any, string> {
	constructor() {
		const registry = new Map<string, Definition>();
		// Renders without a root share a map. The others belong to their root, so
		// that a root which is dropped without being unmounted takes them along.
		const rootless = new Map<string, Placeholder>();
		const rooted = new WeakMap<object, Map<string, Placeholder>>();
		const getPlaceholders = (root: unknown): Map<string, Placeholder> => {
			if (typeof root !== "object" || root === null) {
				return rootless;
			}

			let placeholders = rooted.get(root);
			if (!placeholders) {
				placeholders = new Map();
				rooted.set(root, placeholders);
			}

			return placeholders;
		};
		const nonce = Math.random().toString(36).slice(2);
		const ids = new WeakMap<TextNode, string>();
		let nextId = 0;
		let removed: Array<() => unknown> = [];
		super({
			...impl,
			arrange(data) {
				const {tag, node, props, children, scope, root} = data;
				// Inside SVG and MathML, a hyphenated tag is a foreign element, not
				// a custom element.
				const definition =
					typeof tag === "string" && scope === undefined
						? registry.get(tag)
						: undefined;
				if (!definition) {
					return impl.arrange!(data);
				} else if ("innerHTML" in props || "dangerouslySetInnerHTML" in props) {
					console.error(
						`<${tag as string}> is a defined custom element, so its innerHTML is ignored.`,
					);
				}

				// A defined element renders in a root of its own once this render
				// finishes, so for now it is a placeholder. Text is escaped, so no
				// rendered text can contain one.
				let id = ids.get(node);
				if (id === undefined) {
					id = String(nextId++);
					ids.set(node, id);
				}

				getPlaceholders(root).set(id, {
					tag: tag as string,
					definition,
					props,
					children: join(children),
				});
				node.value = `<!--crank-element:${nonce}:${id}-->`;
			},
			remove(data) {
				const id = ids.get(data.node);
				if (id !== undefined) {
					// A render without a root removes its nodes before its HTML is
					// expanded, so the placeholders have to outlive them.
					if (!removed.length) {
						setTimeout(() => {
							for (const remove of removed) {
								remove();
							}

							removed = [];
						});
					}

					const placeholders = getPlaceholders(data.root);
					removed.push(() => placeholders.delete(id));
				}

				impl.remove?.(data);
			},
		});
		states.set(this, {
			registry,
			getPlaceholders,
			pattern: new RegExp(`<!--crank-element:${nonce}:(\\d+)-->`, "g"),
		});
	}

	render(
		children: Children,
		root?: any,
		bridge?: Context,
	): Promise<string> | string {
		return expand(this, super.render(children, root, bridge), root);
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
}

export const renderer = new HTMLRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
