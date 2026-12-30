import {afterEach, beforeEach, describe, expect, test} from "@b9g/libuild/test";
import * as Sinon from "sinon";

import {createElement} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";

describe("copies", () => {
	beforeEach(() => {
		document.body.innerHTML = "";
	});

	afterEach(() => {
		renderer.render(null, document.body);
		document.body.innerHTML = "";
	});

	const range = (n: number) => Array.from({length: n}, (_, i) => i);

	test("rows are copied, and only what differs is changed", () => {
		const importNode = Sinon.spy(document, "importNode");
		const clicks: Array<number> = [];
		function Row({i}: {i: number}): Children {
			return (
				<li class="row" data-i={i} title={i % 2 ? "odd" : null}>
					<b onclick={() => clicks.push(i)}>{i}</b> of <i class="total">20</i>
				</li>
			);
		}

		try {
			renderer.render(
				<ul>
					{range(20).map((i) => (
						<Row i={i} />
					))}
				</ul>,
				document.body,
			);
			expect(importNode.callCount > 10).toBe(true);
		} finally {
			importNode.restore();
		}

		expect(document.body.innerHTML).toBe(
			`<ul>${range(20)
				.map(
					(i) =>
						`<li class="row" data-i="${i}"${i % 2 ? ' title="odd"' : ""}><b>${i}</b> of <i class="total">20</i></li>`,
				)
				.join("")}</ul>`,
		);
		document.querySelectorAll("b").forEach((b) => b.click());
		expect(clicks).toEqual(range(20));

		// The copies have to be updated like the nodes which were created.
		renderer.render(
			<ul>
				{range(20).map((i) => (
					<Row i={i + 1} />
				))}
			</ul>,
			document.body,
		);
		expect(document.body.textContent).toBe(
			range(20)
				.map((i) => `${i + 1} of 20`)
				.join(""),
		);
		expect(document.querySelectorAll("li[title]").length).toBe(10);
	});

	test("what is done to the nodes of a row is not copied", () => {
		function Row(this: Context, {i}: {i: number}): Children {
			this.schedule((li: any) => {
				li.setAttribute("data-scheduled", String(i));
				li.firstChild.append("!");
			});
			return (
				<li>
					<b>{i}</b>
				</li>
			);
		}

		renderer.render(
			<ul>
				{range(6).map((i) => (
					<Row i={i} />
				))}
			</ul>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			`<ul>${range(6)
				.map((i) => `<li data-scheduled="${i}"><b>${i}!</b></li>`)
				.join("")}</ul>`,
		);
	});

	test("refs are called for every row", () => {
		const nodes: Array<Node> = [];
		renderer.render(
			<ul>
				{range(20).map((i) => (
					<li>
						<b ref={(b: Node) => nodes.push(b)}>{i}</b>
					</li>
				))}
			</ul>,
			document.body,
		);
		expect(nodes).toEqual(Array.from(document.querySelectorAll("b")));
	});

	test("props which are not attributes are set for every row", () => {
		renderer.render(
			<ul>
				{range(20).map((i) => (
					<li prop:foo={7} innerHTML={i % 2 ? "<b>1</b>" : undefined}>
						<input type="checkbox" checked={true} value="a" />
					</li>
				))}
			</ul>,
			document.body,
		);
		const items = Array.from(document.querySelectorAll("li"));
		expect(items.every((li) => (li as any).foo === 7)).toBe(true);
		expect(document.querySelectorAll("b").length).toBe(10);
		expect(
			Array.from(document.querySelectorAll("input")).every(
				(input) => input.checked && input.value === "a",
			),
		).toBe(true);
	});

	test("rows with different shapes", () => {
		function Row({i}: {i: number}): Children {
			return i % 3 ? (
				<li>
					{i}
					{i % 2 ? <b>{i}</b> : <i>{i}</i>}
				</li>
			) : (
				<li>
					<b>{i}</b>
					{null}
					{i % 2 ? "text" : null}
				</li>
			);
		}

		const html = (i: number) =>
			i % 3
				? `<li>${i}${i % 2 ? `<b>${i}</b>` : `<i>${i}</i>`}</li>`
				: `<li><b>${i}</b>${i % 2 ? "text" : ""}</li>`;
		renderer.render(
			<ul>
				{range(40).map((i) => (
					<Row i={i} />
				))}
			</ul>,
			document.body,
		);
		expect(document.body.innerHTML).toBe(
			`<ul>${range(40).map(html).join("")}</ul>`,
		);
	});

	test("a component which is used for HTML and for SVG", () => {
		const Link = ({i}: {i: number}) => <a class="link">{i}</a>;
		const links = () => range(5).map((i) => <Link i={i} />);
		renderer.render(
			<div>
				{links()}
				<svg>{links()}</svg>
				{links()}
			</div>,
			document.body,
		);
		const namespaces = Array.from(document.querySelectorAll("a")).map((a) =>
			a.namespaceURI!.slice(-3),
		);
		expect(namespaces).toEqual(
			range(15).map((i) => (i >= 5 && i < 10 ? "svg" : "tml")),
		);
	});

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
