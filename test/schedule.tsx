import {describe, test, beforeEach, afterEach, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";
import {hangs} from "./utils.js";
import {
	createElement,
	Children,
	Context,
	Copy,
	Element,
	Fragment,
} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("schedule", () => {
	interface ResolvingComponent {
		(props?: Record<string, any>): any;
		resolves: Array<Function>;
	}

	const AsyncComponent = async function ({
		children,
	}: {
		children: Children;
	}): Promise<Children> {
		await new Promise((resolve) => AsyncComponent.resolves.push(resolve));
		return children;
	} as ResolvingComponent;

	AsyncComponent.resolves = [];

	const AsyncMountingComponent = function* (
		this: Context,
		{children}: {children: Children},
	): Generator<Children> {
		this.schedule(
			() =>
				new Promise((resolve) => AsyncMountingComponent.resolves.push(resolve)),
		);
		for ({children} of this) {
			yield children;
		}
	} as unknown as ResolvingComponent;
	AsyncMountingComponent.resolves = [];

	beforeEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
		AsyncComponent.resolves = [];
		AsyncMountingComponent.resolves = [];
	});

	test("function once", () => {
		let i = 0;
		const fn = Sinon.fake();
		function Component(this: Context): Element {
			if (i === 0) {
				this.schedule(fn);
			}

			return <span>{i++}</span>;
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
	});

	test("function every", () => {
		let i = 0;
		const fn = Sinon.fake();
		function Component(this: Context): Element {
			this.schedule(fn);
			return <span>{i++}</span>;
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(2);
	});

	test("generator once", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			let i = 0;
			for ({} of this) {
				yield <span>{i++}</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.callCount).toBe(1);

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.callCount).toBe(1);
	});

	test("generator every", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				this.schedule(fn);
				yield <span>{i++}</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(2);
	});

	test("async function once", async () => {
		let i = 0;
		const fn = Sinon.fake();
		async function Component(this: Context): Promise<Element> {
			if (i === 0) {
				this.schedule(fn);
			}

			await new Promise((resolve) => setTimeout(resolve, 1));
			return <span>{i++}</span>;
		}

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.callCount).toBe(1);
	});

	test("async function every", async () => {
		let i = 0;
		const fn = Sinon.fake();
		async function Component(this: Context): Promise<Element> {
			this.schedule(fn);
			await new Promise((resolve) => setTimeout(resolve, 1));
			return <span>{i++}</span>;
		}

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.callCount).toBe(2);
	});

	test("async generator once", async () => {
		const fn = Sinon.fake();
		async function* Component(this: Context): AsyncGenerator<Element> {
			this.schedule(fn);
			let i = 0;
			for await (const _ of this) {
				yield <span>{i++}</span>;
			}
		}

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.callCount).toBe(1);

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.callCount).toBe(1);
	});

	test("async generator every", async () => {
		const fn = Sinon.fake();
		async function* Component(this: Context): AsyncGenerator<Element> {
			let i = 0;
			for await (const _ of this) {
				this.schedule(fn);
				yield <span>{i++}</span>;
			}
		}

		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
		await renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(2);
	});

	test("multiple calls, same fn", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			this.schedule(fn);
			for ({} of this) {
				yield <span>Hello</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>Hello</span></div>");
		const span = document.body.firstChild!.firstChild;
		expect(fn.callCount).toBe(1);
		expect(fn.lastCall.args[0]).toBe(span);
	});

	test("multiple calls, different fns", () => {
		const fn1 = Sinon.fake();
		const fn2 = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			this.schedule(fn1);
			this.schedule(fn2);
			for ({} of this) {
				yield <span>Hello</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>Hello</span></div>");
		const span = document.body.firstChild!.firstChild;
		expect(fn1.callCount).toBe(1);
		expect(fn1.lastCall.args[0]).toBe(span);
		expect(fn2.callCount).toBe(1);
		expect(fn2.lastCall.args[0]).toBe(span);
	});

	test("multiple calls across updates", () => {
		const fn1 = Sinon.fake();
		const fn2 = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				this.schedule(fn1);
				this.schedule(fn2);
				this.schedule(fn2);
				yield <span>{i++}</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>0</span></div>");
		const span = document.body.firstChild!.firstChild;

		expect(fn1.callCount).toBe(1);
		expect(fn2.callCount).toBe(1);
		expect(fn1.lastCall.args[0]).toBe(span);
		expect(fn2.lastCall.args[0]).toBe(span);

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		expect(fn1.callCount).toBe(2);
		expect(fn2.callCount).toBe(2);
		expect(fn1.lastCall.args[0]).toBe(span);
		expect(fn2.lastCall.args[0]).toBe(span);

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>2</span></div>");
		expect(fn1.callCount).toBe(3);
		expect(fn2.callCount).toBe(3);
		expect(fn1.lastCall.args[0]).toBe(span);
		expect(fn2.lastCall.args[0]).toBe(span);
	});

	test("refresh", () => {
		const mock = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				mock();
				if (i % 2 === 0) {
					this.schedule(() => this.refresh());
				}
				yield <span>{i++}</span>;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>1</span></div>");
		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>3</span></div>");
		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>5</span></div>");
		expect(mock.callCount).toBe(6);
	});

	test("refresh copy", () => {
		function* Component(this: Context): Generator<Element> {
			this.schedule(() => this.refresh());
			const span = (yield <span />) as HTMLSpanElement;
			for ({} of this) {
				span.className = "manual";
				span.textContent = "Hello world";
				yield <Copy />;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			'<div><span class="manual">Hello world</span></div>',
		);
	});

	test("refresh copy alternating", () => {
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			let span: HTMLSpanElement | undefined;
			for ({} of this) {
				if (span === undefined) {
					this.schedule(() => this.refresh());
					span = (yield <span />) as HTMLSpanElement;
				} else {
					span.className = "manual";
					span.textContent = (i++).toString();
					span = undefined;
					yield <Copy />;
				}
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe(
			'<div><span class="manual">0</span></div>',
		);
	});

	test("component child", () => {
		const fn = Sinon.fake();
		function Child(): Element {
			return <span>Hello</span>;
		}

		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			for ({} of this) {
				yield <Child />;
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("<div><span>Hello</span></div>");

		expect(fn.callCount).toBe(1);
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
	});

	test("fragment child", () => {
		const fn = Sinon.fake();
		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			for ({} of this) {
				yield (
					<Fragment>
						<span>1</span>
						<span>2</span>
						<span>3</span>
					</Fragment>
				);
			}
		}

		renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe(
			"<div><span>1</span><span>2</span><span>3</span></div>",
		);

		expect(fn.callCount).toBe(1);
		expect(fn.lastCall.args[0]).toEqual(
			Array.from(document.body.firstChild!.childNodes),
		);
	});

	test("async children once", async () => {
		const fn = Sinon.fake();
		async function Child({children}: {children: Children}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 5));
			return <span>{children}</span>;
		}

		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			for ({} of this) {
				yield <Child>async</Child>;
			}
		}

		const p = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(fn.callCount).toBe(0);
		await p;
		expect(document.body.innerHTML).toBe("<div><span>async</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
	});

	test("async children every", async () => {
		const fn = Sinon.fake();
		async function Child({children}: {children: Children}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 5));
			return <span>{children}</span>;
		}

		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				this.schedule(fn);
				yield <Child>async {i++}</Child>;
			}
		}

		let p = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(fn.callCount).toBe(0);
		await p;
		expect(document.body.innerHTML).toBe("<div><span>async 0</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(1);
		p = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);
		expect(fn.callCount).toBe(1);
		await p;
		expect(document.body.innerHTML).toBe("<div><span>async 1</span></div>");
		expect(fn.lastCall.args[0]).toBe(document.body.firstChild!.firstChild);
		expect(fn.callCount).toBe(2);
	});

	test("hanging child", async () => {
		const fn = Sinon.fake();
		async function Hanging(): Promise<never> {
			await new Promise(() => {});
			throw new Error("This should never be reached");
		}

		function* Component(this: Context): Generator<Element> {
			this.schedule(fn);
			for ({} of this) {
				yield <Hanging />;
			}
		}

		const p = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		);

		await hangs(p);
		expect(fn.callCount).toBe(0);
		expect(document.body.innerHTML).toBe("");
		renderer.render(<div />, document.body);
		expect(document.body.innerHTML).toBe("<div></div>");
		expect(fn.callCount).toBe(0);
		await p;
		expect(fn.callCount).toBe(0);
	});

	// https://github.com/bikeshaving/crank/issues/199
	test("refresh with component", () => {
		function Component({children}: {children: Children}) {
			return <p>{children}</p>;
		}

		function* Parent(this: Context) {
			this.schedule(() => this.refresh());
			yield <p>Render 1</p>;
			yield <Component>Render 2</Component>;
		}

		renderer.render(<Parent />, document.body);
		expect(document.body.innerHTML).toBe("<p>Render 2</p>");
	});

	test("refresh with async component", async () => {
		async function Component({children}: {children: Children}) {
			await new Promise((resolve) => setTimeout(resolve, 1));
			return <p>{children}</p>;
		}

		function* Parent(this: Context) {
			this.schedule(() => this.refresh());
			yield <p>Render 1</p>;
			yield <Component>Render 2</Component>;
		}

		const result = renderer.render(
			<Parent />,
			document.body,
		) as Promise<HTMLElement>;

		expect((await result).outerHTML).toBe("<p>Render 2</p>");
		expect(document.body.innerHTML).toBe("<p>Render 2</p>");
	});

	test("async mount defers insertion", async () => {
		const result = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Hello world</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div></div>");
		AsyncMountingComponent.resolves[0]();
		expect((await result).outerHTML).toBe(
			"<div><span>Hello world</span></div>",
		);
	});

	test("async mount with host fallback", async () => {
		renderer.render(
			<div>
				<span>Hello world</span>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("<div><span>Hello world</span></div>");
		const result = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Hello from component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div><span>Hello world</span></div>");
		AsyncMountingComponent.resolves[0]();
		expect((await result).outerHTML).toBe(
			"<div><span>Hello from component</span></div>",
		);
	});

	test("async update keeps the old children until callbacks settle", async () => {
		const resolves: Array<Function> = [];
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				this.schedule(() => new Promise((r) => resolves.push(r)));
				yield <span key={i}>Render {i++}</span>;
			}
		}

		const render = () =>
			renderer.render(
				<div>
					<Component />
				</div>,
				document.body,
			) as Promise<HTMLElement>;
		const result1 = render();
		expect(document.body.innerHTML).toBe("<div></div>");
		resolves[0]();
		await result1;
		expect(document.body.innerHTML).toBe("<div><span>Render 0</span></div>");

		const result2 = render();
		expect(document.body.innerHTML).toBe("<div><span>Render 0</span></div>");
		await hangs(result2);
		expect(document.body.innerHTML).toBe("<div><span>Render 0</span></div>");
		resolves[1]();
		expect((await result2).outerHTML).toBe("<div><span>Render 1</span></div>");
		expect(document.body.innerHTML).toBe("<div><span>Render 1</span></div>");
	});

	describe("updates", () => {
		let ctx!: Context;
		let resolves: Array<Function>;
		let seen: Array<string>;
		beforeEach(() => {
			resolves = [];
			seen = [];
		});

		// Waits in every update but not when it is mounted.
		function* Waiting(
			this: Context,
			{children}: {children: Children},
		): Generator<Children> {
			ctx = this;
			let isMounted = false;
			for ({children} of this) {
				if (isMounted) {
					this.schedule((value: any) => {
						seen.push(value ? value.outerHTML : String(value));
						return new Promise((resolve) => resolves.push(resolve));
					});
				}

				isMounted = true;
				yield children;
			}
		}

		const render = (children: Children, title = "") =>
			renderer.render(
				<div title={title}>
					<Waiting>{children}</Waiting>
				</div>,
				document.body,
			) as Promise<HTMLElement>;
		const html = () => (document.body.firstChild as HTMLElement).innerHTML;

		test("elements which stay are not changed", async () => {
			render(<p class="a">one</p>);
			const p = document.body.firstChild!.firstChild;
			const result = render(
				<p class="b">
					two
					<i />
				</p>,
				"new",
			);
			expect(html()).toBe('<p class="a">one</p>');
			expect((document.body.firstChild as any).title).toBe("new");
			expect(seen).toEqual(['<p class="a">one</p>']);
			resolves[0]();
			await result;
			expect(html()).toBe('<p class="b">two<i></i></p>');
			expect(document.body.firstChild!.firstChild === p).toBe(true);
		});

		test("a new element is passed before the old one is removed", async () => {
			render(<p>one</p>);
			const result = render(<b>two</b>);
			expect(seen).toEqual(["<b>two</b>"]);
			expect(html()).toBe("<p>one</p>");
			resolves[0]();
			await result;
			expect(html()).toBe("<b>two</b>");
		});

		test("from and to nothing", async () => {
			render(null);
			const result1 = render(<b>one</b>);
			expect(html()).toBe("");
			// The parent is arranged again without the element.
			render(<b>one</b>, "new");
			expect(html()).toBe("");
			resolves[0]();
			await new Promise((resolve) => setTimeout(resolve));
			resolves[1]();
			await result1;
			expect(html()).toBe("<b>one</b>");
			const result2 = render(null);
			expect(html()).toBe("<b>one</b>");
			resolves[2]();
			await result2;
			expect(html()).toBe("");
		});

		test("newer updates are shown together", async () => {
			render(<p>0</p>);
			render(<p>1</p>);
			render(<b>2</b>);
			const result = render(<i>3</i>);
			expect(html()).toBe("<p>0</p>");
			expect(resolves.length).toBe(1);
			resolves[0]();
			await new Promise((resolve) => setTimeout(resolve));
			// The callbacks of the updates which came later are waited for too.
			expect(html()).toBe("<p>0</p>");
			while (resolves.length > 1) {
				resolves.pop()!();
			}

			await result;
			expect(html()).toBe("<i>3</i>");
		});

		test("refresh in an async callback", async () => {
			let i = 0;
			let resolve!: Function;
			function* Component(this: Context): Generator<Element> {
				ctx = this;
				for ({} of this) {
					if (i === 1) {
						this.schedule(async () => {
							await new Promise((r) => (resolve = r));
							await this.refresh();
						});
					}

					yield <p>{i++}</p>;
				}
			}

			renderer.render(<Component />, document.body);
			const result = ctx.refresh();
			expect(document.body.innerHTML).toBe("<p>0</p>");
			resolve();
			await result;
			expect(document.body.innerHTML).toBe("<p>2</p>");
		});

		test("siblings and parents do not wait", async () => {
			const render = (i: number) =>
				renderer.render(
					<div title={String(i)}>
						<b>{i}</b>
						<Waiting>
							<p>{i}</p>
						</Waiting>
						{i % 2 ? <u key="u" /> : null}
						<i>{i}</i>
					</div>,
					document.body,
				) as Promise<HTMLElement>;
			render(0);
			const result = render(1);
			expect(document.body.innerHTML).toBe(
				'<div title="1"><b>1</b><p>0</p><u></u><i>1</i></div>',
			);
			resolves[0]();
			await result;
			expect(document.body.innerHTML).toBe(
				'<div title="1"><b>1</b><p>1</p><u></u><i>1</i></div>',
			);
		});

		test("unmounting while waiting", async () => {
			render(<p>0</p>);
			const result = render(<b>1</b>);
			renderer.render(<div>gone</div>, document.body);
			expect(document.body.innerHTML).toBe("<div>gone</div>");
			await result;
			resolves[0]();
			await new Promise((resolve) => setTimeout(resolve));
			expect(document.body.innerHTML).toBe("<div>gone</div>");
		});

		test("after callbacks wait", async () => {
			const after: Array<string> = [];
			function Child(this: Context, {name}: {name: string}) {
				this.after(() => after.push(name + html()));
				return <p>{name}</p>;
			}

			render(<Child name="a" />);
			const result = render(<Child key="b" name="b" />);
			ctx.after(() => after.push("ctx" + html()));
			expect(after).toEqual(["a<p>a</p>"]);
			resolves[0]();
			await result;
			expect(after).toEqual(["a<p>a</p>", "b<p>b</p>", "ctx<p>b</p>"]);
		});

		test("nested callbacks run before those of parents", async () => {
			const calls: Array<string> = [];
			function* Child(this: Context, {name}: {name: string}) {
				for ({name} of this) {
					this.schedule((el: any) => void calls.push(name + el.outerHTML));
					yield <p class={name}>{name === "b" && <Child name="inner" />}</p>;
				}
			}

			function Parent(this: Context, {name}: {name: string}) {
				this.schedule((el: any) => void calls.push("parent" + el.outerHTML));
				return (
					<div>
						<Child name={name} />
					</div>
				);
			}

			renderer.render(<Parent name="a" />, document.body);
			expect(calls.map((call) => call.split("<")[0])).toEqual(["a", "parent"]);
			calls.length = 0;
			renderer.render(<Parent name="b" />, document.body);
			expect(calls.map((call) => call.split("<")[0]).slice(-2)).toEqual([
				"b",
				"parent",
			]);
			expect(calls[calls.length - 2]).toBe('b<p class="a"></p>');
		});

		test("a nested component does not update before its parent", async () => {
			const resolves: Record<string, Function> = {};
			function* Nested(this: Context, {name, i, children}: any): any {
				let isMounted = false;
				for ({name, i, children} of this) {
					if (isMounted) {
						this.schedule(() => new Promise((r) => (resolves[name] = r)));
					}

					isMounted = true;
					yield (
						<p class={i}>
							{i}
							{children}
						</p>
					);
				}
			}

			const render1 = (i: number) =>
				renderer.render(
					<Nested name="outer" i={i}>
						<Nested name="inner" i={i} />
					</Nested>,
					document.body,
				) as any;
			render1(0);
			const result = render1(1);
			const old = '<p class="0">0<p class="0">0</p></p>';
			expect(document.body.innerHTML).toBe(old);
			resolves.inner();
			await new Promise((resolve) => setTimeout(resolve));
			expect(document.body.innerHTML).toBe(old);
			resolves.outer();
			await result;
			expect(document.body.innerHTML).toBe(old.replace(/0/g, "1"));
		});

		test("children which refresh while a parent is waiting", async () => {
			const ctxs: Record<string, Context> = {};
			function* Child(this: Context, {name, i}: any): any {
				ctxs[name] = this;
				let count = 0;
				for ({i, name} of this) {
					yield (
						<b class={i}>
							{name}
							{count++}
						</b>
					);
				}
			}

			const same = <Child name="same" i={0} />;
			const render1 = (i: number) =>
				render([same, <Child name="changed" i={i} />]);
			render1(0);
			const result = render1(1);
			ctxs.same.refresh();
			ctxs.changed.refresh();
			expect(html()).toBe('<b class="0">same1</b><b class="0">changed0</b>');
			resolves[0]();
			await result;
			expect(html()).toBe('<b class="0">same1</b><b class="1">changed2</b>');
			ctxs.changed.refresh();
			expect(html()).toBe('<b class="0">same1</b><b class="1">changed3</b>');
		});

		test("a callback which rejects", async () => {
			render(<p>0</p>);
			function* Rejecting(this: Context, {i}: {i: number}) {
				for ({i} of this) {
					if (i === 1) {
						this.schedule(() => Promise.reject(new Error("rejecting")));
					}

					yield <p>{i}</p>;
				}
			}

			const render1 = (i: number) =>
				renderer.render(<Rejecting i={i} />, document.body) as any;
			render1(0);
			let message = "";
			try {
				await render1(1);
			} catch (err: any) {
				message = err.message;
			}

			expect(message).toBe("rejecting");
			expect(document.body.innerHTML).toBe("<p>0</p>");
			render1(2);
			expect(document.body.innerHTML).toBe("<p>2</p>");
		});
	});

	test("async mount with refresh", async () => {
		let resolve!: Function;
		function* Component(this: Context): Generator<Element> {
			let i = 0;
			for ({} of this) {
				this.schedule(async () => {
					await new Promise((r) => (resolve = r));
					this.refresh();
				});
				yield <span>Render {i++}</span>;
			}
		}

		const result = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div></div>");
		expect(result).toBeInstanceOf(Promise);
		resolve();
		expect((await result).outerHTML).toBe("<div><span>Render 1</span></div>");
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe("<div><span>Render 1</span></div>");
	});

	test("async mounting with component fallback", async () => {
		function Fallback(): Element {
			return (
				<Fragment>
					<span>Loading...</span>
					<button>Cancel</button>
				</Fragment>
			);
		}

		// Initial render with fallback
		renderer.render(
			<div>
				<Fallback />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><span>Loading...</span><button>Cancel</button></div>",
		);

		// Replace with async component - should show fallback while scheduling
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Loaded content</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;
		expect(document.body.innerHTML).toBe(
			"<div><span>Loading...</span><button>Cancel</button></div>",
		);

		AsyncMountingComponent.resolves[0]();
		expect((await result2).outerHTML).toBe(
			"<div><span>Loaded content</span></div>",
		);
	});

	test("async mount replacing async mount component fallback", async () => {
		function SchedulingComponent1(
			this: Context,
			...args: any
		): Generator<Children> {
			return AsyncMountingComponent.apply(this, args) as any;
		}

		function SchedulingComponent2(
			this: Context,
			...args: any
		): Generator<Children> {
			return AsyncMountingComponent.apply(this, args);
		}

		const result1 = renderer.render(
			<div>
				<SchedulingComponent1>
					<span>Component 1</span>
				</SchedulingComponent1>
			</div>,
			document.body,
		) as Promise<HTMLElement>;
		expect(document.body.innerHTML).toBe("<div></div>");
		await hangs(result1);
		// Replace with second scheduling component before first resolves
		const result2 = renderer.render(
			<div>
				<SchedulingComponent2>
					<span>Component 2</span>
				</SchedulingComponent2>
			</div>,
			document.body,
		) as Promise<HTMLElement>;
		expect(document.body.innerHTML).toBe("<div></div>");
		await hangs(result2);

		// Resolve second component (should render)
		AsyncMountingComponent.resolves[1]();
		// result1 should resolve once SchedulingComponent2 resolves (because
		// component was unmounted)
		expect((await result1).outerHTML).toBe(
			"<div><span>Component 2</span></div>",
		);
		expect((await result2).outerHTML).toBe(
			"<div><span>Component 2</span></div>",
		);
	});

	test("async mount inside async component", async () => {
		let scheduleResolve!: Function;

		async function AsyncComponent(this: Context): Promise<Element> {
			this.schedule(() => new Promise((r) => (scheduleResolve = r)));
			await new Promise((resolve) => setTimeout(resolve, 1));
			return <span>Async Function Component</span>;
		}

		const renderPromise = renderer.render(
			<div>
				<AsyncComponent />
			</div>,
			document.body,
		);

		// Should be completely empty while async function is pending
		expect(document.body.innerHTML).toBe("");

		// Schedule resolves, component should appear
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe("<div></div>");
		await hangs(renderPromise);
		expect(document.body.innerHTML).toBe("<div></div>");

		scheduleResolve();
		expect(document.body.innerHTML).toBe("<div></div>");
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe(
			"<div><span>Async Function Component</span></div>",
		);

		await renderPromise;
		expect(document.body.innerHTML).toBe(
			"<div><span>Async Function Component</span></div>",
		);
	});

	test("async mount replacing async component fallback that has already resolved", async () => {
		const result1 = renderer.render(
			<div>
				<AsyncComponent>
					<span>Async Component</span>
				</AsyncComponent>
			</div>,
			document.body,
		);

		expect(result1).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("");
		AsyncComponent.resolves[0]();
		await result1;
		expect(document.body.innerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);

		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);
		expect(result2).toBeInstanceOf(Promise);

		await hangs(result2);
		expect(document.body.innerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);

		AsyncMountingComponent.resolves[0]();
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
	});

	test("async mount replacing async component fallback that is pending and resolves", async () => {
		const result1 = renderer.render(
			<div>
				<AsyncComponent>
					<span>Async Component</span>
				</AsyncComponent>
			</div>,
			document.body,
		) as unknown as Promise<HTMLElement>;

		expect(result1).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("");
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as unknown as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div></div>");
		expect(result2).toBeInstanceOf(Promise);
		AsyncComponent.resolves[0]();
		expect((await result1).outerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);
		await hangs(result2);
		expect(document.body.innerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);

		AsyncMountingComponent.resolves[0]();
		await new Promise((resolve) => setTimeout(resolve));

		expect(document.body.innerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);

		expect(await result2).toBe(document.body.firstChild);
	});

	test("async mount replacing async component fallback that is pending and doesn't resolve", async () => {
		// Use AsyncComponent that never resolves by not calling its resolve
		const result1 = renderer.render(
			<div>
				<AsyncComponent>
					<span>Async Component</span>
				</AsyncComponent>
			</div>,
			document.body,
		) as unknown as Promise<HTMLElement>;

		expect(result1).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("");
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as unknown as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div></div>");
		expect(result2).toBeInstanceOf(Promise);
		await hangs(result1);
		await hangs(result2);
		expect(document.body.innerHTML).toBe("<div></div>");

		AsyncMountingComponent.resolves[0]();
		expect((await result2).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);

		expect((await result1).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);

		expect(await result1).toBe(document.body.firstChild);
		expect(await result2).toBe(document.body.firstChild);
	});

	test("async mount replacing async tree", async () => {
		const result1 = renderer.render(
			<div>
				<span>
					<AsyncComponent>Async Component</AsyncComponent>
				</span>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(result1).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("");
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(document.body.innerHTML).toBe("<div></div>");
		expect(result2).toBeInstanceOf(Promise);
		AsyncComponent.resolves[0]();
		expect((await result1).outerHTML).toBe(
			"<div><span>Async Component</span></div>",
		);
		AsyncMountingComponent.resolves[0]();
		expect((await result2).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
	});

	test("async mount with async children replacing async component", async () => {
		renderer.render(
			<div>
				<AsyncComponent>Async Component</AsyncComponent>
			</div>,
			document.body,
		);
		renderer.render(
			<div>
				<AsyncMountingComponent key="mounting">
					<AsyncComponent>
						<span>Scheduling Component</span>
					</AsyncComponent>
				</AsyncMountingComponent>
			</div>,
			document.body,
		);

		AsyncComponent.resolves[0]();
		await new Promise((resolve) => setTimeout(resolve));
		AsyncComponent.resolves[1]();
		await new Promise((resolve) => setTimeout(resolve));
		expect(AsyncMountingComponent.resolves.length).toBe(1);
		AsyncMountingComponent.resolves[0]();
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
	});

	test("async mount replacing multiple async fallbacks", async () => {
		const result1 = renderer.render(
			<div>
				<span>
					<AsyncComponent>Render 1</AsyncComponent>
				</span>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		const result2 = renderer.render(
			<div>
				<AsyncComponent>
					<span>Render 2</span>
				</AsyncComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		const result3 = renderer.render(
			<div>
				<Fragment>
					<span>
						<AsyncComponent>Render 3</AsyncComponent>
					</span>
				</Fragment>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		const result4 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(result1).toBeInstanceOf(Promise);
		expect(result2).toBeInstanceOf(Promise);
		expect(result3).toBeInstanceOf(Promise);
		expect(result4).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("<div></div>");
		expect(AsyncComponent.resolves.length).toBe(3);
		AsyncComponent.resolves[1]();
		expect((await result1).outerHTML).toBe("<div><span>Render 2</span></div>");
		expect((await result2).outerHTML).toBe("<div><span>Render 2</span></div>");
		await hangs(result3);
		expect(document.body.innerHTML).toBe("<div><span>Render 2</span></div>");
		AsyncMountingComponent.resolves[0]();
		expect((await result3).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
		expect((await result4).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
	});

	test("async mount replacing stateful component", async () => {
		let statefulCtx: Context;
		function* StatefulComponent(this: Context): Generator<Element> {
			statefulCtx = this;
			let i = 0;
			for ({} of this) {
				yield <span>Stateful {i++}</span>;
			}
		}

		// Initial render with stateful component
		renderer.render(
			<div>
				<div>
					<StatefulComponent />
				</div>
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			"<div><div><span>Stateful 0</span></div></div>",
		);

		// Replace with async component - should show nothing while scheduling
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Scheduling Component</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;
		expect(document.body.innerHTML).toBe(
			"<div><div><span>Stateful 0</span></div></div>",
		);
		await hangs(result2);
		statefulCtx!.refresh();
		expect(document.body.innerHTML).toBe(
			"<div><div><span>Stateful 1</span></div></div>",
		);
		statefulCtx!.refresh();
		expect(document.body.innerHTML).toBe(
			"<div><div><span>Stateful 2</span></div></div>",
		);

		AsyncMountingComponent.resolves[0]();
		expect((await result2).outerHTML).toBe(
			"<div><span>Scheduling Component</span></div>",
		);
	});

	test("hanging schedule causes commits to queue", async () => {
		// Initial render with hanging schedule - defers mounting
		const result1 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>First</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		expect(result1).toBeInstanceOf(Promise);
		expect(document.body.innerHTML).toBe("<div></div>"); // Should be empty while scheduling
		await hangs(result1); // Confirm it's hanging

		// Second render - completes synchronously (non-initial render ignores schedule)
		const result2 = renderer.render(
			<div>
				<AsyncMountingComponent>
					<span>Second</span>
				</AsyncMountingComponent>
			</div>,
			document.body,
		) as Promise<HTMLElement>;

		// Should complete synchronously, not return a promise
		expect(result2).toBeInstanceOf(Promise);
		await hangs(result2);
		expect(document.body.innerHTML).toBe("<div></div>"); // Should still be empty
		AsyncMountingComponent.resolves[0](); // Resolve the initial hanging schedule

		expect((await result1).outerHTML).toBe("<div><span>First</span></div>"); // Should render first component
		expect((await result2).outerHTML).toBe("<div><span>Second</span></div>"); // Should render second component
	});

	test("schedule refresh with an async component", async () => {
		function* Component(this: Context) {
			for ({} of this) {
				this.schedule(() => this.refresh());
				yield <span>Render 1</span>;
				yield (
					<AsyncComponent>
						<span>Render 2</span>
					</AsyncComponent>
				);
			}
		}
		const result1 = renderer.render(
			<div>
				<Component />
			</div>,
			document.body,
		) as Promise<HTMLElement>;
		await hangs(result1);
		AsyncComponent.resolves[0]();
		expect((await result1).outerHTML).toBe("<div><span>Render 2</span></div>");
	});
});
