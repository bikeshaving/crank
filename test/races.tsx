import {describe, test, beforeEach, afterEach, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";

import {Copy, createElement, Child, Context, Element} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("races", () => {
	beforeEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	test("async fn vs value", async () => {
		async function Component(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <div>Async</div>;
		}

		const p = renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("");
		await new Promise((resolve) => setTimeout(resolve, 100));
		renderer.render("Async component blown away", document.body);
		expect(document.body.innerHTML).toBe("Async component blown away");
		await p;
		expect(document.body.innerHTML).toBe("Async component blown away");
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe("Async component blown away");
	});

	test("fast vs slow", async () => {
		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}

		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		const p1 = renderer.render(
			<div>
				<Fast />
			</div>,
			document.body,
		);
		const p2 = renderer.render(
			<div>
				<Slow />
			</div>,
			document.body,
		);

		await p1;
		expect(document.body.innerHTML).toBe("<div><span>Fast</span></div>");

		await p2;
		expect(document.body.innerHTML).toBe("<div><span>Slow</span></div>");

		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(document.body.innerHTML).toBe("<div><span>Slow</span></div>");
	});

	test("slow vs fast", async () => {
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}

		const p1 = renderer.render(
			<div>
				<Slow />
			</div>,
			document.body,
		);

		const p2 = renderer.render(
			<div>
				<Fast />
			</div>,
			document.body,
		);

		await p1;
		expect(document.body.innerHTML).toBe("<div><span>Fast</span></div>");
		await p2;
		expect(document.body.innerHTML).toBe("<div><span>Fast</span></div>");

		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(document.body.innerHTML).toBe("<div><span>Fast</span></div>");
	});

	test("async component vs intrinsic", async () => {
		async function Component(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <div>Async</div>;
		}

		const p = renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("");
		await new Promise((resolve) => setTimeout(resolve, 100));
		renderer.render(<div>Async component blown away</div>, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>Async component blown away</div>",
		);
		await p;
		expect(document.body.innerHTML).toBe(
			"<div>Async component blown away</div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe(
			"<div>Async component blown away</div>",
		);
	});

	test("intrinsic vs async component", async () => {
		async function Component(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <div>Async</div>;
		}

		renderer.render(<div>This should be blown away</div>, document.body);
		const p = renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>This should be blown away</div>",
		);
		await p;
		expect(document.body.innerHTML).toBe("<div>Async</div>");
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(document.body.innerHTML).toBe("<div>Async</div>");
	});

	test("slow vs fast in async generator updated via renderer.render", async () => {
		const slowFn = Sinon.fake();
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			slowFn();
			return <div>Slow</div>;
		}

		const fastFn = Sinon.fake();
		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			fastFn();
			return <div>Fast</div>;
		}

		async function* Component(this: Context): AsyncGenerator<Child> {
			let i = 0;
			for await (const _ of this) {
				if (i % 2 === 0) {
					yield <Slow />;
				} else {
					yield <Fast />;
				}

				i++;
			}
		}

		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("<div>Slow</div>");
		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		const p = Promise.resolve(renderer.render(<Component />, document.body));
		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		await p;
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		expect(slowFn.callCount).toBe(2);
		expect(fastFn.callCount).toBe(2);
	});

	test("slow vs fast in async generator updated via refresh", async () => {
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <div>Slow</div>;
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <div>Fast</div>;
		}

		let ctx!: Context;
		async function* Component(this: Context): AsyncGenerator<Child> {
			ctx = this;
			let i = 0;
			for await (const _ of this) {
				if (i % 2 === 0) {
					yield <Slow />;
				} else {
					yield <Fast />;
				}

				i++;
			}
		}

		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("<div>Slow</div>");
		await ctx.refresh();
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		const p = ctx.refresh();
		await ctx.refresh();
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
		await p;
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(document.body.innerHTML).toBe("<div>Fast</div>");
	});

	test("fast async function vs slow async function in async generator", async () => {
		async function Fast({i}: {i: number}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast {i}</span>;
		}

		async function Slow({i}: {i: number}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow {i}</span>;
		}

		async function* Component(this: Context): AsyncGenerator<Child, any, any> {
			let i = 0;
			for await (const _ of this) {
				yield (
					<div>
						Hello: <Fast i={i} />
					</div>
				);
				yield (
					<div>
						Hello: <Slow i={i} />
					</div>
				);
				i++;
			}
		}

		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Fast 0</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 0</span></div>",
		);
		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Fast 1</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 1</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 1</span></div>",
		);
	});

	test("fast async function vs slow async generator in async generator", async () => {
		async function Fast({i}: {i: number}): Promise<Child> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast {i}</span>;
		}

		const slowFn = Sinon.fake();
		async function* Slow(
			this: Context,
			{i}: {i: number},
		): AsyncGenerator<Child> {
			slowFn();
			for await ({i} of this) {
				await new Promise((resolve) => setTimeout(resolve, 200));
				yield <span>Slow {i}</span>;
			}
		}

		async function* Component(this: Context): AsyncGenerator<Child> {
			let i = 0;
			for await ({} of this) {
				yield (
					<div>
						Hello: <Fast i={i} />
					</div>
				);
				yield (
					<div>
						Hello: <Slow i={i} />
					</div>
				);
				i++;
			}
		}

		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Fast 0</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 0</span></div>",
		);
		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Fast 1</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 1</span></div>",
		);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(document.body.innerHTML).toBe(
			"<div>Hello: <span>Slow 1</span></div>",
		);
		expect(slowFn.callCount).toBe(1);
	});

	test("fast async generator vs slow async function", async () => {
		async function* Fast(this: Context): AsyncGenerator<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			for await (const _ of this) {
				yield <span>Fast</span>;
			}
		}

		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		const p1 = renderer.render(<Fast />, document.body);
		const p2 = renderer.render(<Slow />, document.body);
		await p1;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await p2;
		expect(document.body.innerHTML).toBe("<span>Slow</span>");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe("<span>Slow</span>");
	});

	test("slow async generator vs fast async function", async () => {
		async function* Slow(this: Context): AsyncGenerator<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			for await (const _ of this) {
				yield <span>Slow</span>;
			}
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}

		const p1 = renderer.render(<Slow />, document.body);
		const p2 = renderer.render(<Fast />, document.body);
		await p1;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await p2;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
	});

	test("sync generator with slow children vs fast async function", async () => {
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}

		function* SlowGen(): Generator<Element> {
			while (true) {
				yield <Slow />;
			}
		}

		const p1 = renderer.render(<SlowGen />, document.body);
		const p2 = renderer.render(<Fast />, document.body);
		await p1;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await p2;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
	});

	test("sync generator with fast children vs fast async function", async () => {
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}

		function* FastGen(): Generator<Element> {
			while (true) {
				yield <Fast />;
			}
		}

		const p1 = renderer.render(<FastGen />, document.body);
		const p2 = renderer.render(<Slow />, document.body);
		await p1;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await p2;
		expect(document.body.innerHTML).toBe("<span>Slow</span>");
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(document.body.innerHTML).toBe("<span>Slow</span>");
	});

	test("slow async component vs intrinsic with fast async children", async () => {
		async function Slow(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 200));
			return <span>Slow</span>;
		}

		async function Fast(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>Fast</span>;
		}
		const p1 = renderer.render(<Fast />, document.body);
		const p2 = renderer.render(
			<div>
				<Slow />
			</div>,
			document.body,
		);
		await p1;
		expect(document.body.innerHTML).toBe("<span>Fast</span>");
		await p2;
		expect(document.body.innerHTML).toBe("<div><span>Slow</span></div>");
	});

	describe("children removed by an async render", () => {
		const unmounted = Sinon.fake();
		function* Old(this: Context) {
			this.cleanup(unmounted);
			for ({} of this) {
				yield <b>old</b>;
			}
		}

		async function Slow({ms}: {ms: number}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, ms));
			return <i>slow</i>;
		}

		async function Slower({ms}: {ms: number}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, ms));
			return <i>slower</i>;
		}

		beforeEach(() => {
			unmounted.resetHistory();
		});

		test("are unmounted by a sync render which replaces it", async () => {
			renderer.render(
				<main>
					<Old />
				</main>,
				document.body,
			);
			const p = renderer.render(
				<main>
					x<Slow ms={50} />
				</main>,
				document.body,
			);
			renderer.render(
				<main>
					<p />
				</main>,
				document.body,
			);
			expect(document.body.innerHTML).toBe("<main><p></p></main>");
			expect(unmounted.callCount).toBe(1);
			await p;
			await new Promise((resolve) => setTimeout(resolve, 60));
			expect(document.body.innerHTML).toBe("<main><p></p></main>");
			expect(unmounted.callCount).toBe(1);
		});

		test("are unmounted when the parent is", async () => {
			renderer.render(
				<main>
					<Old />
				</main>,
				document.body,
			);
			renderer.render(
				<main>
					x<Slow ms={50} />
				</main>,
				document.body,
			);
			renderer.render(null, document.body);
			expect(unmounted.callCount).toBe(1);
		});

		test("stay while an earlier render is shown", async () => {
			renderer.render(
				<main>
					<p />
					<Old />
				</main>,
				document.body,
			);
			const p1 = renderer.render(
				<main>
					<Slow ms={50} />
					<Old />
				</main>,
				document.body,
			);
			const p2 = renderer.render(
				<main>
					<Slower ms={150} />
				</main>,
				document.body,
			);
			await p1;
			expect(document.body.innerHTML).toBe(
				"<main><i>slow</i><b>old</b></main>",
			);
			expect(unmounted.callCount).toBe(0);
			await p2;
			expect(document.body.innerHTML).toBe("<main><i>slower</i></main>");
			expect(unmounted.callCount).toBe(1);
		});
	});

	test("an element which is reused before it was committed", async () => {
		async function Slow({ms}: {ms: number}): Promise<null> {
			await new Promise((resolve) => setTimeout(resolve, ms));
			return null;
		}

		function Wrap({children}: {children: any}) {
			return children;
		}

		renderer.render(
			<main>
				<Wrap key="k">
					<Slow ms={120} />
				</Wrap>
				<p id="first" />
			</main>,
			document.body,
		);
		await new Promise((resolve) => setTimeout(resolve, 80));
		renderer.render(
			<main>
				<Slow ms={100} />
			</main>,
			document.body,
		);
		await renderer.render(
			<main>
				<p>
					<Slow ms={100} />
				</p>
			</main>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<main><p></p></main>");
	});

	describe("elements which are reused while a render is pending", () => {
		async function Slow({ms}: {ms: number}): Promise<null> {
			await new Promise((resolve) => setTimeout(resolve, ms));
			return null;
		}

		test("same element", async () => {
			await renderer.render(
				<main>
					<p>old</p>
					<Slow ms={0} />
				</main>,
				document.body,
			);
			const el = <p>new</p>;
			const render = () =>
				renderer.render(
					<main>
						{el}
						<Slow ms={20} />
					</main>,
					document.body,
				);
			render();
			await render();
			expect(document.body.innerHTML).toBe("<main><p>new</p></main>");
		});

		test("same element while two renders are pending", async () => {
			const resolves: Array<() => void> = [];
			async function Component({text}: {text: string}) {
				await new Promise<void>((resolve) => resolves.push(resolve));
				return text;
			}

			const render = (el: Element) => renderer.render(el, document.body);
			const tick = () => new Promise((resolve) => setTimeout(resolve));
			render(
				<p>
					<Component text="1" />
				</p>,
			);
			const el = (
				<p>
					<Component text="2" />
				</p>
			);
			render(el);
			resolves[0]();
			await tick();
			expect(document.body.innerHTML).toBe("<p>1</p>");
			const p = render(el);
			resolves[1]();
			await p;
			expect(document.body.innerHTML).toBe("<p>2</p>");
		});
		test("same element while the component has an enqueued run", async () => {
			const resolves: Array<() => void> = [];
			async function Component({text}: {text: string}) {
				await new Promise<void>((resolve) => resolves.push(resolve));
				return <p>{text}</p>;
			}

			const render = (el: Element) => renderer.render(el, document.body);
			const tick = () => new Promise((resolve) => setTimeout(resolve));
			const p1 = render(<Component text="1" />);
			resolves[0]();
			await p1;
			render(<Component text="2" />);
			const el = <Component text="3" />;
			render(el);
			const p2 = render(el);
			resolves[1]();
			await tick();
			resolves[2]();
			await p2;
			await tick();
			expect(document.body.innerHTML).toBe("<p>3</p>");
		});
		test("same element in an async component which renders again", async () => {
			const wait = (ms: number) =>
				new Promise((resolve) => setTimeout(resolve, ms));
			async function Component({ms, children}: any) {
				await wait(ms);
				return children;
			}

			const render = (title: string, el: Element) =>
				renderer.render(
					<div title={title}>
						<Component ms={45}>
							<Component ms={85} />
							{el}
						</Component>
					</div>,
					document.body,
				);
			const child = (text: string) => (
				<Component ms={60}>
					<p class={text} />
				</Component>
			);
			render("1", child("1"));
			const el = child("2");
			render("2", el);
			await wait(80);
			render("3", el);
			await wait(45);
			await render("4", el);
			await wait(100);
			expect(document.body.innerHTML).toBe(
				'<div title="4"><p class="2"></p></div>',
			);
		});

		test("Copy element", async () => {
			await renderer.render(
				<main>
					<p>old</p>
					<Slow ms={0} />
				</main>,
				document.body,
			);
			renderer.render(
				<main>
					<p>new</p>
					<Slow ms={20} />
				</main>,
				document.body,
			);
			await renderer.render(
				<main>
					<Copy />
					<Slow ms={20} />
				</main>,
				document.body,
			);
			expect(document.body.innerHTML).toBe("<main><p>new</p></main>");
		});

		test("children of a component which refreshes", async () => {
			let ctx!: Context;
			function* Component(this: Context, {children}: {children: any}) {
				ctx = this;
				for ({children} of this) {
					yield (
						<main>
							{children}
							<Slow ms={20} />
						</main>
					);
				}
			}

			const render = (text: string) =>
				renderer.render(
					<Component>
						<p>{text}</p>
					</Component>,
					document.body,
				);
			await render("old");
			render("new");
			await ctx.refresh();
			expect(document.body.innerHTML).toBe("<main><p>new</p></main>");
		});
	});

	test("more overlapping renders than bits in a mask", async () => {
		const resolves: Array<() => void> = [];
		const renders: Array<unknown> = [];
		const unmount = Sinon.fake();
		await renderer.render(<div>Old</div>, document.body);
		for (let i = 0; i < 100; i++) {
			const Component = async function* (this: Context) {
				this.cleanup(unmount);
				for ({} of this) {
					await new Promise<void>((resolve) => (resolves[i] = resolve));
					yield <span>{i}</span>;
				}
			};
			renders.push(
				renderer.render(
					<div>
						<Component />
					</div>,
					document.body,
				),
			);
		}

		resolves[0]();
		await renders[0];
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		resolves[99]();
		await Promise.all(renders);
		expect(document.body.innerHTML).toBe("<div><span>99</span></div>");
		for (const resolve of resolves) {
			resolve();
		}

		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe("<div><span>99</span></div>");
		expect(unmount.callCount).toBe(99);
	});
});
