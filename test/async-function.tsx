import {describe, test, beforeEach, afterEach, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";

import {createElement, Element} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("async functions", () => {
	beforeEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	test("basic", async () => {
		async function Component({message}: {message: string}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <span>{message}</span>;
		}

		const p = renderer.render(
			<div>
				<Component message="Hello" />
			</div>,
			document.body,
		);

		expect(document.body.innerHTML).toBe("");
		expect(await p).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello</span></div>");
	});

	test("updates enqueue", async () => {
		const fn = Sinon.fake();
		async function Component({message}: {message: string}): Promise<Element> {
			fn();
			await new Promise((resolve) => setTimeout(resolve, 25));
			return <span>{message}</span>;
		}

		const p1 = renderer.render(
			<div>
				<Component message="Hello 1" />
			</div>,
			document.body,
		);
		const p2 = renderer.render(
			<div>
				<Component message="Hello 2" />
			</div>,
			document.body,
		);
		const p3 = renderer.render(
			<div>
				<Component message="Hello 3" />
			</div>,
			document.body,
		);
		const p4 = renderer.render(
			<div>
				<Component message="Hello 4" />
			</div>,
			document.body,
		);
		const p5 = renderer.render(
			<div>
				<Component message="Hello 5" />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("");
		expect(await p1).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 1</span></div>");
		expect(await p2).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 5</span></div>");
		expect(await p3).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 5</span></div>");
		expect(await p4).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 5</span></div>");
		const p6 = renderer.render(
			<div>
				<Component message="Hello 6" />
			</div>,
			document.body,
		);
		const p7 = renderer.render(
			<div>
				<Component message="Hello 7" />
			</div>,
			document.body,
		);
		const p8 = renderer.render(
			<div>
				<Component message="Hello 8" />
			</div>,
			document.body,
		);
		const p9 = renderer.render(
			<div>
				<Component message="Hello 9" />
			</div>,
			document.body,
		);
		const p10 = renderer.render(
			<div>
				<Component message="Hello 10" />
			</div>,
			document.body,
		);
		expect(await p5).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 5</span></div>");
		expect(await p6).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 6</span></div>");
		expect(await p7).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 10</span></div>");
		expect(await p8).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 10</span></div>");
		expect(await p9).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 10</span></div>");
		expect(await p10).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div><span>Hello 10</span></div>");
		expect(fn.callCount).toBe(4);
	});

	test("update", async () => {
		const resolves: Array<Function> = [];
		async function Component({message}: {message: string}): Promise<Element> {
			await new Promise((resolve) => resolves.push(resolve));
			return <span>{message}</span>;
		}

		let p = renderer.render(
			<div>
				<Component message="Hello 1" />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("");
		resolves[0]();
		await p;
		expect(document.body.innerHTML).toBe("<div><span>Hello 1</span></div>");
		p = renderer.render(
			<div>
				<Component message="Hello 2" />
			</div>,
			document.body,
		);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(document.body.innerHTML).toBe("<div><span>Hello 1</span></div>");
		resolves[1]();
		await p;
		expect(document.body.innerHTML).toBe("<div><span>Hello 2</span></div>");
		expect(resolves.length).toBe(2);
	});

	test("out of order", async () => {
		async function Component({
			message,
			delay,
		}: {
			message: string;
			delay: number;
		}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, delay));
			return <span>{message}</span>;
		}

		const p1 = renderer.render(
			<div>
				<Component message="Hello 1" delay={100} />
			</div>,
			document.body,
		);
		const p2 = renderer.render(
			<div>
				<Component message="Hello 2" delay={0} />
			</div>,
			document.body,
		);
		expect(document.body.innerHTML).toBe("");
		await p1;
		expect(document.body.innerHTML).toBe("<div><span>Hello 1</span></div>");
		await p2;
		expect(document.body.innerHTML).toBe("<div><span>Hello 2</span></div>");
	});

	test("an enqueued update which throws does not block later updates", async () => {
		let resolve!: Function;
		function Component({message}: {message: string}): any {
			if (message === "async") {
				return new Promise((resolve1) => (resolve = resolve1));
			} else if (message === "throw") {
				throw new Error("enqueued");
			}

			return <span>{message}</span>;
		}

		const p1 = renderer.render(<Component message="async" />, document.body);
		const p2 = renderer.render(<Component message="throw" />, document.body);
		resolve(<span>async</span>);
		await p1;
		let error: any;
		try {
			await p2;
		} catch (err) {
			error = err;
		}

		expect(error.message).toBe("enqueued");
		await renderer.render(<Component message="after" />, document.body);
		expect(document.body.innerHTML).toBe("<span>after</span>");
	});

	test("async children enqueue", async () => {
		const Child = Sinon.fake(async function Child({
			message,
		}: {
			message: string;
		}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 100));
			return <div>{message}</div>;
		});

		async function Parent({message}: {message: string}): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 50));
			return <Child message={message} />;
		}

		const p1 = renderer.render(<Parent message="Hello 1" />, document.body);
		const p2 = renderer.render(<Parent message="Hello 2" />, document.body);
		const p3 = renderer.render(<Parent message="Hello 3" />, document.body);
		const p4 = renderer.render(<Parent message="Hello 4" />, document.body);
		expect(await p1).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 1</div>");
		expect(await p2).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 4</div>");
		expect(await p3).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 4</div>");
		const p5 = renderer.render(<Parent message="Hello 5" />, document.body);
		const p6 = renderer.render(<Parent message="Hello 6" />, document.body);
		const p7 = renderer.render(<Parent message="Hello 7" />, document.body);
		const p8 = renderer.render(<Parent message="Hello 8" />, document.body);
		expect(await p4).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 4</div>");
		expect(await p5).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 5</div>");
		expect(await p6).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 8</div>");
		expect(await p7).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 8</div>");
		expect(await p8).toBe(document.body.firstChild);
		expect(document.body.innerHTML).toBe("<div>Hello 8</div>");
		expect(Child.callCount).toBe(4);
	});

	test("renders again after a rejected run", async () => {
		let fail = true;
		async function Component(): Promise<Element> {
			await new Promise((resolve) => setTimeout(resolve, 1));
			if (fail) {
				throw new Error("boom");
			}

			return <span>ok</span>;
		}

		let error: unknown;
		try {
			await renderer.render(<Component />, document.body);
		} catch (err) {
			error = err;
		}

		expect((error as Error).message).toBe("boom");
		fail = false;
		await renderer.render(<Component />, document.body);
		expect(document.body.innerHTML).toBe("<span>ok</span>");
	});
});
