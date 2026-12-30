import {afterEach, beforeEach, describe, expect, test} from "@b9g/libuild/test";
import * as Sinon from "sinon";
import {formatBoolean, getAttributeName} from "../src/_attrs.js";
import {type Context, Copy, createElement, Renderer} from "../src/crank.js";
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
		// Obsolete, or a state which is not ours to reset.
		const known = new Set(["async", "encoding", "length"]);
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

	test("a property of a custom element which is read-only", () => {
		class ReadonlyElement extends HTMLElement {
			get flag(): boolean {
				return this.hasAttribute("flag");
			}
		}
		customElements.define("readonly-element", ReadonlyElement);
		const off = "<readonly-element></readonly-element>";
		const on = '<readonly-element flag=""></readonly-element>';
		for (const value of [false, null, undefined]) {
			expect(render("readonly-element", {flag: true})).toBe(on);
			expect(render("readonly-element", {flag: value})).toBe(off);
		}

		expect(
			htmlRenderer.render(createElement("readonly-element", {flag: false})),
		).toBe(off);
	});

	test("props with the same attribute", () => {
		const read = () => {
			const el = root.firstChild as HTMLInputElement;
			return [el.value, el.checked, el.getAttribute("aria-label")].join();
		};
		const checkbox = {type: "checkbox", value: "x"};
		const warn = Sinon.stub(console, "warn");
		try {
			for (const [props, expected] of [
				[{defaultValue: "d", value: "v"}, "v,false,"],
				[{defaultValue: "d", value: undefined}, "d,false,"],
				[{defaultValue: null, value: "v"}, "v,false,"],
				[{...checkbox, defaultChecked: true, checked: false}, "x,false,"],
				[{...checkbox, defaultChecked: true, checked: undefined}, "x,true,"],
				[{...checkbox, defaultChecked: false, checked: true}, "x,true,"],
				[{"aria-label": "a", ariaLabel: undefined}, ",false,a"],
				[{"aria-label": null, ariaLabel: "a"}, ",false,a"],
			] as Array<[Record<string, unknown>, string]>) {
				const reversed = Object.fromEntries(Object.entries(props).reverse());
				for (const props1 of [props, reversed]) {
					renderer.render(null, root);
					render("input", props1);
					expect(read()).toBe(expected);
					renderer.render(null, root);
					root.innerHTML = htmlRenderer.render(
						createElement("input", props1),
					) as string;
					expect(read()).toBe(expected);
					renderer.hydrate(createElement("input", props1), root);
					expect(read()).toBe(expected);
					root.innerHTML = "";
				}
			}

			expect(warn.callCount).toBe(0);
		} finally {
			warn.restore();
		}
	});

	test("unsetting one of two props with the same attribute", () => {
		const input = () => root.firstChild as HTMLInputElement;
		render("input", {defaultValue: "d", value: "v"});
		render("input", {defaultValue: "d"});
		expect(input().value).toBe("d");
		render("input", {defaultValue: "d", value: "v"});
		expect(render("input", {value: "v"})).toBe("<input>");
		expect(input().value).toBe("v");
		for (const [name, other] of [
			["aria-label", "ariaLabel"],
			["ariaLabel", "aria-label"],
		]) {
			renderer.render(null, root);
			render("input", {[name]: "a", [other]: "b"});
			expect(render("input", {[name]: "a"})).toBe('<input aria-label="a">');
		}
	});

	test("contentEditable can be unset from inherit", () => {
		render("div", {contentEditable: "inherit"});
		expect(render("div", {})).toBe("<div></div>");
	});

	test("defaultSelected and defaultMuted from the server", () => {
		expect(
			htmlRenderer.render(createElement("option", {defaultSelected: true})),
		).toBe("<option selected></option>");
		expect(
			htmlRenderer.render(createElement("video", {defaultMuted: true})),
		).toBe("<video muted></video>");
	});

	test("an undefined prop does not hide its React name", () => {
		const fn = Sinon.fake();
		for (const props of [
			{onclick: undefined, onClick: fn},
			{onClick: fn, onclick: undefined},
		]) {
			renderer.render(null, root);
			render("button", {onclick: () => {}});
			render("button", props);
			(root.firstChild as HTMLElement).click();
		}

		expect(fn.callCount).toBe(2);
		const html = {
			innerHTML: undefined,
			dangerouslySetInnerHTML: {__html: "<b>1</b>"},
		};
		renderer.render(null, root);
		expect(render("p", html)).toBe("<p><b>1</b></p>");
		expect(htmlRenderer.render(createElement("p", html))).toBe(
			"<p><b>1</b></p>",
		);
		for (const props of [
			{"stroke-width": undefined, strokeWidth: 2},
			{strokeWidth: 2, "stroke-width": undefined},
		]) {
			const svg = createElement("svg", null, createElement("path", props));
			const expected = '<svg><path stroke-width="2"></path></svg>';
			renderer.render(null, root);
			renderer.render(svg, root);
			expect(root.innerHTML).toBe(expected);
			expect(htmlRenderer.render(svg)).toBe(expected);
		}
	});

	test("media properties without an attribute go back to their defaults", () => {
		for (const [name, value, initial] of [
			["defaultPlaybackRate", 2, 1],
			["playbackRate", 2, 1],
			["preservesPitch", false, true],
			["volume", 0.5, 1],
		] as const) {
			for (const unset of [{}, {[name]: null}, {[name]: undefined}]) {
				renderer.render(null, root);
				render("video", unset);
				const video = root.firstChild as any;
				expect(video[name]).toBe(initial);
				render("video", {[name]: value});
				expect(video[name]).toBe(value);
				render("video", unset);
				expect(video[name]).toBe(initial);
			}
		}
	});

	test("encoding is an attribute of its own in MathML", () => {
		const math = createElement(
			"math",
			null,
			createElement("annotation", {encoding: "application/x-tex"}),
		);
		const expected =
			'<math><annotation encoding="application/x-tex"></annotation></math>';
		renderer.render(math, root);
		expect(root.innerHTML).toBe(expected);
		expect(htmlRenderer.render(math)).toBe(expected);
	});

	test("a class which is null removes the one of className", () => {
		renderer.render(createElement("p", {className: "a"}), root);
		renderer.render(createElement("p", {className: "a", class: null}), root);
		expect(root.innerHTML).toBe("<p></p>");
		renderer.render(createElement("p", {className: "a"}), root);
		expect(root.innerHTML).toBe('<p class="a"></p>');
	});

	test("a new element is not read from", () => {
		const get = Sinon.spy(Element.prototype, "getAttribute");
		const remove = Sinon.spy(Element.prototype, "removeAttribute");
		try {
			renderer.render(
				createElement("p", {class: null, "aria-label": "a", "data-a": "b"}),
				root,
			);
			expect(root.innerHTML).toBe('<p aria-label="a" data-a="b"></p>');
			expect(get.callCount).toBe(0);
			expect(remove.callCount).toBe(0);
		} finally {
			get.restore();
			remove.restore();
		}
	});

	test("the props which are for Crank are not set or printed", () => {
		const props = {key: "k", ref: () => {}, copy: false, hydrate: false};
		for (const tag of ["p", "x-props"]) {
			for (const value of ["a", "b"]) {
				const el = createElement(tag, {...props, title: value}, "text");
				const expected = `<${tag} title="${value}">text</${tag}>`;
				renderer.render(el, root);
				expect(root.innerHTML).toBe(expected);
				expect(htmlRenderer.render(el)).toBe(expected);
			}

			const node = root.firstChild as any;
			for (const name of Object.keys(props)) {
				expect(name in node).toBe(false);
			}

			// They are not set when they are removed either.
			renderer.render(createElement(tag, {key: "k"}), root);
			expect(root.firstChild).toBe(node);
			expect(root.innerHTML).toBe(`<${tag}></${tag}>`);
			expect("ref" in node).toBe(false);
		}
	});

	test("a props object which is changed between renders", () => {
		const props: Record<string, unknown> = {title: "a", id: "a"};
		renderer.render(createElement("p", props), root);
		props.title = "b";
		delete props.id;
		renderer.render(createElement("p", props), root);
		expect(root.innerHTML).toBe('<p title="b"></p>');
	});

	test("copying props does not change the element", () => {
		renderer.render(createElement("p", {title: "a", id: "a"}, "1"), root);
		const copied = createElement("p", {title: Copy, id: "b"}, "2");
		renderer.render(copied, root);
		expect(root.innerHTML).toBe('<p title="a" id="b">2</p>');
		expect(copied.props).toEqual({title: Copy, id: "b", children: "2"});
		const partial = createElement("p", {copy: "!id", id: "c"}, "3");
		renderer.render(partial, root);
		expect(root.innerHTML).toBe('<p title="a" id="c">2</p>');
		expect(partial.props).toEqual({copy: "!id", id: "c", children: "3"});
	});

	test("adapters receive the props of the element", () => {
		const seen: Array<unknown> = [];
		const custom = new Renderer<any, any, any, any>({
			create: ({props}) => (seen.push(props), {}),
			patch: ({props, oldProps}) => void seen.push(props, oldProps),
		});
		const customRoot = {};
		const el1 = createElement("a", {key: "k", id: 1}, "1");
		const el2 = createElement("a", {key: "k", id: 2}, "2");
		custom.render(el1, customRoot);
		custom.render(el2, customRoot);
		expect(seen).toEqual([el1.props, el2.props, el1.props]);
		custom.render(null, customRoot);
	});

	test("adapters create nodes with their props", () => {
		const calls: Array<string> = [];
		const custom = new Renderer<any, any, any, any>({
			create: ({props}) => (calls.push(`create ${props.id}`), {}),
			patch: ({props}) => void calls.push(`patch ${props.id}`),
		});
		const customRoot = {};
		custom.render(createElement("a", {id: 1}), customRoot);
		expect(calls).toEqual(["create 1"]);
		custom.render(createElement("a", {id: 2}), customRoot);
		expect(calls).toEqual(["create 1", "patch 2"]);
		custom.render(null, customRoot);
	});

	test("a parent refreshes while the props of a new element are set", () => {
		let created = 0;
		class NoisyElement extends HTMLElement {
			constructor() {
				super();
				created++;
			}

			onnoisy: (() => void) | null = null;
			set value(_: string) {
				if (this.onnoisy) this.onnoisy();
			}
		}

		customElements.define("noisy-element", NoisyElement);
		let renders = 0;
		function* Parent(this: Context) {
			const onnoisy = () => {
				if (renders < 2) this.refresh();
			};
			for ({} of this) {
				renders++;
				yield createElement(
					"div",
					null,
					createElement("noisy-element", {
						onnoisy,
						value: "1",
						id: `n${renders}`,
					}),
				);
			}
		}

		renderer.render(createElement(Parent), root);
		expect(renders).toBe(2);
		expect(created).toBe(1);
		expect(root.querySelectorAll("noisy-element").length).toBe(1);
	});

	test("a prop is removed when another one is undefined", () => {
		renderer.render(createElement("p", {title: "a"}), root);
		renderer.render(createElement("p", {id: undefined}), root);
		expect(root.innerHTML).toBe("<p></p>");
	});
});
