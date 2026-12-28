import {afterEach, beforeEach, describe, expect, test} from "@b9g/libuild/test";
import * as Sinon from "sinon";
import {formatBoolean, getAttributeName} from "../src/_attrs.js";
import {createElement} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {renderer as htmlRenderer} from "../src/html.js";

// The rules these test are in the "DOM Attributes" section of docs/spec.bs.
describe("props", () => {
	let root: HTMLElement;
	beforeEach(() => {
		root = document.createElement("div");
	});

	afterEach(() => {
		renderer.render(null, root);
	});

	const TAGS =
		"a area audio base blockquote body br button canvas caption col data del details dialog div dl embed fieldset form h1 hr iframe img input ins label legend li link map menu meta meter object ol optgroup option output p param pre progress q script select slot source style table tbody td template textarea th thead time title tr track ul video".split(
			" ",
		);

	/** Calls back with every property of every element which can be assigned. */
	function eachProperty(
		callback: (tag: string, name: string, value: unknown) => void,
	): void {
		for (const tag of TAGS) {
			const el = document.createElement(tag) as any;
			for (
				let proto = Object.getPrototypeOf(el);
				// The properties which elements share are only tried on a div.
				proto && (tag === "div" || proto !== HTMLElement.prototype);
				proto = Object.getPrototypeOf(proto)
			) {
				for (const name of Object.keys(proto)) {
					const descriptor = Object.getOwnPropertyDescriptor(proto, name)!;
					if (descriptor.set && !/^(outer|nodeValue|text$)/.test(name)) {
						callback(tag, name, el[name]);
					}
				}
			}
		}
	}

	function render(tag: string, props: Record<string, unknown>): string {
		renderer.render(createElement(tag, props), root);
		return root.innerHTML;
	}

	test("a prop which is unset leaves no trace", () => {
		// Obsolete, not reflected under a name we know, or without a default.
		const known = new Set([
			"async",
			"ch",
			"chOff",
			"encoding",
			"length",
			"preservesPitch",
		]);
		const failures = new Set<string>();
		let count = 0;
		eachProperty((tag, name, initial) => {
			if (known.has(name)) {
				return;
			}

			const values = name.startsWith("on")
				? [() => {}]
				: typeof initial === "boolean"
					? [!initial]
					: typeof initial === "number"
						? [1, 7]
						: typeof initial === "string" || initial === null
							? ["ltr", "auto", "true", "1"]
							: [];
			renderer.render(null, root);
			const fresh = render(tag, {});
			for (const unset of [{}, {[name]: null}, {[name]: undefined}]) {
				renderer.render(null, root);
				if (render(tag, unset) !== fresh) {
					failures.add(`${tag}.${name} at first: ${root.innerHTML}`);
				}

				for (const value of values) {
					renderer.render(null, root);
					try {
						render(tag, {[name]: value});
					} catch (err) {
						// The value is not one which the property takes.
						continue;
					}

					count++;
					if (render(tag, unset) !== fresh) {
						failures.add(`${tag}.${name}: ${root.innerHTML}`);
					}
				}
			}
		});
		expect([...failures]).toEqual([]);
		expect(count > 1000).toBe(true);
	});

	test("every attribute with a word for false is known", () => {
		const failures = new Set<string>();
		eachProperty((tag, name, initial) => {
			const attrName = getAttributeName(name);
			const el = document.createElement(tag) as any;
			if (typeof initial === "boolean") {
				el[name] = false;
				if (el.getAttribute(attrName) !== formatBoolean(attrName, false)) {
					failures.add(`${tag}.${name}`);
				}
			} else if (typeof initial === "string") {
				// An attribute with a fixed set of values only reads as one of them.
				el.setAttribute(attrName, "nonsense");
				if (el[name] !== "nonsense") {
					el.setAttribute(attrName, "false");
					if (
						el[name] === "false" &&
						formatBoolean(attrName, false) !== "false"
					) {
						failures.add(`${tag}.${name}`);
					}
				}
			}
		});
		expect([...failures]).toEqual([]);
	});

	const BOOLEANS: Array<[string, string, string, string]> = [
		// tag, prop, attributes for true, attributes for false
		["button", "disabled", 'disabled=""', ""],
		["div", "hidden", 'hidden=""', ""],
		["a", "id", 'id=""', ""],
		["a", "href", 'href=""', ""],
		["a", "class", 'class=""', ""],
		["a", "className", 'class=""', ""],
		["a", "download", 'download=""', ""],
		["div", "popover", 'popover=""', ""],
		["div", "tabindex", 'tabindex=""', ""],
		["div", "tabIndex", 'tabindex=""', ""],
		["input", "maxLength", 'maxlength=""', ""],
		["div", "data-x", 'data-x=""', ""],
		["div", "attr:id", 'id=""', ""],
		["div", "aria-hidden", 'aria-hidden="true"', 'aria-hidden="false"'],
		["div", "ariaHidden", 'aria-hidden="true"', 'aria-hidden="false"'],
		["div", "attr:aria-hidden", 'aria-hidden="true"', 'aria-hidden="false"'],
		[
			"div",
			"contenteditable",
			'contenteditable="true"',
			'contenteditable="false"',
		],
		[
			"div",
			"contentEditable",
			'contenteditable="true"',
			'contenteditable="false"',
		],
		["div", "spellcheck", 'spellcheck="true"', 'spellcheck="false"'],
		["div", "spellCheck", 'spellcheck="true"', 'spellcheck="false"'],
		["div", "draggable", 'draggable="true"', 'draggable="false"'],
		["div", "translate", 'translate="yes"', 'translate="no"'],
		["div", "autocorrect", 'autocorrect="on"', 'autocorrect="off"'],
		["option", "value", 'value="true"', 'value="false"'],
	];

	for (const [tag, name, whenTrue, whenFalse] of BOOLEANS) {
		test(`${name} is the same from both renderers`, () => {
			for (const [value, attrs] of [
				[true, whenTrue],
				[false, whenFalse],
				[null, ""],
				[undefined, ""],
			] as const) {
				const expected = document.createElement("div");
				expected.innerHTML = `<${tag} ${attrs}></${tag}>`;
				renderer.render(null, root);
				expect(render(tag, {[name]: value})).toBe(expected.innerHTML);

				const parsed = document.createElement("div");
				parsed.innerHTML = htmlRenderer.render(
					createElement(tag, {[name]: value}),
				) as string;
				expect(parsed.innerHTML).toBe(expected.innerHTML);
			}
		});
	}

	test("properties whose attribute has another name", () => {
		for (const [tag, props, expected] of [
			[
				"form",
				{acceptCharset: "utf-8"},
				'<form accept-charset="utf-8"></form>',
			],
			["meta", {httpEquiv: "refresh"}, '<meta http-equiv="refresh">'],
			["div", {ariaLabel: "x"}, '<div aria-label="x"></div>'],
			["input", {defaultValue: "x"}, '<input value="x">'],
		] as const) {
			expect(htmlRenderer.render(createElement(tag, props))).toBe(expected);
			renderer.render(null, root);
			expect(render(tag, props)).toBe(expected);
			expect(render(tag, {}).includes("=")).toBe(false);
		}
	});

	test("an input keeps what was typed when its value is undefined", () => {
		render("input", {value: undefined});
		const input = root.firstChild as HTMLInputElement;
		input.value = "typed";
		render("input", {value: undefined});
		expect(input.value).toBe("typed");
	});

	test("prop: passes values on as they are until it is removed", () => {
		const input = () => root.firstChild as any;
		render("input", {"prop:foo": "x"});
		expect(input().foo).toBe("x");
		render("input", {"prop:foo": null});
		expect(input().foo).toBe(null);
		render("input", {"prop:id": "x"});
		expect(render("input", {})).toBe("<input>");
		render("input", {"prop:id": "x"});
		expect(render("input", {id: "y"})).toBe('<input id="y">');
	});

	test("custom elements only follow the rules for properties of every element", () => {
		class PropsElement extends HTMLElement {
			foo: any = "default";
		}
		customElements.define("props-element", PropsElement);
		const el = () => root.firstChild as PropsElement;
		for (const value of [true, false, null, undefined, "x"]) {
			render("props-element", {foo: value});
			expect(el().foo).toBe(value);
		}

		render("props-element", {id: "x", title: "x"});
		expect(render("props-element", {id: false, title: null})).toBe(
			"<props-element></props-element>",
		);
	});

	test("onDoubleClick", () => {
		const fn = Sinon.fake();
		render("button", {onDoubleClick: fn});
		root.firstChild!.dispatchEvent(new Event("dblclick"));
		expect(fn.callCount).toBe(1);
		render("button", {});
		root.firstChild!.dispatchEvent(new Event("dblclick"));
		expect(fn.callCount).toBe(1);
	});

	test("a function is never written to an attribute", () => {
		const mock = Sinon.stub(console, "error");
		try {
			expect(render("div", {onClickCapture: () => {}})).toBe("<div></div>");
			expect(mock.callCount).toBe(1);
		} finally {
			mock.restore();
		}
	});

	test("switching between the React and DOM name of a prop", () => {
		const fn1 = Sinon.fake();
		const fn2 = Sinon.fake();
		const click = () => (root.firstChild as HTMLElement).click();
		render("button", {onClick: fn1});
		render("button", {onclick: fn2});
		click();
		render("button", {onClick: fn1});
		click();
		render("button", {onClick: fn1, onclick: fn2});
		click();
		expect([fn1.callCount, fn2.callCount]).toEqual([1, 2]);

		const html = {dangerouslySetInnerHTML: {__html: "<b>1</b>"}};
		expect(render("p", html)).toBe("<p><b>1</b></p>");
		expect(render("p", {innerHTML: "2"})).toBe("<p>2</p>");
		expect(render("p", html)).toBe("<p><b>1</b></p>");
		expect(render("p", {...html, innerHTML: "2"})).toBe("<p>2</p>");
		expect(
			htmlRenderer.render(createElement("p", {...html, innerHTML: "2"})),
		).toBe("<p>2</p>");
		expect(render("p", {})).toBe("<p></p>");
	});
});
