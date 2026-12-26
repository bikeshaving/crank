import {describe, test, beforeEach, afterEach, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";
import {Copy, createElement, Fragment, Portal} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {renderer as htmlRenderer} from "../src/html.js";

describe("lifecycle events", () => {
	beforeEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	const TYPES = ["crankbeforerender", "crankrender"] as const;

	function log(ctx: Context, name: string, seen: Array<string>): void {
		for (const type of TYPES) {
			ctx.addEventListener(type, () =>
				seen.push(`${name} ${type.slice(5)} ${document.body.innerHTML}`),
			);
		}
	}

	test("fire on every render from one registration", () => {
		const seen: Array<string> = [];
		let ctx!: Context;
		function* Component(this: Context, {n}: {n: number}): Generator<Children> {
			ctx = this;
			log(this, "c", seen);
			for ({n} of this) {
				yield <i>{n}</i>;
			}
		}

		renderer.render(<Component n={1} />, document.body);
		expect(seen).toEqual(["c render <i>1</i>"]);
		seen.length = 0;
		renderer.render(<Component n={2} />, document.body);
		expect(seen).toEqual(["c beforerender <i>1</i>", "c render <i>2</i>"]);
		seen.length = 0;
		ctx.refresh();
		expect(seen).toEqual(["c beforerender <i>2</i>", "c render <i>2</i>"]);
	});

	test("have the results of the component", () => {
		const fn = Sinon.fake();
		const beforeFn = Sinon.fake();
		function* Component(
			this: Context,
			{tag: Tag}: {tag: string},
		): Generator<Children> {
			this.addEventListener("crankbeforerender", (ev) => beforeFn(ev.detail));
			this.addEventListener("crankrender", (ev) => fn(ev.detail));
			for ({tag: Tag} of this) {
				yield <Tag />;
			}
		}

		renderer.render(<Component tag="p" />, document.body);
		const p = document.body.firstChild;
		renderer.render(<Component tag="p" />, document.body);
		renderer.render(<Component tag="b" />, document.body);
		const b = document.body.firstChild;
		expect(fn.args.map(([d]) => [d.result, d.oldResult])).toEqual([
			[p, undefined],
			[p, p],
			[b, p],
		]);
		expect(beforeFn.args.map(([d]) => d.oldResult)).toEqual([p, p]);
	});

	test("can be removed, and used once", () => {
		const fn = Sinon.fake();
		const once = Sinon.fake();
		let ctx!: Context;
		function* Component(this: Context): Generator<Children> {
			ctx = this;
			this.addEventListener("crankrender", fn);
			this.addEventListener("crankrender", once, {once: true});
			for ({} of this) {
				yield <i />;
			}
		}

		renderer.render(<Component />, document.body);
		ctx.refresh();
		expect(fn.callCount).toBe(2);
		expect(once.callCount).toBe(1);
		ctx.removeEventListener("crankrender", fn);
		ctx.refresh();
		expect(fn.callCount).toBe(2);
	});

	test("do not bubble and are not added to nodes", () => {
		const parentFn = Sinon.fake();
		const captureFn = Sinon.fake();
		const childFn = Sinon.fake();
		let child!: Context;
		function* Child(this: Context): Generator<Children> {
			child = this;
			this.addEventListener("crankrender", childFn);
			for ({} of this) {
				yield <i />;
			}
		}

		function* Parent(this: Context): Generator<Children> {
			this.addEventListener("crankrender", parentFn);
			this.addEventListener("crankbeforerender", captureFn, {capture: true});
			for ({} of this) {
				yield <Child />;
			}
		}

		renderer.render(<Parent />, document.body);
		expect(parentFn.callCount).toBe(1);
		expect(childFn.callCount).toBe(1);
		child.refresh();
		expect(parentFn.callCount).toBe(1);
		expect(childFn.callCount).toBe(2);
		expect(captureFn.callCount).toBe(1);
		expect(captureFn.lastCall.args[0].target).toBe(child);
		const ev = new Event("crankrender", {bubbles: true});
		document.body.firstChild!.dispatchEvent(ev);
		expect(parentFn.callCount).toBe(1);
		expect(childFn.callCount).toBe(2);
	});

	test("only fire for components which rendered", () => {
		const seen: Array<string> = [];
		function* Child(this: Context, {name}: any): Generator<Children> {
			this.addEventListener("crankbeforerender", () => seen.push("-" + name));
			this.addEventListener("crankrender", () => seen.push("+" + name));
			for ({} of this) {
				yield <i />;
			}
		}

		const portal = document.createElement("div");
		const tree = (isCopied: boolean) => (
			<Fragment>
				{isCopied ? <Copy /> : <Child name="a" />}
				<Child name="b" />
				<Portal root={portal}>
					<Child name="c" />
				</Portal>
			</Fragment>
		);
		renderer.render(tree(false), document.body);
		expect(seen.slice().sort()).toEqual(["+a", "+b", "+c"]);
		seen.length = 0;
		renderer.render(tree(true), document.body);
		expect(seen.slice().sort()).toEqual(["+b", "+c", "-b", "-c"]);
		seen.length = 0;
		renderer.render(null, document.body);
		expect(seen).toEqual([]);
	});

	test("a parent can listen with a prop", () => {
		const fn = Sinon.fake();
		const beforeFn = Sinon.fake();
		function Component(_props: any): Children {
			return <i />;
		}

		const tree = () => (
			<Component oncrankrender={fn} oncrankbeforerender={beforeFn} />
		);
		renderer.render(tree(), document.body);
		expect(fn.callCount).toBe(1);
		expect(beforeFn.callCount).toBe(0);
		renderer.render(tree(), document.body);
		expect(fn.callCount).toBe(2);
		expect(beforeFn.callCount).toBe(1);
	});

	test("fire once for a component which renders twice in one pass", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Children> {
			this.addEventListener("crankrender", () => fn(document.body.innerHTML));
			for ({} of this) {
				this.schedule(() => this.refresh());
				yield <i>1</i>;
				yield <i>2</i>;
			}
		}

		renderer.render(<Component />, document.body);
		renderer.render(<Component />, document.body);
		expect(fn.args).toEqual([["<i>2</i>"], ["<i>2</i>"]]);
	});

	test("async components", async () => {
		const seen: Array<string> = [];
		async function Fn(this: Context, {n}: {n: number}): Promise<Children> {
			log(this, "fn", seen);
			await new Promise((resolve) => setTimeout(resolve, 5));
			return <i>{n}</i>;
		}

		async function* Gen(this: Context): AsyncGenerator<Children> {
			log(this, "gen", seen);
			for await ({} of this) {
				yield <b>1</b>;
				await new Promise((resolve) => setTimeout(resolve, 5));
				yield <b>2</b>;
			}
		}

		await renderer.render(<Fn n={1} />, document.body);
		await renderer.render(<Fn n={2} />, document.body);
		expect(seen).toEqual([
			"fn render <i>1</i>",
			"fn beforerender <i>1</i>",
			"fn render <i>2</i>",
		]);
		seen.length = 0;
		renderer.render(null, document.body);
		await renderer.render(<Gen />, document.body);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(seen).toEqual([
			"gen render <b>1</b>",
			"gen beforerender <b>1</b>",
			"gen render <b>2</b>",
		]);
	});

	test("an error in a listener is logged", () => {
		function* Component(this: Context): Generator<Children> {
			this.addEventListener("crankrender", () => {
				throw new Error("boom");
			});
			for ({} of this) {
				yield <i />;
			}
		}

		const mock = Sinon.stub(console, "error");
		try {
			renderer.render(<Component />, document.body);
			expect(document.body.innerHTML).toBe("<i></i>");
			expect(mock.callCount).toBe(1);
		} finally {
			mock.restore();
		}
	});

	test("fire when rendering to a string", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Children> {
			this.addEventListener("crankrender", (ev) => fn(ev.detail.result));
			for ({} of this) {
				yield <i>1</i>;
			}
		}

		let afterCount = 0;
		function* After(this: Context): Generator<Children> {
			this.after(() => afterCount++);
			for ({} of this) {
				yield <i>1</i>;
			}
		}

		htmlRenderer.render(
			<div>
				<Component />
				<After />
			</div>,
		);
		expect(fn.callCount).toBe(afterCount);
	});
});
