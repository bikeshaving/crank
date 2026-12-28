import {suite} from "uvu";
import * as Assert from "uvu/assert";
import * as Sinon from "sinon";
import {formatBoolean, getAttributeName} from "../src/_attrs.js";
import {createElement} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {renderer as htmlRenderer} from "../src/html.js";

// The rules these test are in the "DOM Attributes" section of docs/spec.bs.
const test = suite("props");

let root: HTMLElement;
test.before.each(() => {
	root = document.createElement("div");
});

test.after.each(() => {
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
	Assert.equal([...failures], []);
	Assert.ok(count > 1000);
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
	Assert.equal([...failures], []);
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
			Assert.is(render(tag, {[name]: value}), expected.innerHTML);

			const parsed = document.createElement("div");
			parsed.innerHTML = htmlRenderer.render(
				createElement(tag, {[name]: value}),
			) as string;
			Assert.is(parsed.innerHTML, expected.innerHTML);
		}
	});
}

test("properties whose attribute has another name", () => {
	for (const [tag, props, expected] of [
		["form", {acceptCharset: "utf-8"}, '<form accept-charset="utf-8"></form>'],
		["meta", {httpEquiv: "refresh"}, '<meta http-equiv="refresh">'],
		["div", {ariaLabel: "x"}, '<div aria-label="x"></div>'],
		["input", {defaultValue: "x"}, '<input value="x">'],
	] as const) {
		Assert.is(htmlRenderer.render(createElement(tag, props)), expected);
		renderer.render(null, root);
		Assert.is(render(tag, props), expected);
		Assert.is(render(tag, {}).includes("="), false);
	}
});

test("an input keeps what was typed when its value is undefined", () => {
	render("input", {value: undefined});
	const input = root.firstChild as HTMLInputElement;
	input.value = "typed";
	render("input", {value: undefined});
	Assert.is(input.value, "typed");
});

test("prop: passes values on as they are until it is removed", () => {
	const input = () => root.firstChild as any;
	render("input", {"prop:foo": "x"});
	Assert.is(input().foo, "x");
	render("input", {"prop:foo": null});
	Assert.is(input().foo, null);
	render("input", {"prop:id": "x"});
	Assert.is(render("input", {}), "<input>");
	render("input", {"prop:id": "x"});
	Assert.is(render("input", {id: "y"}), '<input id="y">');
});

test("custom elements only follow the rules for properties of every element", () => {
	class PropsElement extends HTMLElement {
		foo: any = "default";
	}
	customElements.define("props-element", PropsElement);
	const el = () => root.firstChild as PropsElement;
	for (const value of [true, false, null, undefined, "x"]) {
		render("props-element", {foo: value});
		Assert.is(el().foo, value);
	}

	render("props-element", {id: "x", title: "x"});
	Assert.is(
		render("props-element", {id: false, title: null}),
		"<props-element></props-element>",
	);
});

test("onDoubleClick", () => {
	const fn = Sinon.fake();
	render("button", {onDoubleClick: fn});
	root.firstChild!.dispatchEvent(new Event("dblclick"));
	Assert.is(fn.callCount, 1);
	render("button", {});
	root.firstChild!.dispatchEvent(new Event("dblclick"));
	Assert.is(fn.callCount, 1);
});

test("a function is never written to an attribute", () => {
	const mock = Sinon.stub(console, "error");
	try {
		Assert.is(render("div", {onClickCapture: () => {}}), "<div></div>");
		Assert.is(mock.callCount, 1);
	} finally {
		mock.restore();
	}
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
		Assert.is(render("readonly-element", {flag: true}), on);
		Assert.is(render("readonly-element", {flag: value}), off);
	}

	Assert.is(
		htmlRenderer.render(createElement("readonly-element", {flag: false})),
		off,
	);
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
				Assert.is(read(), expected);
				renderer.render(null, root);
				root.innerHTML = htmlRenderer.render(
					createElement("input", props1),
				) as string;
				Assert.is(read(), expected);
				renderer.hydrate(createElement("input", props1), root);
				Assert.is(read(), expected);
				root.innerHTML = "";
			}
		}

		Assert.is(warn.callCount, 0);
	} finally {
		warn.restore();
	}
});

test("unsetting one of two props with the same attribute", () => {
	const input = () => root.firstChild as HTMLInputElement;
	render("input", {defaultValue: "d", value: "v"});
	render("input", {defaultValue: "d"});
	Assert.is(input().value, "d");
	render("input", {defaultValue: "d", value: "v"});
	Assert.is(render("input", {value: "v"}), "<input>");
	Assert.is(input().value, "v");
	for (const [name, other] of [
		["aria-label", "ariaLabel"],
		["ariaLabel", "aria-label"],
	]) {
		renderer.render(null, root);
		render("input", {[name]: "a", [other]: "b"});
		Assert.is(render("input", {[name]: "a"}), '<input aria-label="a">');
	}
});

test("contentEditable can be unset from inherit", () => {
	render("div", {contentEditable: "inherit"});
	Assert.is(render("div", {}), "<div></div>");
});

test("defaultSelected and defaultMuted from the server", () => {
	Assert.is(
		htmlRenderer.render(createElement("option", {defaultSelected: true})),
		"<option selected></option>",
	);
	Assert.is(
		htmlRenderer.render(createElement("video", {defaultMuted: true})),
		"<video muted></video>",
	);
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
			Assert.is(video[name], initial);
			render("video", {[name]: value});
			Assert.is(video[name], value);
			render("video", unset);
			Assert.is(video[name], initial);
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
	Assert.is(root.innerHTML, expected);
	Assert.is(htmlRenderer.render(math), expected);
});

test.run();
