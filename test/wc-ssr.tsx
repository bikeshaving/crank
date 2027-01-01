/// <reference lib="dom" />
/** @jsx createElement */
import {describe, test, afterEach, expect} from "@b9g/libuild/test";
import {createElement} from "../src/crank.js";
import type {Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {Suspense, SuspenseList} from "../src/async.js";
import {HTMLRenderer} from "../src/html.js";
import {CrankHTMLElement} from "../src/wc.js";
import type {ElementProps} from "../src/wc.js";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("wc SSR", () => {
	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	let uid = 0;
	const tag = (name: string) => `${name}-ssr-${uid++}`;

	function serve(html: string): HTMLElement {
		const container = document.createElement("div");
		(container as any).setHTMLUnsafe(html);
		document.body.appendChild(container);
		return container;
	}

	test("a light DOM element hydrates its content", () => {
		const name = tag("x-money");
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {amount: Number};
			render({amount}: {amount: number}) {
				return <span>${(amount / 100).toFixed(2)}</span>;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const page = html.render(createElement(name, {amount: "4999"})) as string;
		expect(page).toBe(`<${name} amount="4999"><span>$49.99</span></${name}>`);

		const container = document.createElement("div");
		container.innerHTML = page;
		const span = container.querySelector("span");
		document.body.appendChild(container);
		expect(container.innerHTML).toBe(page);
		expect(container.querySelector("span")).toBe(span);
	});

	test("renders a shadow DOM element as a declarative shadow root", () => {
		const name = tag("x-card");
		class El extends CrankHTMLElement {
			render() {
				return (
					<b>
						<slot />
					</b>
				);
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(html.render(createElement(name, null, <p>light</p>))).toBe(
			`<${name}><template shadowrootmode="open"><b><slot></slot></b></template><p>light</p></${name}>`,
		);
	});

	test("emits shadow root options as template attributes", () => {
		const name = tag("x-closed");
		class El extends CrankHTMLElement {
			static shadow = {mode: "closed", delegatesFocus: true} as const;
			render() {
				return <i />;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(html.render(createElement(name, null))).toBe(
			`<${name}><template shadowrootmode="closed" shadowrootdelegatesfocus><i></i></template></${name}>`,
		);
	});

	test("expands nested elements", () => {
		const inner = tag("x-inner");
		const outer = tag("x-outer");
		class Inner extends CrankHTMLElement {
			render() {
				return "inner";
			}
		}

		class Outer extends CrankHTMLElement {
			render() {
				return createElement(inner, null);
			}
		}

		customElements.define(inner, Inner);
		customElements.define(outer, Outer);
		const html = new HTMLRenderer();
		html.define(inner, Inner);
		html.define(outer, Outer);
		expect(html.render(createElement(outer, null))).toBe(
			`<${outer}><template shadowrootmode="open"><${inner}><template shadowrootmode="open">inner</template></${inner}></template></${outer}>`,
		);
	});

	test("assigns properties the element defines", () => {
		const name = tag("x-list");
		class El extends CrankHTMLElement {
			_items: Array<string> = [];
			get items() {
				return this._items;
			}

			set items(value) {
				this._items = value;
				this.requestUpdate();
			}

			render() {
				return this.items.map((item) => <li>{item}</li>);
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(html.render(createElement(name, {items: ["a", "b"]}))).toBe(
			`<${name}><template shadowrootmode="open"><li>a</li><li>b</li></template></${name}>`,
		);
		expect(
			html.render(
				createElement(name, {"prop:items": ["a", "b"], "attr:label": "c"}),
			),
		).toBe(
			`<${name} label="c"><template shadowrootmode="open"><li>a</li><li>b</li></template></${name}>`,
		);
	});

	test("async render", async () => {
		const name = tag("x-async");
		class El extends CrankHTMLElement {
			async render() {
				await new Promise((resolve) => setTimeout(resolve));
				return <span>loaded</span>;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(await html.render(createElement(name, null))).toBe(
			`<${name}><template shadowrootmode="open"><span>loaded</span></template></${name}>`,
		);
	});

	test("define rejects classes which are not CrankHTMLElements", () => {
		const html = new HTMLRenderer();
		expect(() => html.define("x-nope", class {} as any)).toThrow(
			"is not a CrankHTMLElement",
		);
	});

	function captureWarnings(fn: () => void): Array<unknown> {
		const warnings: Array<unknown> = [];
		const warn = console.warn;
		const error = console.error;
		console.warn = console.error = (...args: Array<unknown>) =>
			warnings.push(args[0]);
		try {
			fn();
		} finally {
			console.warn = warn;
			console.error = error;
		}

		return warnings;
	}

	test("a light DOM element replaces hand-written fallback content", () => {
		const name = tag("x-time");
		class El extends CrankHTMLElement {
			static shadow = null;
			static props = {datetime: String};
			render({datetime}: {datetime: string}) {
				return <time>{datetime}</time>;
			}
		}

		const container = serve(`<${name} datetime="2026-10-22">Oct 22</${name}>`);
		const warnings = captureWarnings(() => customElements.define(name, El));
		expect(container.innerHTML).toBe(
			`<${name} datetime="2026-10-22"><time>2026-10-22</time></${name}>`,
		);
		expect(warnings.length).toBe(1);
	});

	test("an async light DOM render shows the fallback content until it commits", async () => {
		const name = tag("x-slow");
		class El extends CrankHTMLElement {
			static shadow = null;
			async render() {
				await new Promise((resolve) => setTimeout(resolve, 5));
				return <b>ready</b>;
			}
		}

		const container = serve(`<${name}>loading</${name}>`);
		customElements.define(name, El);
		const el = container.firstElementChild as El;
		expect(el.innerHTML).toBe("loading");
		await el.updateComplete;
		expect(el.innerHTML).toBe("<b>ready</b>");
	});

	test("an undefined custom element's children hydrate like any element's", () => {
		const name = tag("x-wrapper");
		function App() {
			return <main>{createElement(name, null, <p>hi</p>)}</main>;
		}

		const container = document.createElement("div");
		document.body.appendChild(container);
		container.innerHTML = `<main><${name}><p>hi</p></${name}></main>`;
		const p = container.querySelector("p");
		const warnings = captureWarnings(() =>
			renderer.hydrate(<App />, container),
		);
		expect(container.innerHTML).toBe(
			`<main><${name}><p>hi</p></${name}></main>`,
		);
		expect(container.querySelector("p")).toBe(p);
		expect(warnings).toEqual([]);
		renderer.render(null, container);
	});

	test("an element defined after the markup is parsed adopts its nodes", () => {
		const name = tag("x-late");
		class El extends CrankHTMLElement {
			render() {
				return <span>hello</span>;
			}
		}

		const container = serve(
			`<${name}><template shadowrootmode="open"><span>hello</span></template></${name}>`,
		);
		const el = container.firstElementChild!;
		const span = el.shadowRoot!.firstChild;
		customElements.define(name, El);
		expect(el.shadowRoot!.innerHTML).toBe("<span>hello</span>");
		expect(el.shadowRoot!.firstChild).toBe(span);
	});

	test("an open declarative shadow root is hydrated, not appended to", () => {
		const name = tag("x-open");
		class El extends CrankHTMLElement {
			render() {
				return <span>client</span>;
			}
		}

		const container = serve(
			`<${name}><template shadowrootmode="open"><span>ssr</span></template></${name}>`,
		);
		customElements.define(name, El);
		const el = container.firstElementChild!;
		expect(el.shadowRoot!.innerHTML).toBe("<span>client</span>");
	});

	test("a closed declarative shadow root is rendered fresh", () => {
		const name = tag("x-closed");
		let root: ShadowRoot | null = null;
		class El extends CrankHTMLElement {
			static shadow = {mode: "closed"} as const;
			render(_props: unknown, ctx: Context) {
				ctx.after((value: any) => {
					root = value.getRootNode();
				});
				return <span>client</span>;
			}
		}

		serve(
			`<${name}><template shadowrootmode="closed"><span>ssr</span></template></${name}>`,
		);
		customElements.define(name, El);
		expect(root!.innerHTML).toBe("<span>client</span>");
	});

	test("the author's attachInternals call still works with a declarative shadow root", () => {
		const name = tag("x-internals");
		let internals: ElementInternals | undefined;
		class El extends CrankHTMLElement {
			static formAssociated = true;
			constructor() {
				super();
				internals = this.attachInternals();
			}

			render() {
				return <span />;
			}
		}

		serve(
			`<${name}><template shadowrootmode="open"><span></span></template></${name}>`,
		);
		customElements.define(name, El);
		expect(internals).toBeDefined();
	});

	test("a page hydrated by Crank keeps a light DOM element's own content", async () => {
		const name = tag("x-own");
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {n: String};
			render({n}: {n: string}) {
				return <span>{n}</span>;
			}
		}

		const html = new HTMLRenderer();
		html.define(name, El);
		customElements.define(name, El);
		function App({n}: {n: string}) {
			return <main>{createElement(name, {n})}</main>;
		}

		document.body.innerHTML = html.render(<App n="1" />) as string;
		const span = document.body.querySelector("span");
		renderer.hydrate(<App n="1" />, document.body);
		expect(document.body.innerHTML).toBe(
			`<main><${name} n="1"><span>1</span></${name}></main>`,
		);
		expect(document.body.querySelector("span")).toBe(span);

		renderer.render(<App n="2" />, document.body);
		await flush();
		expect(document.body.innerHTML).toBe(
			`<main><${name} n="2"><span>2</span></${name}></main>`,
		);
	});

	test("a shadow DOM element hydrates with its light children", () => {
		const name = tag("x-wrap");
		class El extends CrankHTMLElement {
			render() {
				return (
					<b>
						<slot />
					</b>
				);
			}
		}

		const html = new HTMLRenderer();
		html.define(name, El);
		customElements.define(name, El);
		function App() {
			return createElement(name, null, <p>light</p>);
		}

		const container = document.createElement("div");
		(container as any).setHTMLUnsafe(html.render(<App />));
		document.body.appendChild(container);
		const p = container.querySelector("p");
		renderer.hydrate(<App />, container);
		const el = container.firstElementChild!;
		expect(el.innerHTML).toBe("<p>light</p>");
		expect(el.shadowRoot!.innerHTML).toBe("<b><slot></slot></b>");
		expect(container.querySelector("p")).toBe(p);
	});

	test("children passed to a light DOM element are ignored with an error", () => {
		const name = tag("x-kids");
		class El extends CrankHTMLElement {
			static shadow = null;

			render() {
				return <span>own</span>;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const errors: Array<string> = [];
		const error = console.error;
		console.error = (message: string) => errors.push(message);
		try {
			expect(html.render(createElement(name, null, <b>child</b>))).toBe(
				`<${name}><span>own</span></${name}>`,
			);
		} finally {
			console.error = error;
		}

		expect(errors.length).toBe(1);
		expect(errors[0]).toContain("children are ignored");
	});

	for (const first of ["the element", "the page"]) {
		for (const isAsync of [false, true]) {
			test(`${isAsync ? "an async" : "a sync"} light DOM element keeps its nodes when ${first} hydrates first`, async () => {
				const name = tag("x-order");
				class El extends CrankHTMLElement {
					static shadow = null;
					render(): any {
						return isAsync ? flush().then(() => <input />) : <input />;
					}
				}

				function App() {
					return <main>{createElement(name, null)}</main>;
				}

				const page = `<main><${name}><input></${name}></main>`;
				const container = serve(page);
				const input = container.querySelector("input");
				const warnings = captureWarnings(() => {
					if (first === "the element") {
						customElements.define(name, El);
						renderer.hydrate(<App />, container);
					} else {
						renderer.hydrate(<App />, container);
						customElements.define(name, El);
					}
				});
				const el = container.querySelector(name) as El;
				await el.updateComplete;
				expect(container.innerHTML).toBe(page);
				expect(container.querySelector("input")).toBe(input);
				expect(warnings).toEqual([]);
				renderer.render(null, container);
			});
		}
	}
});

describe("wc state", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	let uid = 0;
	const tag = (name: string) => `${name}-state-${uid++}`;

	test("a closed shadow root is not reachable through a global symbol", () => {
		const name = tag("x-private");
		class El extends CrankHTMLElement {
			static shadow = {mode: "closed"} as const;
			render() {
				return <span />;
			}
		}

		customElements.define(name, El);
		const el = document.createElement(name);
		for (const sym of Object.getOwnPropertySymbols(el)) {
			expect(String((el as any)[sym]?.root)).not.toContain("ShadowRoot");
		}
	});

	test("declared props reflect on the server", () => {
		const name = tag("x-declared");
		class El extends CrankHTMLElement<typeof El> {
			static props = {
				value: Number,
				open: Boolean,
				size: ["medium", "small"] as const,
			};
			render({value, open, size}: ElementProps<typeof El>) {
				return (
					<span>
						{value}:{String(open)}:{size}
					</span>
				);
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(
			html.render(
				createElement(name, {
					value: 5,
					open: true,
					size: "Small",
				}),
			),
		).toBe(
			`<${name} value="5" open size="Small"><template shadowrootmode="open"><span>5:true:small</span></template></${name}>`,
		);
	});

	test("a property set before upgrade renders once", async () => {
		const name = tag("x-preset");
		let renders = 0;
		const el = document.createElement(name) as any;
		el.label = "preset";
		document.body.appendChild(el);
		class El extends CrankHTMLElement {
			static shadow = null;

			_label = "";
			get label() {
				return this._label;
			}

			set label(value) {
				this._label = value;
				this.requestUpdate();
			}

			render() {
				renders++;
				return <span>{this.label}</span>;
			}
		}

		customElements.define(name, El);
		await flush();
		expect(el.innerHTML).toBe("<span>preset</span>");
		expect(renders).toBe(1);
	});
});

describe("wc SSR parity", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	let uid = 0;
	const tag = (name: string) => `${name}-parity-${uid++}`;

	test("the server tag prints its props, as for any element", () => {
		const name = tag("x-attrs");
		class El extends CrankHTMLElement {
			static props = {label: String};
			render({label}: {label: string}) {
				return label;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(
			html.render(
				createElement(name, {
					label: "hi",
					class: {a: true, b: false},
					open: true,
				}),
			),
		).toBe(
			`<${name} label="hi" class="a" open><template shadowrootmode="open">hi</template></${name}>`,
		);
	});

	test("a getter-only property becomes an attribute", () => {
		const name = tag("x-getter");
		class El extends CrankHTMLElement {
			get value() {
				return "fixed";
			}

			render() {
				return this.value;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(html.render(createElement(name, {value: "x"}))).toBe(
			`<${name} value="x"><template shadowrootmode="open">fixed</template></${name}>`,
		);
	});

	test("meta props stay on the host", () => {
		const name = tag("x-meta");
		class El extends CrankHTMLElement {
			render() {
				return "ok";
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const errors: Array<unknown> = [];
		const error = console.error;
		console.error = (...args: Array<unknown>) => errors.push(args[0]);
		try {
			expect(
				html.render(createElement(name, {key: "k", copy: "!a", hydrate: "!a"})),
			).toBe(
				`<${name}><template shadowrootmode="open">ok</template></${name}>`,
			);
		} finally {
			console.error = error;
		}

		expect(errors).toEqual([]);
	});

	test("render reads the same attributes as are printed", () => {
		const name = tag("x-attrs");
		class El extends CrankHTMLElement {
			static props = {open: Boolean};
			get fixed() {
				return 1;
			}

			render({open}: {open: boolean}) {
				return [
					String(open),
					this.className,
					String(this.getAttribute("style")),
				].join(" ");
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const render = (props: Record<string, unknown>) => {
			const result = html.render(createElement(name, props)) as string;
			return result.replace(/<.*?>/g, "");
		};
		expect(render({open: ""})).toBe("true  null");
		expect(render({className: "a"})).toBe("false a null");
		expect(render({class: {a: true, b: false}})).toBe("false a null");
		expect(render({style: {color: "red"}})).toBe("false  color:red;");
		// Objects are not assigned to properties which only have a getter.
		expect(render({fixed: {}, dataset: {a: 1}})).toBe("false  null");
	});

	test("an error in a constructor is thrown as it is", () => {
		const name = tag("x-constructor");
		class El extends CrankHTMLElement {
			constructor() {
				super();
				throw new Error("mine");
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(() => html.render(createElement(name, null))).toThrow("mine");
	});

	test("define validates names and classes", () => {
		const a = tag("x-def");
		const b = tag("x-def");
		class El extends CrankHTMLElement {}
		class Other extends CrankHTMLElement {}
		const html = new HTMLRenderer();
		expect(() => html.define("div", El)).toThrow(
			"not a valid custom element name",
		);
		expect(() => html.define("font-face", El)).toThrow(
			"not a valid custom element name",
		);
		html.define(a, El);
		// Defining the same tag with the same class again is a no-op.
		html.define(a, El);
		expect(() => html.define(a, Other)).toThrow("already been defined");
		expect(() => html.define(b, El)).toThrow("already been defined");
	});

	test("an undefined class reports how to fix it", () => {
		const name = tag("x-undefined");
		class El extends CrankHTMLElement {}
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(() => html.render(createElement(name, null))).toThrow(
			"customElements.define",
		);
	});

	test("events named like built-in handlers keep the platform's handler", () => {
		const name = tag("x-change");
		class El extends CrankHTMLElement {
			static events = {change: Event, bounce: Event};
			render() {
				return null;
			}
		}

		customElements.define(name, El);
		const el = document.createElement(name) as El & {onbounce: unknown};
		expect(Object.getOwnPropertyDescriptor(el, "onchange")).toBe(undefined);
		expect(Object.getOwnPropertyDescriptor(el, "onbounce")).toBeDefined();
		let fired = 0;
		el.onchange = () => fired++;
		el.dispatchEvent(new Event("change"));
		expect(fired).toBe(1);
	});
});

describe("wc SSR isolation", () => {
	test("provisions do not cross an element, as in a browser", () => {
		const name = "x-consumer-ssr-isolation";
		class El extends CrankHTMLElement {
			render(_props: unknown, ctx: Context) {
				return String(ctx.consume("theme"));
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		function* Provider(this: Context, {children}: {children: unknown}) {
			this.provide("theme", "dark");
			for ({children} of this) {
				yield children as any;
			}
		}

		expect(
			html.render(
				<Provider>
					<main>{createElement(name, null)}</main>
				</Provider>,
			),
		).toBe(
			`<main><${name}><template shadowrootmode="open">undefined</template></${name}></main>`,
		);
	});
});

describe("wc SSR rendering again", () => {
	let uid = 0;
	const tag = (name: string) => `${name}-again-${uid++}`;

	test("an element kept across renders expands again", () => {
		const name = tag("x-kept");
		class El extends CrankHTMLElement {
			render() {
				return "kept";
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const root = {};
		const el = createElement(name, null);
		const expected = `<div><${name}><template shadowrootmode="open">kept</template></${name}></div>`;
		expect(html.render(<div>{el}</div>, root)).toBe(expected);
		expect(html.render(<div>{el}</div>, root)).toBe(expected);
		expect(
			html.render(<div>{createElement(name, {copy: true})}</div>, root),
		).toBe(expected);
		html.render(null, root);
	});

	test("a hyphenated tag inside MathML is not expanded", () => {
		const name = "annotation-xml";
		const html = new HTMLRenderer();
		expect(
			html.render(<math>{createElement(name, null, <span>x</span>)}</math>),
		).toBe(`<math><${name}><span>x</span></${name}></math>`);
	});
});

describe("wc SSR early definition", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	test("an element defined before parsing adopts its declarative template", () => {
		const name = "x-early-ssr";
		class El extends CrankHTMLElement {
			render() {
				return <span>ssr</span>;
			}
		}

		customElements.define(name, El);
		// Defined before the parser reaches it, the element attaches its shadow
		// root first, and the parser leaves the declarative shadow root as an
		// ordinary template child.
		const el = document.createElement(name);
		el.innerHTML = `<template shadowrootmode="open"><span>ssr</span></template>light`;
		const span = (el.firstElementChild as HTMLTemplateElement).content
			.firstChild;
		document.body.appendChild(el);
		expect(el.shadowRoot!.innerHTML).toBe("<span>ssr</span>");
		expect(el.shadowRoot!.firstChild).toBe(span);
		expect(el.innerHTML).toBe("light");
	});

	test("an element in a loading document connects before module scripts run", () => {
		const name = "x-loading-ssr";
		class El extends CrankHTMLElement {
			render() {
				return <input />;
			}
		}

		customElements.define(name, El);
		const el = document.createElement(name);
		el.innerHTML = `<template shadowrootmode="open"><input></template><p>light</p>`;
		const p = el.querySelector("p");
		const input = (el.firstElementChild as HTMLTemplateElement).content
			.firstChild;
		const container = document.createElement("div");
		container.appendChild(el);
		let readyState = "loading";
		Object.defineProperty(document, "readyState", {
			configurable: true,
			get: () => readyState,
		});
		try {
			document.body.appendChild(container);
			expect(el.shadowRoot!.innerHTML).toBe("");
			readyState = "interactive";
			document.dispatchEvent(new Event("readystatechange"));
		} finally {
			delete (document as any).readyState;
		}

		renderer.hydrate(createElement(name, null, <p>light</p>), container);
		expect(el.shadowRoot!.firstChild).toBe(input);
		expect(el.firstChild).toBe(p);
		renderer.render(null, container);
	});

	test("only standard shadow root options become template attributes", () => {
		const name = "x-slots-ssr";
		class El extends CrankHTMLElement {
			static shadow = {
				mode: "open",
				slotAssignment: "manual",
				clonable: true,
			} satisfies ShadowRootInit;
			render() {
				return null;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		expect(html.render(createElement(name, null))).toBe(
			`<${name}><template shadowrootmode="open" shadowrootclonable></template></${name}>`,
		);
	});
});

describe("wc SSR streaming", () => {
	let uid = 0;
	const tag = (name: string) => `${name}-stream-${uid++}`;

	function record() {
		const chunks: Array<string> = [];
		let aborted: unknown;
		const writable = new WritableStream<string>({
			write(chunk) {
				chunks.push(chunk);
			},
			abort(reason) {
				aborted = reason;
			},
		});
		return {
			writable,
			text: () => chunks.join(""),
			aborted: () => aborted,
		};
	}

	function defer(): {promise: Promise<void>; resolve: () => void} {
		let resolve!: () => void;
		const promise = new Promise<void>((resolve1) => (resolve = resolve1));
		return {promise, resolve};
	}

	const wait = () => new Promise((resolve) => setTimeout(resolve, 20));

	test("streams the children of an element after its shadow root", async () => {
		const name = tag("x-layout");
		class El extends CrankHTMLElement {
			static props = {heading: String};
			render({heading}: {heading: string}) {
				return (
					<main>
						{heading}
						<slot />
					</main>
				);
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const slow = defer();
		async function Slow() {
			await slow.promise;
			return <p>slow</p>;
		}

		const stream = record();
		const result = html.render(
			createElement(name, {heading: "Hi"}, <p>fast</p>, <Slow />),
			stream.writable,
		);
		await wait();
		const start = `<${name} heading="Hi"><template shadowrootmode="open"><main>Hi<slot></slot></main></template><p>fast</p>`;
		expect(stream.text()).toBe(start);
		slow.resolve();
		const expected = `${start}<p>slow</p></${name}>`;
		expect(await result).toBe(expected);
		expect(stream.text()).toBe(expected);
	});

	test("an async element holds back only what follows it", async () => {
		const outer = tag("x-outer");
		const inner = tag("x-inner");
		const slow = defer();
		class Inner extends CrankHTMLElement {
			async render() {
				await slow.promise;
				return "inner";
			}
		}

		class Outer extends CrankHTMLElement {
			static shadow = null;
			render() {
				return createElement(inner, null, "light");
			}
		}

		customElements.define(inner, Inner);
		customElements.define(outer, Outer);
		const html = new HTMLRenderer();
		html.define(inner, Inner);
		html.define(outer, Outer);
		const stream = record();
		const tree = (
			<div>
				<h1>before</h1>
				{createElement(outer, null)}
				<p>after</p>
			</div>
		);
		const result = html.render(tree, stream.writable);
		await wait();
		expect(stream.text()).toBe(`<div><h1>before</h1><${outer}>`);
		slow.resolve();
		const expected = `<div><h1>before</h1><${outer}><${inner}><template shadowrootmode="open">inner</template>light</${inner}></${outer}><p>after</p></div>`;
		expect(await result).toBe(expected);
		expect(stream.text()).toBe(expected);
		expect(await html.render(tree)).toBe(expected);
	});

	test("a light DOM element streams its contents and not its children", async () => {
		const name = tag("x-light");
		class El extends CrankHTMLElement {
			static shadow = null;
			render() {
				return <b>own</b>;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const errors: Array<string> = [];
		const error = console.error;
		console.error = (message: string) => errors.push(message);
		try {
			const stream = record();
			const expected = `<div><${name}><b>own</b></${name}><p>after</p></div>`;
			expect(
				await html.render(
					<div>
						{createElement(name, null, <i>child</i>)}
						<p>after</p>
					</div>,
					stream.writable,
				),
			).toBe(expected);
			expect(stream.text()).toBe(expected);
		} finally {
			console.error = error;
		}

		expect(errors.length).toBe(1);
		expect(errors[0]).toContain("children are ignored");
	});

	test("ignores innerHTML", async () => {
		const name = tag("x-inner-html");
		class El extends CrankHTMLElement {
			render() {
				return "ok";
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const error = console.error;
		console.error = () => {};
		try {
			const el = createElement(name, {innerHTML: "<b></b>"}, "light");
			const expected = `<${name}><template shadowrootmode="open">ok</template>light</${name}>`;
			const stream = record();
			expect(await html.render(el, stream.writable)).toBe(expected);
			expect(stream.text()).toBe(expected);
			expect(html.render(el)).toBe(expected);
		} finally {
			console.error = error;
		}
	});

	test("a Suspense fallback keeps its shadow root until it is sent", async () => {
		const name = tag("x-spinner");
		class El extends CrankHTMLElement {
			render() {
				return "shadow";
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const releases = [defer(), defer(), defer()];
		async function Slow({index}: {index: number}) {
			await releases[index].promise;
			return index;
		}

		const spinner = createElement(name, null);
		const stream = record();
		const result = html.render(
			<div>
				<SuspenseList tail="collapsed">
					<Suspense fallback={spinner} timeout={0}>
						<Slow index={0} />
					</Suspense>
					<Suspense fallback={spinner} timeout={0}>
						<Slow index={1} />
					</Suspense>
				</SuspenseList>
				<Slow index={2} />
			</div>,
			stream.writable,
		);
		// The second fallback is sent after the document, which finishes long
		// after the fallback has been unmounted.
		for (const {resolve} of releases) {
			await wait();
			resolve();
		}

		const text = await result;
		expect(stream.text()).toBe(text);
		expect(
			text.split(
				`<${name}><template shadowrootmode="open">shadow</template></${name}>`,
			).length,
		).toBe(3);
	});

	test("a light DOM element in the late children of a Suspense component", async () => {
		const name = tag("x-late");
		class El extends CrankHTMLElement {
			static shadow = null;
			render() {
				return <b>own</b>;
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		const element = createElement(name, null);
		const slow = defer();
		async function Slow() {
			await slow.promise;
			return element;
		}

		const stream = record();
		const result = html.render(
			<div>
				<Suspense fallback={element} timeout={0}>
					<Slow />
				</Suspense>
			</div>,
			stream.writable,
		);
		await wait();
		const own = `<${name}><b>own</b></${name}>`;
		const name1 = /<\?start name="([^"]*)">/.exec(stream.text())![1];
		expect(stream.text()).toBe(
			`<div><?start name="${name1}">${own}<?end></div>`,
		);
		slow.resolve();
		expect(await result).toContain(
			`<template for="${name1}">${own}</template>`,
		);
	});

	test("a Suspense component which fails still finishes the document", async () => {
		const name = tag("x-after");
		class El extends CrankHTMLElement {
			async render() {
				await wait();
				return "shadow";
			}
		}

		customElements.define(name, El);
		const html = new HTMLRenderer();
		html.define(name, El);
		async function Fails(): Promise<never> {
			await wait();
			throw new Error("boom");
		}

		const stream = record();
		let err: any;
		try {
			await html.render(
				<div>
					<Suspense fallback="loading" timeout={0}>
						<Fails />
					</Suspense>
					{createElement(name, null)}
					<p>after</p>
				</div>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		expect(err.message).toBe("boom");
		expect(stream.aborted()).toBe(undefined);
		expect(stream.text()).toContain("shadow</template>");
		expect(stream.text()).toContain("<p>after</p></div>");
	});

	for (const isAsync of [false, true]) {
		test(`${isAsync ? "an async" : "a sync"} element which throws aborts the stream`, async () => {
			const name = tag("x-throws");
			class El extends CrankHTMLElement {
				render(): any {
					if (isAsync) {
						return wait().then(() => {
							throw new Error("boom");
						});
					}

					throw new Error("boom");
				}
			}

			customElements.define(name, El);
			const html = new HTMLRenderer();
			html.define(name, El);
			const stream = record();
			let err: any;
			try {
				await html.render(
					<div>
						{createElement(name, null)}
						<p>after</p>
					</div>,
					stream.writable,
				);
			} catch (err1) {
				err = err1;
			}

			expect(err.message).toBe("boom");
			expect(stream.aborted()).toBe(err);
			expect(stream.text()).not.toContain("after");
		});
	}
});
