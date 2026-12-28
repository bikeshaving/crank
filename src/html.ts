import {Portal, Renderer} from "./crank.js";
import type {ElementValue, RenderAdapter} from "./crank.js";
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
				// class={{"foo bar": true, "baz": false}} syntax
				const classes = Object.keys(value)
					.filter((k) => value[k])
					.join(" ");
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

export class HTMLRenderer extends Renderer<TextNode, string, any, string> {
	constructor() {
		super(impl);
	}
}

export const renderer = new HTMLRenderer();

declare global {
	module Crank {
		interface EventMap extends GlobalEventHandlersEventMap {}
	}
}
