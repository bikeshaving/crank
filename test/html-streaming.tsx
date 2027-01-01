import {describe, test, expect} from "@b9g/libuild/test";

import {Copy, createElement, Fragment, Portal, Raw} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {Suspense, SuspenseList} from "../src/async.js";
import {isStreaming, renderer} from "../src/html.js";

interface Recording {
	writable: WritableStream<string>;
	chunks: Array<{value: string; time: number}>;
	text(): string;
	timeOf(text: string): number;
	isClosed(): boolean;
	aborted(): unknown;
}

// A WritableStream which records each chunk and when it arrived.
function record(): Recording {
	const chunks: Array<{value: string; time: number}> = [];
	const start = Date.now();
	let closed = false;
	let aborted: unknown;
	const writable = new WritableStream<string>({
		write(value) {
			chunks.push({value, time: Date.now() - start});
		},
		close() {
			closed = true;
		},
		abort(reason) {
			aborted = reason;
		},
	});

	return {
		writable,
		chunks,
		text: () => chunks.map((c) => c.value).join(""),
		// The time at which the text was first in the stream.
		timeOf(text: string): number {
			let written = "";
			for (const chunk of chunks) {
				written += chunk.value;
				if (written.includes(text)) {
					return chunk.time;
				}
			}

			return Infinity;
		},
		isClosed: () => closed,
		aborted: () => aborted,
	};
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function Delay({
	ms,
	children,
}: {
	ms: number;
	children?: Children;
}): Promise<Children> {
	await delay(ms);
	return children;
}

describe("html streaming", () => {
	test("sync tree", async () => {
		const stream = record();
		const result = await renderer.render(
			<div>
				<span>Hello</span>
			</div>,
			stream.writable,
		);

		expect(result).toBe("<div><span>Hello</span></div>");
		expect(stream.text()).toBe("<div><span>Hello</span></div>");
		expect(stream.isClosed()).toBe(true);
	});

	test("stream matches the string for many shapes", async () => {
		function* Gen(this: Context): Generator<Children> {
			for ({} of this) {
				yield <b>gen</b>;
			}
		}

		async function* AsyncGen(this: Context): AsyncGenerator<Children> {
			for ({} of this) {
				await delay(1);
				yield <i>async gen</i>;
			}
		}

		const trees = () => [
			<div class="a" data-x="1">
				text &amp; {"<escaped>"}
			</div>,
			<input type="text" value="x" />,
			<div innerHTML="<b>raw</b>">ignored</div>,
			<div dangerouslySetInnerHTML={{__html: "<b>raw</b>"}}>
				<span>ignored</span>
			</div>,
			<style>{"a > b { color: red; }"}</style>,
			<script>{"if (a < b && c > d) {}</script>"}</script>,
			<script type="application/json">{'{"a": "</script>"}'}</script>,
			<Fragment>{["a", "b", "c"]}</Fragment>,
			<svg viewBox="0 0 1 1">
				<rect stroke-width="2" />
				<style>{"a > b {}"}</style>
			</svg>,
			<Fragment>
				<Raw value="<!DOCTYPE html>" />
				<html>
					<head>
						<title>Title</title>
					</head>
					<body>
						<Delay ms={1}>
							<main>main</main>
						</Delay>
					</body>
				</html>
			</Fragment>,
			<div>
				before
				<Portal root={{}}>
					<span>elsewhere</span>
				</Portal>
				after
			</div>,
			<div>
				<Delay ms={2}>
					<em>slow</em>
				</Delay>
				<Gen />
				<AsyncGen />
				<Delay ms={1}>
					<em>fast</em>
				</Delay>
			</div>,
			<ul>
				{[1, 2, 3].map((i) => (
					<li>
						<Delay ms={3 - i}>{i}</Delay>
					</li>
				))}
			</ul>,
		];

		const strings = await Promise.all(
			trees().map((tree) => renderer.render(tree)),
		);
		const streamed = trees();
		for (let i = 0; i < streamed.length; i++) {
			const stream = record();
			const result = await renderer.render(streamed[i], stream.writable);
			expect(result).toBe(strings[i]);
			expect(stream.text()).toBe(strings[i]);
			expect(stream.isClosed()).toBe(true);
		}
	});

	test("writes what comes before an async component without waiting", async () => {
		const stream = record();
		const p = renderer.render(
			<div id="shell">
				<h1>Title</h1>
				<Delay ms={100}>
					<span>slow</span>
				</Delay>
				<footer>footer</footer>
			</div>,
			stream.writable,
		);

		await delay(20);
		expect(stream.text()).toBe('<div id="shell"><h1>Title</h1>');
		const result = await p;
		expect(result).toBe(
			'<div id="shell"><h1>Title</h1><span>slow</span><footer>footer</footer></div>',
		);
		expect(stream.text()).toBe(result);
	});

	test("writes one chunk for each stretch which does not wait", async () => {
		const stream = record();
		await renderer.render(
			<div>
				<p>first</p>
				<Delay ms={20}>
					<b>slow</b>
				</Delay>
				<p>last</p>
			</div>,
			stream.writable,
		);

		expect(stream.chunks.map((chunk) => chunk.value)).toEqual([
			"<div><p>first</p>",
			"<b>slow</b><p>last</p></div>",
		]);
	});

	test("streams to a Node.js writable stream", async () => {
		const calls: Array<string> = [];
		const writable = {
			write(chunk: string, callback: (err?: Error | null) => void) {
				calls.push(chunk);
				callback();
			},
			end(callback: () => void) {
				calls.push("(end)");
				callback();
			},
			destroy(err: Error) {
				calls.push("(destroy " + err.message + ")");
			},
		};

		const result = renderer.render(
			<div>
				<h1>Title</h1>
				<Delay ms={20}>
					<p>slow</p>
				</Delay>
			</div>,
			writable,
		);
		await delay(5);
		expect(calls).toEqual(["<div><h1>Title</h1>"]);
		expect(await result).toBe("<div><h1>Title</h1><p>slow</p></div>");
		expect(calls).toEqual([
			"<div><h1>Title</h1>",
			"<p>slow</p></div>",
			"(end)",
		]);

		calls.length = 0;
		async function Boom(): Promise<never> {
			await delay(10);
			throw new Error("boom");
		}

		await Promise.resolve(
			renderer.render(
				<div>
					<Boom />
				</div>,
				writable,
			),
		).catch(() => {});
		expect(calls).toEqual(["<div>", "(destroy boom)"]);
	});

	test("streams through a Response", async () => {
		const {readable, writable} = new TextEncoderStream();
		const start = Date.now();
		const result = renderer.render(
			<html>
				<head>
					<title>Title</title>
				</head>
				<body>
					<Delay ms={60}>
						<p>slow</p>
					</Delay>
				</body>
			</html>,
			writable,
		);

		const response = new Response(readable, {
			headers: {"Content-Type": "text/html"},
		});
		const reader = response
			.body!.pipeThrough(new TextDecoderStream())
			.getReader();
		const first = await reader.read();
		expect(first.value).toBe("<html><head><title>Title</title></head><body>");
		expect(Date.now() - start).toBeLessThan(40);
		let text = first.value!;
		for (;;) {
			const {value, done} = await reader.read();
			if (done) {
				break;
			}

			text += value;
		}

		expect(text).toBe(await result);
		expect(text).toBe(
			"<html><head><title>Title</title></head><body><p>slow</p></body></html>",
		);
	});

	test("writes siblings in document order whatever order they settle in", async () => {
		const stream = record();
		const result = await renderer.render(
			<div>
				<Delay ms={80}>
					<span>A</span>
				</Delay>
				<Delay ms={10}>
					<span>B</span>
				</Delay>
			</div>,
			stream.writable,
		);

		expect(result).toBe("<div><span>A</span><span>B</span></div>");
		expect(stream.text()).toBe(result);
		// B settles first but is not written until A is.
		expect(stream.timeOf("<span>B</span>")).toBeGreaterThanOrEqual(70);
	});

	test("siblings start at once and children start when their parents settle", async () => {
		// The tree from the issue: delays start as soon as they are encountered,
		// so the render takes as long as its longest path, not the sum.
		const stream = record();
		const start = Date.now();
		const result = await renderer.render(
			<Fragment>
				<Delay ms={100}>
					a<Delay ms={100}>b</Delay>
				</Delay>
				<Delay ms={50}>
					c<Delay ms={50}>d</Delay>
					<Delay ms={200}>e</Delay>
				</Delay>
				f
			</Fragment>,
			stream.writable,
		);

		const elapsed = Date.now() - start;
		expect(result).toBe("abcdef");
		expect(stream.text()).toBe("abcdef");
		// The longest path is 50 + 200.
		expect(elapsed).toBeGreaterThanOrEqual(240);
		expect(elapsed).toBeLessThan(340);
		// a is written when its component settles, before its child does.
		expect(stream.timeOf("a")).toBeLessThan(180);
		expect(stream.timeOf("ab")).toBeGreaterThanOrEqual(190);
		// c and d have been ready since 50ms and 100ms, and are written with b.
		expect(stream.timeOf("abcd")).toBeLessThan(240);
		expect(stream.timeOf("abcde")).toBeGreaterThanOrEqual(240);
	});

	test("an async component is written before its async children settle", async () => {
		async function Layout({children}: {children: Children}) {
			await delay(20);
			return (
				<html>
					<head>
						<title>Title</title>
					</head>
					<body>{children}</body>
				</html>
			);
		}

		async function Page() {
			await delay(150);
			return <main>page</main>;
		}

		const stream = record();
		const p = renderer.render(
			<Layout>
				<Page />
			</Layout>,
			stream.writable,
		);

		await delay(70);
		expect(stream.text()).toBe("<html><head><title>Title</title></head><body>");
		const result = await p;
		expect(result).toBe(
			"<html><head><title>Title</title></head><body><main>page</main></body></html>",
		);
		expect(stream.text()).toBe(result);
	});

	test("components which do not wait do not hold their children back", async () => {
		function Sync({children}: {children: Children}) {
			return <section>{children}</section>;
		}

		function* Gen(this: Context, {children}: {children: Children}) {
			for ({children} of this) {
				yield <article>{children}</article>;
			}
		}

		const stream = record();
		const p = renderer.render(
			<Sync>
				<Gen>
					<p>first</p>
					<Delay ms={100}>
						<p>second</p>
					</Delay>
				</Gen>
			</Sync>,
			stream.writable,
		);

		await delay(20);
		expect(stream.text()).toBe("<section><article><p>first</p>");
		const result = await p;
		expect(result).toBe(
			"<section><article><p>first</p><p>second</p></article></section>",
		);
		expect(stream.text()).toBe(result);
	});

	test("the contents of style elements are written with the tags", async () => {
		const stream = record();
		const p = renderer.render(
			<head>
				<style>
					<Delay ms={50}>{"a > b {}"}</Delay>
				</style>
				<title>Title</title>
			</head>,
			stream.writable,
		);

		await delay(10);
		expect(stream.text()).toBe("<head>");
		const result = await p;
		expect(result).toBe(
			"<head><style>a > b {}</style><title>Title</title></head>",
		);
		expect(stream.text()).toBe(result);
	});

	test("a component which refreshes while the render waits is written again", async () => {
		function* Counter(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(() => i++), 10);
			for ({} of this) {
				yield (
					<div>
						<span>{i}</span>
						<Delay ms={60}>
							<b>slow {i}</b>
						</Delay>
					</div>
				);
			}
		}

		const tree = () => (
			<main>
				<h1>Title</h1>
				<Counter />
			</main>
		);

		const expected = await renderer.render(tree());
		const stream = record();
		const result = await renderer.render(tree(), stream.writable);
		expect(result).toBe(expected + "<div><span>1</span><b>slow 1</b></div>");
		expect(stream.text()).toBe(result);
		expect(stream.isClosed()).toBe(true);
	});

	test("a component in another refreshes while a render to a string waits", async () => {
		function* Counter(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(() => i++), 10);
			for ({} of this) {
				yield (
					<div>
						<span>{i}</span>
						<Delay ms={60}>
							<b>slow {i}</b>
						</Delay>
					</div>
				);
			}
		}

		function Wrapper({children}: {children: Children}): Children {
			return children;
		}

		// The new children are not ready, so none of them are rendered.
		expect(
			await renderer.render(
				<Wrapper>
					<main>
						<Counter />
					</main>
				</Wrapper>,
			),
		).toBe("<main><div><span>0</span><b>slow 0</b></div></main>");
	});

	test("a component which refreshes before the render reaches it", async () => {
		function* Counter(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(() => i++), 10);
			for ({} of this) {
				yield <span>{i}</span>;
			}
		}

		const tree = () => (
			<main>
				<Delay ms={60}>
					<b>slow</b>
				</Delay>
				<Counter />
			</main>
		);

		const expected = await renderer.render(tree());
		const stream = record();
		const result = await renderer.render(tree(), stream.writable);
		expect(result).toBe(expected);
		expect(stream.text()).toBe(expected);
		expect(stream.isClosed()).toBe(true);
	});

	test("schedule refreshes which change what was written are appended", async () => {
		function* Twice(
			this: Context,
			{first, second}: {first: Children; second: Children},
		): Generator<Children> {
			for ({first, second} of this) {
				this.schedule(() => this.refresh());
				yield first;
				yield second;
			}
		}

		for (const [first, second, expected] of [
			[<u>one</u>, <b>two</b>, "<u>one</u><b>two</b>"],
			[<u>one</u>, <u>two</u>, "<u>one</u><u>two</u>"],
			["one", "two", "onetwo"],
			[<u>one</u>, <u>one</u>, "<u>one</u><u>one</u>"],
			[<u>one</u>, <Copy />, "<u>one</u>"],
		] as Array<[Children, Children, string]>) {
			const stream = record();
			await renderer.render(
				<main>
					<Twice first={first} second={second} />
				</main>,
				stream.writable,
			);
			expect(stream.text()).toBe(`<main>${expected}</main>`);
			expect(stream.isClosed()).toBe(true);
		}

		// Nothing waits for the second render.
		const stream = record();
		await renderer.render(
			<main>
				<Twice first={<u>one</u>} second={<Delay ms={5}>two</Delay>} />
			</main>,
			stream.writable,
		);
		expect(stream.text()).toBe("<main><u>one</u></main>two");
	});

	test("updates to components which have been written are appended", async () => {
		function* Timer(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(), 10);
			for ({} of this) {
				yield i++ ? <b>new</b> : <p>old</p>;
			}
		}

		async function* Loader(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield <p>old</p>;
				await delay(10);
				yield <b>new</b>;
			}
		}

		for (const tag of [Timer, Loader]) {
			const stream = record();
			const result = await renderer.render(
				<main>
					{createElement(tag)}
					<Delay ms={40}>slow</Delay>
				</main>,
				stream.writable,
			);
			expect(result).toBe("<main><p>old</p><b>new</b>slow</main>");
			expect(stream.text()).toBe(result);
			expect(stream.isClosed()).toBe(true);
		}
	});

	test("updates are written when nothing else is open", async () => {
		async function* Loader(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield <p>old</p>;
				await delay(10);
				yield (
					<p>
						new
						<br />
					</p>
				);
			}
		}

		// Elements are parsed differently in some of these.
		for (const [tag, props] of [
			["footer", {}],
			["title", {}],
			["svg", {}],
			["template", {}],
			["table", {}],
		] as Array<[string, Record<string, unknown>]>) {
			const stream = record();
			const result = await renderer.render(
				<body>
					<Loader />
					{createElement(tag, props, <Delay ms={40}>slow</Delay>)}
				</body>,
				stream.writable,
			);
			expect(result).toBe(
				`<body><p>old</p><${tag}>slow</${tag}><p>new<br></p></body>`,
			);
			expect(stream.text()).toBe(result);
		}

		// These are written as a whole, so nothing is open.
		for (const tag of ["style", "textarea"]) {
			const stream = record();
			await renderer.render(
				<body>
					<Loader />
					{createElement(tag, {}, <Delay ms={40}>slow</Delay>)}
				</body>,
				stream.writable,
			);
			expect(stream.text()).toBe(
				`<body><p>old</p><p>new<br></p><${tag}>slow</${tag}></body>`,
			);
		}
	});

	test("an element which is updated before it is written is written once", async () => {
		async function* Loader(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield <p>0</p>;
				await delay(10);
				yield <p>1</p>;
				await delay(10);
				yield (
					<p>
						<b>2</b>
					</p>
				);
				await delay(10);
				yield <i>3</i>;
				await delay(10);
				yield "4";
				await delay(10);
				yield (
					<p>
						<b>5</b>
					</p>
				);
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<Loader />
				<footer>
					<Delay ms={120}>slow</Delay>
				</footer>
			</body>,
			stream.writable,
		);
		expect(stream.text()).toBe(
			"<body><p>0</p><footer>slow</footer><p><b>2</b></p><i>3</i>4<p><b>5</b></p></body>",
		);
	});

	test("updates in an element which has not been written are not repeated", async () => {
		function* Timer(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(), 10);
			for ({} of this) {
				yield i++ ? "new " : "old ";
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<style>
					<Timer />
					<Delay ms={40}>slow</Delay>
				</style>
			</body>,
			stream.writable,
		);
		expect(stream.text()).toBe("<body><style>new slow</style></body>");
	});

	test("an element which is updated with copied children", async () => {
		function* Timer(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(), 10);
			setTimeout(() => this.refresh(), 20);
			for ({} of this) {
				yield i++ === 1 ? (
					<p class="b" copy="children">
						1
					</p>
				) : (
					<p class="a">{i}</p>
				);
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<Timer />
				<Delay ms={40}>slow</Delay>
			</body>,
			stream.writable,
		);
		expect(stream.text()).toBe(
			'<body><p class="a">1</p><p class="a">3</p>slow</body>',
		);
	});

	test("the render rejects when the stream fails while components are running", async () => {
		async function* Loader(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield <p>loading</p>;
				await new Promise(() => {});
			}
		}

		let error: any;
		try {
			await renderer.render(
				<Loader />,
				new WritableStream({
					write() {
						throw new Error("disconnected");
					},
				}),
			);
		} catch (err) {
			error = err;
		}

		expect(error.message).toBe("disconnected");
	});

	test("the stream is open until async generator components are done", async () => {
		async function* Loader(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield <p>loading</p>;
				await delay(20);
				yield <Delay ms={10}>one</Delay>;
				await delay(40);
				yield <b>two</b>;
			}
		}

		const stream = record();
		const result = await renderer.render(
			<main>
				<Loader />
			</main>,
			stream.writable,
		);
		expect(result).toBe("<main><p>loading</p></main>one<b>two</b>");
		expect(stream.text()).toBe(result);
		expect(stream.isClosed()).toBe(true);
	});

	test("async generator components can replace what they have written", async () => {
		async function* Later(
			this: Context,
			{name, children}: {name: string; children: Children},
		): AsyncGenerator<Children> {
			for await ({name, children} of this) {
				yield [
					<Raw value={`<?start name="${name}">`} />,
					"Loading",
					<Raw value="<?end>" />,
				];
				yield <template for={name}>{children}</template>;
			}
		}

		const stream = record();
		await renderer.render(
			<main>
				<Later name="posts">
					<Delay ms={10}>Posts</Delay>
				</Later>
				<footer />
			</main>,
			stream.writable,
		);
		expect(stripScripts(stream.text())).toBe(
			'<main><?start name="posts">Loading<?end><footer></footer></main><template for="posts">Posts</template>[script]',
		);
	});

	test("a component which changes when part of it has been written", async () => {
		let i = 0;
		function Partial(this: Context): Children {
			if (!i) {
				setTimeout(() => this.refresh(() => i++), 10);
			}

			return (
				<section>
					<h1>{i}</h1>
					<Delay ms={30}>slow</Delay>
				</section>
			);
		}

		const stream = record();
		await renderer.render(<Partial />, stream.writable);
		expect(stream.text()).toBe("<section><h1>0</h1><h1>1</h1>slow</section>");
		expect(stream.isClosed()).toBe(true);
	});

	test("a component which throws rejects the render and aborts the stream", async () => {
		async function Boom(): Promise<never> {
			await delay(10);
			throw new Error("boom");
		}

		const stream = record();
		let err: unknown;
		try {
			await renderer.render(
				<div>
					<h1>Title</h1>
					<Boom />
				</div>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		expect(err).toBeInstanceOf(Error);
		expect((err as Error).message).toBe("boom");
		expect(stream.text()).toBe("<div><h1>Title</h1>");
		expect(stream.isClosed()).toBe(false);
		expect((stream.aborted() as Error).message).toBe("boom");
	});

	test("a render which fails cleans up what it mounted", async () => {
		const cleanups: Array<string> = [];
		function* Mounted(
			this: Context,
			{name}: {name: string},
		): Generator<Children> {
			this.cleanup(() => cleanups.push(name));
			for ({} of this) {
				yield <h1>Title</h1>;
			}
		}

		async function Boom(): Promise<never> {
			await delay(10);
			throw new Error("boom");
		}

		const stream = record();
		await Promise.resolve(
			renderer.render(
				<div>
					<Mounted name="stream" />
					<Boom />
				</div>,
				stream.writable,
			),
		).catch(() => {});
		expect(cleanups).toEqual(["stream"]);

		await Promise.resolve(
			renderer.render(
				<div>
					<Mounted name="string" />
					<Boom />
				</div>,
			),
		).catch(() => {});
		expect(cleanups).toEqual(["stream", "string"]);
	});

	test("a component which recovers from a child error", async () => {
		async function Boom(): Promise<never> {
			await delay(10);
			throw new Error("boom");
		}

		function* Boundary(this: Context): Generator<Children> {
			for ({} of this) {
				try {
					yield <Boom />;
				} catch (err) {
					yield <p>recovered</p>;
				}
			}
		}

		const tree = () => (
			<div>
				<h1>Title</h1>
				<Boundary />
			</div>
		);

		const expected = await renderer.render(tree());
		expect(expected).toBe("<div><h1>Title</h1><p>recovered</p></div>");
		const stream = record();
		const result = await renderer.render(tree(), stream.writable);
		expect(result).toBe(expected);
		expect(stream.text()).toBe(expected);
	});

	test("concurrent renders into separate streams", async () => {
		const stream1 = record();
		const stream2 = record();
		const [result1, result2] = await Promise.all([
			renderer.render(
				<div>
					1<Delay ms={30}>one</Delay>
				</div>,
				stream1.writable,
			),
			renderer.render(
				<div>
					2<Delay ms={10}>two</Delay>
				</div>,
				stream2.writable,
			),
		]);

		expect(result1).toBe("<div>1one</div>");
		expect(stream1.text()).toBe(result1);
		expect(result2).toBe("<div>2two</div>");
		expect(stream2.text()).toBe(result2);
	});
});

// The test bundle is inlined in a script element, so the source cannot
// contain an opening or closing script tag.
const OPEN_SCRIPT = ["<", "script>"].join("");
const CLOSE_SCRIPT = ["<", "/script>"].join("");

// The script which replaces a fallback in browsers without <template for>
// is written with the first template, and called after each. This replaces
// each script with a marker, and the random names with numbers.
function stripScripts(html: string): string {
	const names: Array<string> = [];
	return html
		.replace(/crank-[a-z0-9]+/g, (name) => {
			if (!names.includes(name)) {
				names.push(name);
			}

			return "crank-" + names.indexOf(name);
		})
		.split(OPEN_SCRIPT)
		.map((part, i) =>
			i === 0 ? part : "[script]" + part.slice(part.indexOf(CLOSE_SCRIPT) + 9),
		)
		.join("");
}

describe("html streaming suspense", () => {
	test("writes the fallback in place and the children after the document", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<h1>Title</h1>
				<Suspense fallback={<p>Loading</p>} timeout={10}>
					<Delay ms={60}>
						<ul>
							<li>Item</li>
						</ul>
					</Delay>
				</Suspense>
				<footer>Footer</footer>
			</body>,
			stream.writable,
		);

		expect(stripScripts(result)).toBe(
			'<body><h1>Title</h1><?start name="crank-0"><p>Loading</p><?end><footer>Footer</footer></body>' +
				'<template for="crank-0"><ul><li>Item</li></ul></template>[script]',
		);
		expect(stream.text()).toBe(result);
		expect(result).toMatch(/\$crank\("crank-\w+"\)<\/script>/);
		// The footer does not wait for the children.
		expect(stream.timeOf("<footer>")).toBeLessThan(45);
		expect(stream.timeOf("<template")).toBeGreaterThanOrEqual(55);
		expect(stream.isClosed()).toBe(true);
	});

	test("writes the children in place when they are ready before the fallback", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<Suspense fallback={<p>Loading</p>} timeout={60}>
					<Delay ms={10}>
						<p>Ready</p>
					</Delay>
				</Suspense>
				<footer>Footer</footer>
			</body>,
			stream.writable,
		);

		expect(result).toBe("<body><p>Ready</p><footer>Footer</footer></body>");
		expect(stream.text()).toBe(result);
	});

	test("writes sync children in place", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<Suspense fallback={<p>Loading</p>}>
					<p>Ready</p>
				</Suspense>
			</body>,
			stream.writable,
		);

		expect(result).toBe("<body><p>Ready</p></body>");
		expect(stream.text()).toBe(result);
	});

	test("writes templates in the order their children are ready", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<Suspense fallback="A?" timeout={5}>
					<Delay ms={80}>
						<b>A</b>
					</Delay>
				</Suspense>
				<Suspense fallback="B?" timeout={5}>
					<Delay ms={40}>
						<b>B</b>
					</Delay>
				</Suspense>
			</body>,
			stream.writable,
		);

		expect(stripScripts(result)).toBe(
			'<body><?start name="crank-0">A?<?end><?start name="crank-1">B?<?end></body>' +
				'<template for="crank-1"><b>B</b></template>[script]' +
				'<template for="crank-0"><b>A</b></template>[script]',
		);
		// The function which the scripts call is only defined once.
		expect(result.split("function $crank").length).toBe(2);
	});

	test("children which are ready before the rest of the document", async () => {
		const stream = record();
		const result = await renderer.render(
			<div>
				<Suspense fallback="loading" timeout={0}>
					<Delay ms={30}>
						<p>content</p>
					</Delay>
				</Suspense>
				<Delay ms={80}>
					<footer />
				</Delay>
			</div>,
			stream.writable,
		);
		// They are written as soon as they are ready, because nothing is open in
		// the element which they are in.
		expect(stripScripts(result)).toBe(
			`<div>${placeholder("0", "loading")}${template("0", "<p>content</p>")}<footer></footer></div>`,
		);
		expect(stream.text()).toBe(result);
		expect(stream.isClosed()).toBe(true);
	});

	test("nested boundaries", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<Suspense fallback="outer?" timeout={5}>
					<Delay ms={40}>
						<b>outer</b>
						<Suspense fallback="inner?" timeout={5}>
							<Delay ms={40}>
								<i>inner</i>
							</Delay>
						</Suspense>
					</Delay>
				</Suspense>
			</body>,
			stream.writable,
		);

		expect(stripScripts(result)).toBe(
			'<body><?start name="crank-0">outer?<?end></body>' +
				'<template for="crank-0"><b>outer</b><?start name="crank-1">inner?<?end></template>[script]' +
				'<template for="crank-1"><i>inner</i></template>[script]',
		);
	});

	test("an async generator component which fails after it is first rendered", async () => {
		async function* Fails(this: Context): AsyncGenerator<Children> {
			for await ({} of this) {
				yield "first";
				await delay(10);
				throw new Error("boom");
			}
		}

		const stream = record();
		let err: any;
		try {
			await renderer.render(
				<body>
					<Fails />
					<Delay ms={50}>slow</Delay>
				</body>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		expect(err.message).toBe("boom");
		expect(stream.text()).toBe("<body>firstslow</body>");
		expect(stream.isClosed()).toBe(true);
	});

	test("children which fail after the fallback has been written", async () => {
		async function Boom(): Promise<never> {
			await delay(40);
			throw new Error("boom");
		}

		const stream = record();
		let err: unknown;
		try {
			await renderer.render(
				<body>
					<Suspense fallback="Loading" timeout={5}>
						<Boom />
					</Suspense>
					<footer>Footer</footer>
				</body>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		// The document is complete, with the fallback left in place.
		expect((err as Error).message).toBe("boom");
		expect(stripScripts(stream.text())).toBe(
			'<body><?start name="crank-0">Loading<?end><footer>Footer</footer></body>' +
				template("0", "Loading"),
		);
		expect(stream.isClosed()).toBe(true);
	});

	test("children which fail before the fallback has been written", async () => {
		async function Boom(): Promise<never> {
			await delay(10);
			throw new Error("boom");
		}

		const stream = record();
		let err: unknown;
		try {
			await renderer.render(
				<body>
					<Suspense fallback="Loading" timeout={60}>
						<Boom />
					</Suspense>
				</body>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		expect((err as Error).message).toBe("boom");
		expect(stream.text()).toBe("<body>Loading</body>");
		expect(stream.isClosed()).toBe(true);
	});

	test("rendering to a string has the fallback of slow children", async () => {
		const result = await renderer.render(
			<body>
				<Suspense fallback="Loading" timeout={5}>
					<Delay ms={40}>
						<p>Ready</p>
					</Delay>
				</Suspense>
			</body>,
		);

		expect(result).toBe("<body>Loading</body>");
	});

	// Three components in a list, whose children are ready second, first and
	// third.
	function renderList(
		props: Record<string, unknown>,
	): Promise<[string, Recording]> {
		const item = (name: string, ms: number) => (
			<Suspense fallback={name + "?"} timeout={10}>
				<Delay ms={ms}>
					<b>{name}</b>
				</Delay>
			</Suspense>
		);

		const stream = record();
		return Promise.resolve(
			renderer.render(
				<body>
					<SuspenseList {...props}>
						{item("A", 90)}
						{item("B", 50)}
						{item("C", 130)}
					</SuspenseList>
					<footer>Footer</footer>
				</body>,
				stream.writable,
			),
		).then((result) => [stripScripts(result), stream]);
	}

	const template = (name: string, contents: string) =>
		`<template for="crank-${name}">${contents}</template>[script]`;
	const placeholder = (name: string, fallback = "") =>
		`<?start name="crank-${name}">${fallback}<?end>`;

	test("other components can mark what the browser replaces", async () => {
		async function* Loading(
			this: Context,
			{fallback, children}: {fallback: Children; children: Children},
		): AsyncGenerator<Children> {
			for await ({fallback, children} of this) {
				if (isStreaming(this)) {
					yield [
						<Raw value={'<?start name="crank-a">'} />,
						fallback,
						<Raw value="<?end>" />,
					];
					yield <template for="crank-a">{children}</template>;
				} else {
					yield fallback;
					yield children;
				}
			}
		}

		const tree = () => (
			<body>
				<Loading fallback="A?">
					<Delay ms={20}>A</Delay>
				</Loading>
			</body>
		);
		const stream = record();
		await renderer.render(tree(), stream.writable);
		expect(stripScripts(stream.text())).toBe(
			`<body>${placeholder("0", "A?")}</body>${template("0", "A")}`,
		);
		// Nothing is marked in a string.
		expect(await renderer.render(tree())).toBe("<body>A?</body>");
	});

	test("children which are ready while something else is open", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<main>
					<Suspense fallback="A?" timeout={0}>
						<Delay ms={20}>
							<b>A</b>
							<Suspense fallback="B?" timeout={0}>
								<Delay ms={120}>
									<i>B</i>
								</Delay>
							</Suspense>
						</Delay>
					</Suspense>
				</main>
				<title>
					<Delay ms={80}>Title</Delay>
				</title>
			</body>,
			stream.writable,
		);
		expect(stripScripts(result)).toBe(
			`<body><main>${placeholder("0", "A?")}</main><title>Title</title></body>` +
				template("0", `<b>A</b>${placeholder("1", "B?")}`) +
				template("1", "<i>B</i>"),
		);
		// The script which defines the function is written first, and once.
		expect(result.split("function $crank").length).toBe(2);
		expect(result.indexOf("function $crank")).toBeLessThan(
			result.lastIndexOf("<template for="),
		);
	});

	test("children which fail before their fallback is written", async () => {
		async function Boom(): Promise<never> {
			await delay(20);
			throw new Error("boom");
		}

		const stream = record();
		let error: any;
		try {
			await renderer.render(
				<body>
					<main>
						<Suspense fallback="A?" timeout={0}>
							<Delay ms={10}>
								<b>A</b>
								<Suspense fallback="B?" timeout={0}>
									<Boom />
								</Suspense>
							</Delay>
						</Suspense>
					</main>
					<footer>
						<Delay ms={80}>slow</Delay>
					</footer>
				</body>,
				stream.writable,
			);
		} catch (err) {
			error = err;
		}

		expect(error.message).toBe("boom");
		expect(stripScripts(stream.text())).toBe(
			`<body><main>${placeholder("0", "A?")}</main><footer>slow</footer></body>` +
				template("0", "<b>A</b>B?"),
		);
		expect(stream.isClosed()).toBe(true);
	});

	test("a fallback which is replaced before it is written", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<main>
					<Suspense fallback="A?" timeout={0}>
						<Delay ms={20}>
							<b>
								<Suspense fallback="B?" timeout={0}>
									<Delay ms={20}>B</Delay>
								</Suspense>
							</b>
							<Suspense fallback="C?" timeout={0}>
								<Delay ms={20}>C</Delay>
							</Suspense>
						</Delay>
					</Suspense>
				</main>
				<footer>
					<Delay ms={100}>slow</Delay>
				</footer>
			</body>,
			stream.writable,
		);
		expect(stripScripts(result)).toBe(
			`<body><main>${placeholder("0", "A?")}</main><footer>slow</footer></body>` +
				template("0", "<b>B</b>C"),
		);
	});

	test("an element around children which were late is updated", async () => {
		function* Parent(
			this: Context,
			{children}: {children: Children},
		): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(), 60);
			for ({children} of this) {
				yield (
					<p>
						{i++}
						{children}
					</p>
				);
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<Parent>
					<Suspense fallback="A?" timeout={0}>
						<Delay ms={20}>A</Delay>
					</Suspense>
				</Parent>
				<footer>
					<Delay ms={100}>slow</Delay>
				</footer>
			</body>,
			stream.writable,
		);
		expect(stripScripts(stream.text())).toBe(
			`<body><p>0${placeholder("0", "A?")}</p>` +
				`<footer>slow</footer><p>1A</p></body>` +
				template("0", "A"),
		);
	});

	test("a SuspenseList does not decide the order in a stream", async () => {
		for (const props of [
			{},
			{tail: "hidden"},
			{revealOrder: "backwards"},
			{revealOrder: "together"},
		]) {
			const [result] = await renderList(props);
			expect(result).toBe(
				`<body>${placeholder("0", "A?")}${placeholder("1", "B?")}${placeholder("2", "C?")}<footer>Footer</footer></body>` +
					template("1", "<b>B</b>") +
					template("0", "<b>A</b>") +
					template("2", "<b>C</b>"),
			);
		}
	});

	test("a SuspenseList writes children in place while they are ready in order", async () => {
		const stream = record();
		const result = await renderer.render(
			<body>
				<SuspenseList>
					<Suspense fallback="A?" timeout={30}>
						<Delay ms={5}>
							<b>A</b>
						</Delay>
					</Suspense>
					<Suspense fallback="B?" timeout={30}>
						<b>B</b>
					</Suspense>
					<Suspense fallback="C?" timeout={30}>
						<Delay ms={70}>
							<b>C</b>
						</Delay>
					</Suspense>
				</SuspenseList>
			</body>,
			stream.writable,
		);

		expect(stripScripts(result)).toBe(
			`<body><b>A</b><b>B</b>${placeholder("0", "C?")}</body>` +
				template("0", "<b>C</b>"),
		);
	});

	test("children which fail with a Suspense component in them", async () => {
		async function Boom(): Promise<never> {
			await delay(40);
			throw new Error("boom");
		}

		const stream = record();
		const result = renderer.render(
			<main>
				<Suspense fallback="outer" timeout={5}>
					<Suspense fallback="inner" timeout={5}>
						<Delay ms={80}>x</Delay>
					</Suspense>
					<Boom />
				</Suspense>
			</main>,
			stream.writable,
		);

		const settled = await Promise.race([
			Promise.resolve(result).catch((err) => err.message),
			delay(500),
		]);
		expect(settled).toBe("boom");
		expect(stripScripts(stream.text())).toBe(
			`<main>${placeholder("0", "outer")}</main>` + template("0", "outer"),
		);
		expect(stream.isClosed()).toBe(true);
	});

	test("children which fail after the timeout, before the fallback is written", async () => {
		async function Boom(): Promise<never> {
			await delay(40);
			throw new Error("boom");
		}

		const stream = record();
		let err: unknown;
		try {
			await renderer.render(
				<main>
					<Delay ms={80}>before</Delay>
					<Suspense fallback="fallback" timeout={5}>
						<Boom />
					</Suspense>
				</main>,
				stream.writable,
			);
		} catch (err1) {
			err = err1;
		}

		expect((err as Error).message).toBe("boom");
		expect(stream.isClosed()).toBe(true);
	});

	test("scripts are written with the nonce of the document's scripts", async () => {
		const stream = record();
		const result = await renderer.render(
			<html>
				<head>
					<script nonce="abc123" src="/client.js" />
				</head>
				<body>
					<Suspense fallback="A?" timeout={5}>
						<Delay ms={30}>
							<b>A</b>
						</Delay>
					</Suspense>
				</body>
			</html>,
			stream.writable,
		);

		expect(result).toContain(
			"</template>" +
				OPEN_SCRIPT.slice(0, -1) +
				' nonce="abc123">function $crank',
		);
	});

	test("an update from above after the fallback has been written", async () => {
		function* Parent(this: Context): Generator<Children> {
			let i = 0;
			setTimeout(() => this.refresh(), 30);
			for ({} of this) {
				yield (
					<p>
						{i++}
						<Suspense fallback="A?" timeout={5}>
							<Delay ms={150}>
								<b>A</b>
							</Delay>
						</Suspense>
					</p>
				);
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<Parent />
				<Delay ms={100}>slow</Delay>
			</body>,
			stream.writable,
		);
		expect(stripScripts(stream.text())).toBe(
			`<body><p>0${placeholder("0", "A?")}</p><p>1${placeholder("1", "A?")}</p>slow</body>` +
				template("1", "<b>A</b>"),
		);
		expect(stream.isClosed()).toBe(true);
	});

	test("schedule refreshes in the children of a Suspense component", async () => {
		function* Twice(this: Context): Generator<Children> {
			for ({} of this) {
				this.schedule(() => this.refresh());
				yield <u>one</u>;
				yield (
					<Delay ms={50}>
						<b>two</b>
					</Delay>
				);
			}
		}

		const stream = record();
		await renderer.render(
			<body>
				<Suspense fallback="A?" timeout={5}>
					<Delay ms={30}>slow</Delay>
					<Twice />
					<br />
				</Suspense>
			</body>,
			stream.writable,
		);
		expect(stripScripts(stream.text())).toBe(
			`<body>${placeholder("0", "A?")}</body>` +
				template("0", "slow<br>") +
				"<b>two</b>",
		);
	});
});
