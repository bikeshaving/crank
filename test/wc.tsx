/// <reference lib="dom" />
/** @jsx createElement */
import {describe, test, afterEach, expect} from "@b9g/libuild/test";
import {createElement} from "../src/crank.js";
import type {Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {HTMLRenderer} from "../src/html.js";
import {CrankHTMLElement} from "../src/wc.js";
import type {ElementProps, EventHandlers} from "../src/wc.js";

describe("wc", () => {
	// Compile-only: the type argument types the generated on<type> handlers and
	// render's props. Never called (constructing an unregistered element would
	// throw).
	function _eventTyping() {
		// The class itself: each handler is typed by its event class.
		class Tuple extends CrankHTMLElement<typeof Tuple> {
			static shadow = null;
			static events = {
				bounce: CustomEvent<{count: number}>,
				finish: Event,
				change: Event,
			};
			static props = {
				label: String,
				count: Number,
				open: Boolean,
				size: ["medium", "small", "large"] as const,
			};
			render({label, count, open, size}: ElementProps<typeof Tuple>) {
				const _label: string = label;
				const _count: number = count;
				const _open: boolean = open;
				const _size: "medium" | "small" | "large" = size;
				void [_label, _count, _open, _size];
				return null;
			}
		}

		const el = new Tuple();
		el.onbounce = (e) => e.detail.count;
		el.onbounce = null;
		// @ts-expect-error - payload is CustomEvent<{count}>, not a plain number
		el.onbounce = (n: number) => n;
		el.onfinish = (_e: Event) => {};
		// @ts-expect-error - a plain Event has no detail
		el.onfinish = (e) => e.detail;
		// A built-in handler keeps the platform's type.
		el.onchange = (_e: Event) => {};
		el.requestUpdate();
		// @ts-expect-error - undeclared handler
		el.onnope = () => {};
		el.count = 5;
		el.size = "small";
		// @ts-expect-error - not a declared keyword
		el.size = "huge";
		const _instance: CrankHTMLElement = el;
		const _element: HTMLElement = el;
		void [_instance, _element];

		// @ts-expect-error - not a declared prop
		const _props: ElementProps<typeof Tuple> = {label: null, color: null};
		void _props;

		// A subclass which adds events spreads the base's table and merges
		// EventHandlers for its own.
		class Base extends CrankHTMLElement<typeof Base> {
			static shadow = null;
			static events = {bounce: Event};
		}

		interface Sub extends EventHandlers<{events: typeof Sub.events}> {}
		class Sub extends Base {
			static events = {...Base.events, extra: CustomEvent<string>};
		}

		const sub = new Sub();
		sub.onbounce = null;
		sub.onextra = (e) => e.detail.toUpperCase();
		// @ts-expect-error - undeclared handler
		sub.onnope = null;

		const unknown: unknown = sub;
		if (unknown instanceof CrankHTMLElement) {
			unknown.requestUpdate();
		}
	}
	void _eventTyping;

	afterEach(() => {
		document.body.innerHTML = "";
	});

	// A macrotask flush: drains the microtask queue used by requestUpdate.
	const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

	let uid = 0;
	const tag = (name: string) => `${name}-${uid++}`;

	test("String props reflect both ways", async () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {label: String};
			render({label}: ElementProps<typeof El>) {
				return <span>{label || "none"}</span>;
			}
		}

		const name = tag("x-string");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		document.body.appendChild(el);
		expect(el.label).toBe("");
		expect(el.innerHTML).toBe("<span>none</span>");

		el.label = "hi";
		expect(el.getAttribute("label")).toBe("hi");
		await flush();
		expect(el.innerHTML).toBe("<span>hi</span>");

		el.setAttribute("label", "there");
		expect(el.label).toBe("there");
		await flush();
		expect(el.innerHTML).toBe("<span>there</span>");

		(el as any).label = null;
		expect(el.hasAttribute("label")).toBe(false);
		(el as any).label = undefined;
		expect(el.hasAttribute("label")).toBe(false);
		await flush();
		expect(el.innerHTML).toBe("<span>none</span>");
	});

	test("Number props parse and stringify", () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {value: Number};
		}

		const name = tag("x-number");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		expect(el.value).toBe(0);
		el.value = 5;
		expect(el.getAttribute("value")).toBe("5");
		expect(el.value).toBe(5);
		el.setAttribute("value", "2.5");
		expect(el.value).toBe(2.5);
		el.setAttribute("value", "abc");
		expect(el.value).toBe(0);
		el.setAttribute("value", "");
		expect(el.value).toBe(0);
		(el as any).value = "7";
		expect(el.value).toBe(7);
		(el as any).value = null;
		expect(el.hasAttribute("value")).toBe(false);
		expect(() => (el.value = NaN)).toThrow(TypeError);
		expect(() => (el.value = Infinity)).toThrow(TypeError);
	});

	test("Boolean props reflect as presence", async () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {disabled: Boolean};
			render({disabled}: ElementProps<typeof El>) {
				return <span>{disabled ? "off" : "on"}</span>;
			}
		}

		const name = tag("x-boolean");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		document.body.appendChild(el);
		expect(el.disabled).toBe(false);
		expect(el.innerHTML).toBe("<span>on</span>");
		el.disabled = true;
		expect(el.getAttribute("disabled")).toBe("");
		await flush();
		expect(el.innerHTML).toBe("<span>off</span>");
		el.setAttribute("disabled", "false");
		expect(el.disabled).toBe(true);
		el.disabled = false;
		expect(el.hasAttribute("disabled")).toBe(false);
		(el as any).disabled = undefined;
		expect(el.hasAttribute("disabled")).toBe(false);
	});

	test("keyword props default to the first keyword and normalize case", () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {size: ["medium", "small", "large"] as const};
		}

		const name = tag("x-keyword");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		expect(el.size).toBe("medium");
		el.setAttribute("size", "SMALL");
		expect(el.size).toBe("small");
		el.setAttribute("size", "huge");
		expect(el.size).toBe("medium");
		el.size = "large";
		expect(el.getAttribute("size")).toBe("large");
		(el as any).size = "Small";
		expect(el.getAttribute("size")).toBe("small");
		(el as any).size = "huge";
		expect(el.getAttribute("size")).toBe("huge");
		expect(el.size).toBe("medium");
		el.size = null as any;
		expect(el.hasAttribute("size")).toBe(false);
	});

	test("a prop with any other type throws", () => {
		class El extends CrankHTMLElement {
			static props = {items: Array as any};
		}

		customElements.define(tag("x-type"), El);
		expect(() => new El()).toThrow(TypeError);
		expect(() => new El()).toThrow(TypeError);
	});

	test("props with names which cannot work throw", () => {
		const create = (props: any) => {
			class El extends CrankHTMLElement {
				static props = props;
			}

			customElements.define(tag("x-reserved"), El);
			return new El();
		};

		for (const name of [
			"children",
			"key",
			"ref",
			"copy",
			"hydrate",
			"render",
			"requestUpdate",
			"updateComplete",
		]) {
			expect(() => create({[name]: String})).toThrow(
				`El cannot have a prop named ${name}`,
			);
		}

		expect(() => create({fooBar: String, foobar: String})).toThrow(
			"El has two props which use the foobar attribute",
		);
		// Names of built-in properties are fine.
		expect(create({title: String, hidden: Boolean}).title).toBe("");
	});

	test("a class field named like a prop throws", () => {
		const name = tag("x-field");
		class El extends CrankHTMLElement {
			static props = {speed: Number};
			speed = 5;
			render() {
				return this.speed;
			}
		}

		const errors: Array<string> = [];
		const onerror = (ev: ErrorEvent) => {
			ev.preventDefault();
			errors.push(ev.error.message);
		};
		window.addEventListener("error", onerror);
		try {
			// One is upgraded with a value from the page, and one is created.
			const el = document.createElement(name) as any;
			el.speed = 10;
			document.body.appendChild(el);
			customElements.define(name, El);
			document.body.appendChild(new El());
		} finally {
			window.removeEventListener("error", onerror);
		}

		expect(errors.length).toBe(2);
		for (const message of errors) {
			expect(message).toContain("has a class field named speed");
		}

		const html = new HTMLRenderer();
		html.define(name, El);
		expect(() => html.render(createElement(name, null))).toThrow(
			"has a class field named speed",
		);
	});

	test("a property set before upgrade can be set again before it connects", () => {
		const name = tag("x-again");
		const el = document.createElement(name) as any;
		el.value = 5;
		class El extends CrankHTMLElement {
			static props = {value: Number};
		}

		customElements.define(name, El);
		customElements.upgrade(el);
		el.value = 6;
		document.body.appendChild(el);
		expect(el.getAttribute("value")).toBe("6");
		expect(Object.keys(el)).toEqual([]);
	});

	test("a keyword prop without keywords throws", () => {
		for (const [i, type] of [[], [1, 2]].entries()) {
			class El extends CrankHTMLElement {
				static props = {size: type as any};
			}

			customElements.define(tag("x-no-keywords-" + i), El);
			expect(() => new El()).toThrow("array of keywords");
		}
	});

	test("a subclass redeclares a prop of an element which has been created", () => {
		class Base extends CrankHTMLElement {
			static props: Record<string, any> = {size: ["medium", "small"]};
		}

		class Sub extends Base {
			static props = {size: ["medium", "small", "large"]};
		}

		customElements.define(tag("x-base"), Base);
		customElements.define(tag("x-sub"), Sub);
		new Base();
		const el = new Sub() as Sub & {size: string};
		el.size = "large";
		expect(el.size).toBe("large");
	});

	test("observedAttributes is derived from props, lowercased", () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {maxValue: Number, open: Boolean};
			render({maxValue}: ElementProps<typeof El>) {
				return <span>{maxValue}</span>;
			}
		}

		expect(El.observedAttributes).toEqual(["maxvalue", "open"]);
		const name = tag("x-lower");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		el.maxValue = 3;
		expect(el.getAttribute("maxvalue")).toBe("3");
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>3</span>");
	});

	test("a Crank parent sets declared props as properties", async () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {value: Number, open: Boolean};
			render({value, open}: ElementProps<typeof El>) {
				return (
					<span>
						{value}:{String(open)}
					</span>
				);
			}
		}

		const name = tag("x-parent");
		customElements.define(name, El);
		renderer.render(createElement(name, {value: 5, open: true}), document.body);
		const el = document.body.firstElementChild as El;
		expect(el.getAttribute("value")).toBe("5");
		expect(el.innerHTML).toBe("<span>5:true</span>");
		renderer.render(
			createElement(name, {value: 6, open: false}),
			document.body,
		);
		await flush();
		expect(el.hasAttribute("open")).toBe(false);
		expect(el.innerHTML).toBe("<span>6:false</span>");
	});

	test("a declared prop set before upgrade is applied", () => {
		const name = tag("x-early");
		const el = document.createElement(name) as any;
		el.value = 5;
		document.body.appendChild(el);

		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {value: Number};
			render({value}: ElementProps<typeof El>) {
				return <span>{value}</span>;
			}
		}

		customElements.define(name, El);
		expect(el.getAttribute("value")).toBe("5");
		expect(el.innerHTML).toBe("<span>5</span>");
	});

	test("an accessor the author defines wins over the declaration", async () => {
		class El extends CrankHTMLElement<typeof El> {
			static shadow = null;
			static props = {color: String};
			get color(): string {
				return this.getAttribute("color")?.toUpperCase() ?? "";
			}
			set color(v: string) {
				this.setAttribute("color", v.toLowerCase());
			}
			render({color}: ElementProps<typeof El>) {
				return <span>{color || "none"}</span>;
			}
		}

		const name = tag("x-own-accessor");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		document.body.appendChild(el);
		el.color = "Red";
		expect(el.getAttribute("color")).toBe("red");
		expect(el.color).toBe("RED");
		await flush();
		expect(el.innerHTML).toBe("<span>RED</span>");
	});

	test("sync render produces content synchronously on connect (light DOM)", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {label: String};
			render({label}: {label: string}) {
				return <span>{label || "default"}</span>;
			}
		}

		const name = tag("x-sync");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.setAttribute("label", "hi");
		document.body.appendChild(el);

		expect(el.innerHTML).toBe("<span>hi</span>");
	});

	test("attribute change re-renders with new props", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {label: String};
			render({label}: {label: string}) {
				return <span>{label}</span>;
			}
		}

		const name = tag("x-attr");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.setAttribute("label", "one");
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>one</span>");

		el.setAttribute("label", "two");
		await flush();
		expect(el.innerHTML).toBe("<span>two</span>");
	});

	test("requestUpdate re-renders for non-attribute state", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			#value = "a";
			set value(v: string) {
				this.#value = v;
				this.requestUpdate();
			}
			render() {
				return <span>{this.#value}</span>;
			}
		}

		const name = tag("x-req");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>a</span>");

		el.value = "b";
		await flush();
		expect(el.innerHTML).toBe("<span>b</span>");
	});

	test("generator render keeps state across renders", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			bump() {
				this.requestUpdate();
			}
			*render(_props: Record<string, string | null>, ctx: Context) {
				let renders = 0;
				for (_props of ctx) {
					renders++;
					yield <span>{renders}</span>;
				}
			}
		}

		const name = tag("x-gen");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>1</span>");

		el.bump();
		await flush();
		expect(el.innerHTML).toBe("<span>2</span>");
		el.bump();
		await flush();
		expect(el.innerHTML).toBe("<span>3</span>");
	});

	test("shadow DOM renders into the shadow root with native slots", () => {
		class El extends CrankHTMLElement {
			render() {
				return (
					<article>
						<slot />
					</article>
				);
			}
		}

		const name = tag("x-shadow");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.innerHTML = "<p>light</p>";
		document.body.appendChild(el);

		const root = el.shadowRoot!;
		expect(root).toBeTruthy();
		expect(root.innerHTML).toBe("<article><slot></slot></article>");
		// Light child stays in the light DOM and is projected by the slot.
		expect(el.querySelector("p")!.textContent).toBe("light");
		const slot = root.querySelector("slot")!;
		expect(
			slot.assignedNodes({flatten: true}).includes(el.querySelector("p")!),
		).toEqual(true);
	});

	test("static events generates on<type> that fires on dispatch", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static events = {bounce: Event};
			render() {
				return <span />;
			}
		}

		const name = tag("x-evt");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);

		expect(el.onbounce).toBe(null);
		let got: Event | undefined;
		el.onbounce = (e: Event) => (got = e);
		el.dispatchEvent(new CustomEvent("bounce"));
		expect(got).toBeTruthy();
		expect(got!.type).toBe("bounce");

		el.onbounce = null;
		got = undefined;
		el.dispatchEvent(new CustomEvent("bounce"));
		expect(got).toBe(undefined);
	});

	test("on<type> preserves listener order like the platform", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static events = {ping: Event};
			render() {
				return <span />;
			}
		}

		const name = tag("x-order");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);

		const calls: string[] = [];
		el.addEventListener("ping", () => calls.push("A"));
		el.onping = () => calls.push("B");
		el.addEventListener("ping", () => calls.push("C"));
		el.dispatchEvent(new CustomEvent("ping"));
		expect(calls).toEqual(["A", "B", "C"]);

		// Reassign keeps position.
		calls.length = 0;
		el.onping = () => calls.push("B2");
		el.dispatchEvent(new CustomEvent("ping"));
		expect(calls).toEqual(["A", "B2", "C"]);

		// null then reassign moves it to the end.
		calls.length = 0;
		el.onping = null;
		el.onping = () => calls.push("B3");
		el.dispatchEvent(new CustomEvent("ping"));
		expect(calls).toEqual(["A", "C", "B3"]);
	});

	test("form association: base re-renders on form callbacks", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static formAssociated = true;
			#internals = this.attachInternals();
			#value: string | null = "5";
			get value() {
				return this.#value;
			}
			set value(v: string | null) {
				this.#value = v;
				this.requestUpdate();
			}
			formResetCallback() {
				super.formResetCallback();
				this.#value = null;
			}
			render() {
				this.#internals.setFormValue(this.#value);
				return <span>{this.#value ?? "empty"}</span>;
			}
		}

		const name = tag("x-field");
		customElements.define(name, El);
		const form = document.createElement("form");
		const el = document.createElement(name) as any;
		form.appendChild(el);
		document.body.appendChild(form);
		expect(el.innerHTML).toBe("<span>5</span>");

		form.reset();
		await flush();
		expect(el.innerHTML).toBe("<span>empty</span>");
	});

	test("render error dispatches a cancelable error event", () => {
		const boom = new Error("boom");
		class El extends CrankHTMLElement {
			static shadow = null;

			render(): never {
				throw boom;
			}
		}

		const name = tag("x-err");
		customElements.define(name, El);
		const el = document.createElement(name);

		let caught: any;
		el.addEventListener("error", (e) => {
			caught = e;
			e.preventDefault(); // suppress reportError so the test doesn't go uncaught
		});
		document.body.appendChild(el);

		expect(caught).toBeTruthy();
		expect(caught.error).toBe(boom);
		expect(caught.defaultPrevented).toBe(true);
	});

	test("a move does not unmount; a real removal cleans up", async () => {
		const cleaned: string[] = [];
		class El extends CrankHTMLElement {
			static shadow = null;

			*render(_props: Record<string, string | null>, ctx: Context) {
				ctx.cleanup(() => cleaned.push("bye"));
				for (_props of ctx) {
					yield <span>here</span>;
				}
			}
		}

		const name = tag("x-move");
		customElements.define(name, El);
		const a = document.createElement("div");
		const b = document.createElement("div");
		document.body.append(a, b);
		const el = document.createElement(name);
		a.appendChild(el);
		expect(el.innerHTML).toBe("<span>here</span>");

		// Move: remove and immediately re-append elsewhere.
		b.appendChild(el);
		await flush();
		expect(cleaned).toEqual([]);
		expect(el.innerHTML).toBe("<span>here</span>");

		// Real removal.
		el.remove();
		await flush();
		expect(cleaned).toEqual(["bye"]);
	});

	test("async function render shows nothing until it resolves", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			async render() {
				return <span>async</span>;
			}
		}

		const name = tag("x-async");
		customElements.define(name, El);
		const el = document.createElement(name);
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("");

		await flush();
		expect(el.innerHTML).toBe("<span>async</span>");
	});

	test("async generator render", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			async *render() {
				yield <span>ag</span>;
			}
		}

		const name = tag("x-asyncgen");
		customElements.define(name, El);
		const el = document.createElement(name);
		document.body.appendChild(el);

		await flush();
		expect(el.innerHTML).toBe("<span>ag</span>");
	});

	test("requestUpdate coalesces multiple calls into one render", async () => {
		let renders = 0;
		class El extends CrankHTMLElement {
			static shadow = null;

			poke() {
				this.requestUpdate();
			}
			*render(_props: Record<string, string | null>, ctx: Context) {
				for (_props of ctx) {
					renders++;
					yield <span>{renders}</span>;
				}
			}
		}

		const name = tag("x-coalesce");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		expect(renders).toBe(1);

		el.poke();
		el.poke();
		el.poke();
		await flush();
		expect(renders).toBe(2);
	});

	test("attributeChangedCallback bails when the value is unchanged", async () => {
		let renders = 0;
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {x: String};
			*render(_props: {x: string | null}, ctx: Context) {
				for (_props of ctx) {
					renders++;
					yield <span>{this.getAttribute("x")}</span>;
				}
			}
		}

		const name = tag("x-bail");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.setAttribute("x", "1");
		document.body.appendChild(el);
		expect(renders).toBe(1);

		el.setAttribute("x", "1"); // same value
		await flush();
		expect(renders).toBe(1);

		el.setAttribute("x", "2");
		await flush();
		expect(renders).toBe(2);
	});

	test("in-component try/catch yields a fallback and no error event", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {bad: Boolean};
			*render(props: {bad: boolean}, ctx: Context) {
				for (props of ctx) {
					try {
						if (props.bad) {
							throw new Error("nope");
						}

						yield <span>ok</span>;
					} catch {
						yield <span>fallback</span>;
					}
				}
			}
		}

		const name = tag("x-fallback");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.setAttribute("bad", "1");
		let errored = false;
		el.addEventListener("error", () => (errored = true));
		document.body.appendChild(el);

		expect(el.innerHTML).toBe("<span>fallback</span>");
		expect(errored).toBe(false);
	});

	test("async render rejection dispatches an error event", async () => {
		const boom = new Error("async boom");
		class El extends CrankHTMLElement {
			static shadow = null;

			async render(): Promise<never> {
				throw boom;
			}
		}

		const name = tag("x-asyncerr");
		customElements.define(name, El);
		const el = document.createElement(name);
		let caught: any;
		el.addEventListener("error", (e) => {
			caught = e;
			e.preventDefault();
		});
		document.body.appendChild(el);

		await flush();
		expect(caught).toBeTruthy();
		expect(caught.error).toBe(boom);
	});

	test("an unhandled render error is reported via reportError", () => {
		const boom = new Error("unhandled boom");
		let reported: unknown;
		const onWindowError = (e: ErrorEvent) => {
			if (e.error === boom) {
				reported = e.error;
				e.preventDefault(); // suppress the uncaught report so the run stays green
			}
		};

		window.addEventListener("error", onWindowError);
		try {
			class El extends CrankHTMLElement {
				static shadow = null;

				render(): never {
					throw boom;
				}
			}

			const name = tag("x-report");
			customElements.define(name, El);
			// No element-level error listener, so the event isn't canceled.
			document.body.appendChild(document.createElement(name));
		} finally {
			window.removeEventListener("error", onWindowError);
		}

		expect(reported).toBe(boom);
	});

	test("form value is submitted via setFormValue", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static formAssociated = true;
			#internals = this.attachInternals();
			render() {
				this.#internals.setFormValue("5");
				return <span />;
			}
		}

		const name = tag("x-submit");
		customElements.define(name, El);
		const form = document.createElement("form");
		const el = document.createElement(name);
		el.setAttribute("name", "rating");
		form.appendChild(el);
		document.body.appendChild(form);

		expect(new FormData(form).get("rating")).toBe("5");
	});

	test("formDisabledCallback re-renders with :disabled", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static formAssociated = true;
			render() {
				return <span>{this.matches(":disabled") ? "off" : "on"}</span>;
			}
		}

		const name = tag("x-disabled");
		customElements.define(name, El);
		const fieldset = document.createElement("fieldset");
		const el = document.createElement(name);
		fieldset.appendChild(el);
		document.body.appendChild(fieldset);
		expect(el.innerHTML).toBe("<span>on</span>");

		fieldset.disabled = true;
		await flush();
		expect(el.innerHTML).toBe("<span>off</span>");
	});

	test("shadow accepts a ShadowRootInit", () => {
		class El extends CrankHTMLElement {
			static shadow = {mode: "open", delegatesFocus: true} as const;
			render() {
				return <slot />;
			}
		}

		const name = tag("x-init");
		customElements.define(name, El);
		const el = document.createElement(name);
		document.body.appendChild(el);

		expect(el.shadowRoot).toBeTruthy();
		expect(el.shadowRoot!.delegatesFocus).toBe(true);
	});

	test("shadow closed mode renders without exposing the root", () => {
		let root: Node | undefined;
		class El extends CrankHTMLElement {
			static shadow = {mode: "closed"} as const;
			render(_props: unknown, ctx: Context) {
				ctx.after((slot: any) => (root = slot.getRootNode()));
				return <slot />;
			}
		}

		const name = tag("x-closed");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.innerHTML = "<p>light</p>";
		document.body.appendChild(el);

		// A closed root is not exposed on the element, and content rendered into it,
		// so the light DOM keeps only the authored child the slot projects.
		expect(el.shadowRoot).toBe(null);
		expect(el.innerHTML).toBe("<p>light</p>");
		expect((root as ShadowRoot).innerHTML).toBe("<slot></slot>");
	});

	test("a property set before upgrade is re-applied through the accessor", () => {
		const name = tag("x-upgrade");
		// Set the property before the class is defined: it becomes a plain own
		// data property shadowing the (not-yet-existing) accessor.
		const el = document.createElement(name) as any;
		el.value = "early";
		document.body.appendChild(el);

		class El extends CrankHTMLElement {
			static shadow = null;

			#value: string | null = null;
			get value() {
				return this.#value;
			}
			set value(v: string | null) {
				this.#value = v;
				this.requestUpdate();
			}
			render() {
				return <span>{this.#value ?? "none"}</span>;
			}
		}

		customElements.define(name, El); // upgrades the connected element

		expect(el.value).toBe("early");
		expect(el.innerHTML).toBe("<span>early</span>");
	});

	test("light DOM render replaces what is in the element", () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			render() {
				return <span>owned</span>;
			}
		}

		const name = tag("x-owns");
		customElements.define(name, El);
		const el = document.createElement(name);
		el.innerHTML = "<em>authored</em>";
		document.body.appendChild(el);

		expect(el.innerHTML).toBe("<span>owned</span>");
	});

	// --- integration points ---

	test("Crank's DOM renderer upgrades and renders a custom element", async () => {
		class El extends CrankHTMLElement {
			render() {
				return <b>x</b>;
			}
		}

		const name = tag("x-viacrank");
		customElements.define(name, El);
		const container = document.createElement("div");
		document.body.appendChild(container);
		renderer.render(createElement(name), container);

		await flush();
		const el = container.querySelector(name) as any;
		expect(el.shadowRoot).toBeTruthy();
		expect(el.shadowRoot.innerHTML).toBe("<b>x</b>");
	});

	test("nested custom elements each render their own root", async () => {
		class Inner extends CrankHTMLElement {
			render() {
				return <i>in</i>;
			}
		}
		const innerName = tag("x-inner");
		customElements.define(innerName, Inner);

		class Outer extends CrankHTMLElement {
			render() {
				return createElement(innerName);
			}
		}
		const outerName = tag("x-outer");
		customElements.define(outerName, Outer);

		const outer = document.createElement(outerName) as any;
		document.body.appendChild(outer);
		await flush();

		const inner = outer.shadowRoot.querySelector(innerName);
		expect(inner).toBeTruthy();
		expect(inner.shadowRoot.innerHTML).toBe("<i>in</i>");
	});

	test("ctx.refresh() inside render re-renders with the same props", async () => {
		let n = 0;
		class El extends CrankHTMLElement {
			static shadow = null;

			tick?: () => unknown;
			*render(_props: Record<string, string | null>, ctx: Context) {
				this.tick = () => ctx.refresh();
				for (_props of ctx) {
					n++;
					yield <span>{n}</span>;
				}
			}
		}

		const name = tag("x-refresh");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>1</span>");

		el.tick();
		await flush();
		expect(el.innerHTML).toBe("<span>2</span>");
	});

	test("ctx.schedule and ctx.after both fire", async () => {
		const order: string[] = [];
		class El extends CrankHTMLElement {
			static shadow = null;

			render(_props: Record<string, string | null>, ctx: Context) {
				ctx.schedule(() => order.push("schedule"));
				ctx.after(() => order.push("after"));
				return <span />;
			}
		}

		const name = tag("x-sched");
		customElements.define(name, El);
		document.body.appendChild(document.createElement(name));
		await flush();

		expect(order).toEqual(["schedule", "after"]);
	});

	test("provisions flow within an element's own tree", () => {
		function Child(this: Context, _props: {}, ctx: Context) {
			return <span>{ctx.consume("token") as string}</span>;
		}

		class El extends CrankHTMLElement {
			static shadow = null;

			*render(_props: Record<string, string | null>, ctx: Context) {
				ctx.provide("token", "V");
				for (_props of ctx) {
					yield createElement(Child);
				}
			}
		}

		const name = tag("x-provide");
		customElements.define(name, El);
		const el = document.createElement(name);
		document.body.appendChild(el);

		expect(el.innerHTML).toBe("<span>V</span>");
	});

	test("a property setter reflects to an attribute and re-renders", async () => {
		class El extends CrankHTMLElement {
			static shadow = null;

			static props = {color: String};
			get color() {
				return this.getAttribute("color");
			}
			set color(v: string | null) {
				if (v == null) {
					this.removeAttribute("color");
				} else {
					this.setAttribute("color", v);
				}
			}
			render() {
				return <span>{this.getAttribute("color") ?? "none"}</span>;
			}
		}

		const name = tag("x-reflect");
		customElements.define(name, El);
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		expect(el.innerHTML).toBe("<span>none</span>");

		el.color = "red";
		expect(el.getAttribute("color")).toBe("red");
		await flush();
		expect(el.innerHTML).toBe("<span>red</span>");
	});

	test("on<type> handlers written as regular functions see the element as this", () => {
		interface El extends EventHandlers<{events: typeof El.events}> {}
		class El extends CrankHTMLElement {
			static shadow = null;

			static events = {ping: Event};
			render() {
				return null;
			}
		}

		const name = tag("x-this");
		customElements.define(name, El);
		const el = document.createElement(name) as El;
		document.body.appendChild(el);

		let receiver: unknown = null;
		el.onping = function (this: unknown) {
			receiver = this;
		};
		el.dispatchEvent(new CustomEvent("ping"));
		expect(receiver).toBe(el);
	});

	test("an on<type> handler assigned before upgrade survives the upgrade", () => {
		const name = tag("x-early");
		const el = document.createElement(name) as any;
		document.body.appendChild(el);
		const received: Array<Event> = [];
		el.onping = (ev: Event) => received.push(ev);

		class El extends CrankHTMLElement {
			static shadow = null;

			static events = {ping: Event};
			render() {
				return null;
			}
		}

		customElements.define(name, El);
		customElements.upgrade(el);
		el.dispatchEvent(new CustomEvent("ping"));
		expect(received.length).toBe(1);
	});
});
