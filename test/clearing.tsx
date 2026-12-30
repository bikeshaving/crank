import {afterEach, beforeEach, describe, expect, test} from "@b9g/libuild/test";

import {createElement} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("clearing", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	const range = (n: number) => Array.from({length: n}, (_, i) => i);

	test("clearing a host keeps the nodes which were not rendered", () => {
		const rows = (n: number) => (
			<ul>
				{range(n).map((i) => (
					<li>{i}</li>
				))}
			</ul>
		);
		renderer.render(rows(3), document.body);
		const ul = document.body.firstChild as Element;
		ul.append("mine");
		renderer.render(rows(0), document.body);
		expect(document.body.innerHTML).toBe("<ul>mine</ul>");
		renderer.render(rows(3), document.body);
		const moved = ul.querySelector("li")!;
		document.body.append(moved);
		renderer.render(rows(0), document.body);
		expect(ul.innerHTML).toBe("mine");
		expect(moved.parentNode).toBe(document.body);
		moved.remove();
	});

	test("clearing a host waits for components which clean up", async () => {
		let resolve!: () => void;
		const wait = new Promise<void>((resolve1) => (resolve = resolve1));
		function Row(this: Context, {i}: {i: number}): Children {
			if (i === 1) {
				this.cleanup(() => wait);
			}

			return <li>{i}</li>;
		}

		renderer.render(
			<ul>
				{range(3).map((i) => (
					<Row i={i} />
				))}
			</ul>,
			document.body,
		);
		renderer.render(<ul />, document.body);
		expect(document.body.innerHTML).toBe("<ul><li>1</li></ul>");
		resolve();
		await new Promise((resolve) => setTimeout(resolve));
		expect(document.body.innerHTML).toBe("<ul></ul>");
	});
});
