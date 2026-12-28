import {afterEach, beforeEach, describe, expect, test} from "@b9g/libuild/test";
import * as Sinon from "sinon";
import {Copy, createElement} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {renderer} from "../src/dom.js";
import {renderer as htmlRenderer} from "../src/html.js";

describe("forms", () => {
	let root: HTMLElement;
	let warn: Sinon.SinonStub;
	beforeEach(() => {
		root = document.createElement("div");
		document.body.appendChild(root);
		warn = Sinon.stub(console, "warn");
	});

	afterEach(() => {
		warn.restore();
		renderer.render(null, root);
		root.remove();
	});

	const field = () =>
		root.querySelector("select, textarea") as
			| HTMLSelectElement
			| HTMLTextAreaElement;

	function options(...values: Array<string>): Array<Children> {
		return values.map((value) => (
			<option key={value} value={value}>
				{value}
			</option>
		));
	}

	function serverRender(children: Children): void {
		root.innerHTML = htmlRenderer.render(children) as string;
	}

	test("select value on the first render", () => {
		renderer.render(<select value="b">{options("a", "b", "c")}</select>, root);
		expect(field().value).toBe("b");
		renderer.render(<select value="c">{options("a", "b", "c")}</select>, root);
		expect(field().value).toBe("c");
	});

	test("select value which arrives with its option", () => {
		renderer.render(<select value="a">{options("a", "b")}</select>, root);
		renderer.render(<select value="c">{options("a", "b", "c")}</select>, root);
		expect(field().value).toBe("c");
	});

	test("select value whose option is rendered later by a child", () => {
		let ctx!: Context;
		function* Options(this: Context): Generator<Children> {
			ctx = this;
			yield options("a");
			for ({} of this) {
				yield options("a", "b");
			}
		}

		renderer.render(
			<select value="b">
				<Options />
			</select>,
			root,
		);
		ctx.refresh();
		expect(field().value).toBe("b");
	});

	test("select keeps the choice of the user", () => {
		const select = (props: Record<string, unknown>) => (
			<select {...props}>{options("a", "b", "c")}</select>
		);
		renderer.render(select({}), root);
		field().value = "b";
		renderer.render(select({}), root);
		expect(field().value).toBe("b");
		renderer.render(select({value: "a"}), root);
		field().value = "c";
		renderer.render(select({value: Copy}), root);
		expect(field().value).toBe("c");
		renderer.render(select({}), root);
		expect(field().value).toBe("c");
	});

	test("select value from the server", () => {
		function Option({value}: {value: string}): Children {
			return <option value={value}>{value}</option>;
		}

		const select = (value: unknown) => (
			<select value={value}>
				<optgroup label="1">
					<Option value="a" />
					<option selected={true}>b</option>
				</optgroup>
				<option value="c&amp;">c</option>
			</select>
		);
		expect(htmlRenderer.render(select("a"))).toBe(
			'<select><optgroup label="1"><option value="a" selected>a</option><option>b</option></optgroup><option value="c&amp;">c</option></select>',
		);
		for (const value of ["a", "b", "c&"]) {
			serverRender(select(value));
			expect(field().value).toBe(value);
			renderer.hydrate(select(value), root);
			expect(field().value).toBe(value);
			renderer.render(null, root);
		}

		expect(warn.callCount).toBe(0);
	});

	test("hydrating a select without a value", () => {
		const select = <select>{options("a", "b", "c")}</select>;
		serverRender(select);
		renderer.hydrate(select, root);
		expect(field().value).toBe("a");
		renderer.render(null, root);
		serverRender(select);
		field().value = "b";
		renderer.hydrate(select, root);
		expect(field().value).toBe("b");
		renderer.render(null, root);

		const multiple = <select multiple={true}>{options("a", "b", "c")}</select>;
		serverRender(multiple);
		const el = field() as HTMLSelectElement;
		el.options[0].selected = true;
		el.options[2].selected = true;
		renderer.hydrate(multiple, root);
		expect(
			Array.from(el.selectedOptions).map((option) => option.value),
		).toEqual(["a", "c"]);
	});

	test("hydrating a select with another value warns", () => {
		serverRender(<select value="a">{options("a", "b")}</select>);
		renderer.hydrate(<select value="b">{options("a", "b")}</select>, root);
		expect(field().value).toBe("b");
		expect(warn.callCount).toBe(1);
	});

	test("textarea value from the server", () => {
		for (const value of ["hello", "\nhello\n\n", "</textarea><b>&", ""]) {
			for (const name of ["value", "defaultValue"]) {
				const textarea = <textarea {...{[name]: value}} />;
				serverRender(textarea);
				expect(field().value).toBe(value);
				expect(field().attributes.length).toBe(0);
				renderer.hydrate(textarea, root);
				expect(field().value).toBe(value);
				renderer.render(null, root);
			}
		}

		expect(warn.callCount).toBe(0);
	});

	test("textarea value after hydration", () => {
		serverRender(<textarea value="a" />);
		renderer.hydrate(<textarea value="a" />, root);
		renderer.render(<textarea value="b" />, root);
		expect(field().value).toBe("b");
		renderer.render(<textarea />, root);
		expect(field().value).toBe("");
	});

	test("textarea defaultValue keeps what was typed before hydration", () => {
		serverRender(<textarea defaultValue="a" />);
		field().value = "typed";
		renderer.hydrate(<textarea defaultValue="a" />, root);
		expect(field().value).toBe("typed");
	});
	test("hydrating innerHTML only warns when it differs", () => {
		const div = <div innerHTML={"<b>1</b><br/>"} />;
		serverRender(div);
		const el = root.firstChild;
		const b = el!.firstChild;
		renderer.hydrate(div, root);
		expect(root.firstChild).toBe(el);
		expect(root.firstChild!.firstChild).toBe(b);
		expect(warn.callCount).toBe(0);
		renderer.render(null, root);
		serverRender(div);
		renderer.hydrate(<div innerHTML="<i>2</i>" />, root);
		expect(root.innerHTML).toBe("<div><i>2</i></div>");
		expect(warn.callCount).toBe(1);
	});

	test("select keeps the choice of the user when no option has its value", () => {
		let ctx!: Context;
		let values = ["a", "b"];
		function* Options(this: Context): Generator<Children> {
			ctx = this;
			for ({} of this) {
				yield options(...values);
			}
		}

		renderer.render(
			<select value="c">
				<Options />
			</select>,
			root,
		);
		expect(field().value).toBe("");
		field().value = "a";
		ctx.refresh();
		expect(field().value).toBe("a");
		values = ["a", "b", "c"];
		ctx.refresh();
		expect(field().value).toBe("c");
	});

	test("select value of an option with whitespace in its text", () => {
		const select = (
			<select value="New York">
				<option>LA</option>
				<option>{"\n New\n  York "}</option>
			</select>
		);
		renderer.render(select, root);
		expect(field().value).toBe("New York");
		renderer.render(null, root);
		serverRender(select);
		expect(field().value).toBe("New York");
	});
});
