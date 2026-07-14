import {describe, test, expect} from "@b9g/libuild/test";
import * as Sinon from "sinon";

import {Copy, createElement, Fragment, Portal, Raw} from "../src/crank.js";
import type {Children, Context} from "../src/crank.js";
import {renderer} from "../src/html.js";

describe("html", () => {
	test("simple", () => {
		expect(renderer.render(<h1>Hello world</h1>)).toBe("<h1>Hello world</h1>");
	});

	test("multiple children", () => {
		expect(
			renderer.render(
				<div>
					<span>1</span>
					<span>2</span>
					<span>3</span>
					<span>4</span>
				</div>,
			),
		).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span></div>",
		);
	});

	test("nested children", () => {
		expect(
			renderer.render(
				<div id="1">
					<div id="2">
						<div id="3">Hi</div>
					</div>
				</div>,
			),
		).toBe('<div id="1"><div id="2"><div id="3">Hi</div></div></div>');
	});

	test("boolean replaces nested children", () => {
		expect(
			renderer.render(
				<div id="1">
					<div id="2">
						<div id="3">Hi</div>
					</div>
				</div>,
			),
		).toBe('<div id="1"><div id="2"><div id="3">Hi</div></div></div>');
	});

	test("attrs", () => {
		expect(
			renderer.render(
				<Fragment>
					{/* @ts-expect-error - arbitrary attribute (Crank passes unknown attrs through at runtime) */}
					<input id="toggle" type="checkbox" checked data-checked foo={false} />
					<label for="toggle" />
				</Fragment>,
			),
		).toBe(
			'<input id="toggle" type="checkbox" checked data-checked><label for="toggle"></label>',
		);
	});

	test("styles", () => {
		expect(
			renderer.render(
				<Fragment>
					<div style={{color: "red"}} />
					<img
						src="x"
						style={{xss: 'foo;" onerror="alert(\'hack\')" other="'}}
					/>
				</Fragment>,
			),
		).toBe(
			'<div style="color:red;"></div><img src="x" style="xss:foo;&quot; onerror=&quot;alert(&#039;hack&#039;)&quot; other=&quot;;">',
		);
	});

	test("style null", () => {
		expect(renderer.render(<div style={null} />)).toBe("<div></div>");
	});

	test("styles string", () => {
		expect(renderer.render(<div style="color: red;" />)).toBe(
			'<div style="color: red;"></div>',
		);
	});

	test("styles camelCase", () => {
		expect(
			renderer.render(
				<div
					style={{
						fontSize: "16px",
						backgroundColor: "red",
						marginTop: "10px",
						borderRadius: "4px",
						WebkitTransform: "rotate(45deg)",
					}}
				/>,
			),
		).toBe(
			'<div style="font-size:16px;background-color:red;margin-top:10px;border-radius:4px;-webkit-transform:rotate(45deg);"></div>',
		);

		// Test mixed camelCase and kebab-case
		expect(
			renderer.render(
				<div
					style={{
						fontSize: "16px",
						"background-color": "blue",
						marginTop: "5px",
					}}
				/>,
			),
		).toBe(
			'<div style="font-size:16px;background-color:blue;margin-top:5px;"></div>',
		);
	});

	test("styles numeric values with px conversion", () => {
		expect(
			renderer.render(
				<div
					style={{
						width: 100,
						height: 200,
						opacity: 0.5,
						zIndex: 10,
						fontSize: 16,
					}}
				/>,
			),
		).toBe(
			'<div style="width:100px;height:200px;opacity:0.5;z-index:10;font-size:16px;"></div>',
		);
	});

	// https://github.com/bikeshaving/crank/issues/397
	test("styles unitless properties keep numeric values", () => {
		expect(
			renderer.render(
				<div
					style={{
						scale: 2,
						WebkitLineClamp: 3,
						fillOpacity: 0.5,
						strokeWidth: 4,
					}}
				/>,
			),
		).toBe(
			'<div style="scale:2;-webkit-line-clamp:3;fill-opacity:0.5;stroke-width:4;"></div>',
		);
	});

	test("styles custom properties keep their names and values", () => {
		expect(
			renderer.render(<div style={{"--myVar": "red", "--cols": 3}} />),
		).toBe('<div style="--myVar:red;--cols:3;"></div>');
	});

	test("class and className", () => {
		expect(
			renderer.render(
				<Fragment>
					<div class="class1 class2" />
					<div className="class1 class2" />
					<div className="hidden" class="override" />
					<div class="override" className="hidden" />
					<div className={null} />
					<div class={undefined} />
				</Fragment>,
			),
		).toBe(
			'<div class="class1 class2"></div><div class="class1 class2"></div><div class="override"></div><div class="override"></div><div></div><div></div>',
		);
	});

	test("class object syntax", () => {
		expect(
			renderer.render(
				<div class={{active: true, disabled: false, primary: true}} />,
			),
		).toBe('<div class="active primary"></div>');
	});

	test("class object syntax with space-separated keys", () => {
		expect(
			renderer.render(
				<div
					class={{
						"w-5 h-5 rounded-full": true,
						"bg-green-500 text-white": true,
						"bg-gray-200 text-gray-400": false,
					}}
				/>,
			),
		).toBe('<div class="w-5 h-5 rounded-full bg-green-500 text-white"></div>');
	});

	test("null", () => {
		expect(renderer.render(null)).toBe("");
	});

	test("callbacks are not rendered", () => {
		expect(
			renderer.render(
				<div
					onclick={() => {
						// do nothing
					}}
				/>,
			),
		).toBe("<div></div>");
	});

	test("fragment", () => {
		expect(
			renderer.render(
				<Fragment>
					<span>1</span>
					<span>2</span>
				</Fragment>,
			),
		).toBe("<span>1</span><span>2</span>");
	});

	test("array", () => {
		expect(
			renderer.render(
				<div>
					<span>1</span>
					{[<span>2</span>, <span>3</span>]}
					<span>4</span>
				</div>,
			),
		).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span></div>",
		);
	});

	test("nested arrays", () => {
		expect(
			renderer.render(
				<div>
					<span>1</span>
					{[<span>2</span>, [<span>3</span>, <span>4</span>], <span>5</span>]}
					<span>6</span>
				</div>,
			),
		).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>",
		);
	});

	test("keyed array", () => {
		const spans = [
			<span key="2">2</span>,
			<span key="3">3</span>,
			<span key="4">4</span>,
		];
		expect(
			renderer.render(
				<div>
					<span>1</span>
					{spans}
					<span>5</span>
				</div>,
			),
		).toBe(
			"<div><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>",
		);
	});

	test("escaped text", () => {
		expect(renderer.render(<div>{"< > & \" '"}</div>)).toBe(
			"<div>&lt; &gt; &amp; &quot; &#039;</div>",
		);
	});

	test("copied escaped text", () => {
		const key = {};
		expect(renderer.render(<div>{"< > & \" '"}</div>, key)).toBe(
			"<div>&lt; &gt; &amp; &quot; &#039;</div>",
		);

		expect(
			renderer.render(
				<div>
					<Copy />
				</div>,
				key,
			),
		).toBe("<div>&lt; &gt; &amp; &quot; &#039;</div>");
	});

	test("raw html", () => {
		const html = '<span id="raw">Hi</span>';
		expect(
			renderer.render(
				<div>
					Raw: <Raw value={html} />
				</div>,
			),
		).toBe('<div>Raw: <span id="raw">Hi</span></div>');
	});

	test("sync generator components are cleaned up", () => {
		const mock = Sinon.fake();
		function* Component() {
			let i = 0;
			try {
				while (true) {
					yield <div>{i++}</div>;
				}
			} finally {
				mock();
			}
		}

		expect(renderer.render(<Component />)).toBe("<div>0</div>");
		expect(renderer.render(<Component />)).toBe("<div>0</div>");
		expect(mock.callCount).toBe(2);
	});

	test("async generator components are cleaned up", async () => {
		const mock = Sinon.fake();
		async function* Component(this: Context) {
			let i = 0;
			// TODO: investigate why using a while loop causes renderer.render to
			// resolve to <div>1</div>
			try {
				for await (const _ of this) {
					yield <div>{i++}</div>;
				}
			} finally {
				mock();
			}
		}

		expect(await renderer.render(<Component />)).toBe("<div>0</div>");
		expect(await renderer.render(<Component />)).toBe("<div>0</div>");
		await new Promise((resolve) => setTimeout(resolve));
		expect(mock.callCount).toBe(2);
	});

	test("stateful", () => {
		const mock = Sinon.fake();
		function* Component() {
			let i = 0;
			try {
				while (true) {
					yield <div>{i++}</div>;
				}
			} finally {
				mock();
			}
		}

		const key = {};
		expect(renderer.render(<Component />, key)).toBe("<div>0</div>");
		expect(renderer.render(<Component />, key)).toBe("<div>1</div>");
		expect(mock.callCount).toBe(0);
		expect(renderer.render(null, key)).toBe("");
		expect(mock.callCount).toBe(1);
	});

	test("prop: prefix is not rendered", () => {
		expect(renderer.render(<div prop:foo="bar" />)).toBe("<div></div>");
	});

	test("attr: prefix renders correctly", () => {
		renderer.render(<custom-el />, document.body);
		expect(renderer.render(<div attr:attr="value" />)).toBe(
			'<div attr="value"></div>',
		);
	});

	test("after callback called once", async () => {
		let i = 0;
		const fn = Sinon.fake();
		async function Component(this: Context) {
			this.after(fn);
			return <span>{i++}</span>;
		}

		const result = await renderer.render(
			<div>
				<Component />
			</div>,
		);

		expect(result).toBe("<div><span>0</span></div>");
		expect(fn.callCount).toBe(1);

		const result1 = await renderer.render(
			<div>
				<Component />
			</div>,
		);

		expect(result1).toBe("<div><span>1</span></div>");
		expect(fn.callCount).toBe(2);
	});

	test("refs work", () => {
		let mock = Sinon.fake();
		renderer.render(<div ref={mock}>Hello world</div>);

		expect(mock.callCount).toBe(1);
		expect(mock.firstCall.args[0]).toBe("<div>Hello world</div>");
	});

	test("schedule allows for re-render", () => {
		function* Child(this: Context, {children}: {children: Children}) {
			for ({children} of this) {
				yield children;
			}
		}

		function* Component(this: Context) {
			for ({} of this) {
				this.schedule(() => this.refresh());
				yield <div>Render 1</div>;
				yield (
					<Child>
						<div>Render 2</div>
					</Child>
				);
			}
		}

		const result = renderer.render(<Component />);
		expect(result).toBe("<div>Render 2</div>");
	});

	test("schedule with async children on second render", async () => {
		async function Child(this: Context, {children}: {children: Children}) {
			await new Promise((resolve) => setTimeout(resolve, 10));
			return children;
		}

		function* Component(this: Context) {
			for ({} of this) {
				this.schedule(() => this.refresh());
				yield <div>Render 1</div>;
				yield (
					<Child>
						<div>Render 2</div>
					</Child>
				);
			}
		}

		const result = await renderer.render(<Component />);
		expect(result).toBe("<div>Render 2</div>");
	});

	test("htmlFor renders as for attribute", () => {
		expect(renderer.render(<label htmlFor="email">Email</label>)).toBe(
			'<label for="email">Email</label>',
		);
	});

	test("htmlFor skipped when for is also present", () => {
		expect(
			renderer.render(
				<label for="email" htmlFor="other">
					Email
				</label>,
			),
		).toBe('<label for="email">Email</label>');
	});

	test("Portal children are not included in HTML output", () => {
		function MyPortal({children}: {children: Children}) {
			return <Portal root={undefined}>{children}</Portal>;
		}

		const result = renderer.render(
			<div>
				Before
				<MyPortal>
					<span>Inside portal</span>
				</MyPortal>
				After
			</div>,
		);
		// Portal children are dropped in the HTML renderer since there's no
		// alternate root to render them into.
		expect(result).toBe("<div>BeforeAfter</div>");
	});

	test("foreignObject resets SVG scope for children but not itself", () => {
		expect(
			renderer.render(
				// eslint-disable-next-line crank/no-react-svg-props
				<svg viewBox="0 0 100 100">
					{/* eslint-disable crank/no-react-svg-props */}
					{/* @ts-expect-error - React-compat camelCase SVG attr (native: stroke-width) */}
					<rect strokeWidth="2" />
					<foreignObject
						x="0"
						y="0"
						width="100"
						height="100"
						// @ts-expect-error - React-compat camelCase SVG attr (native: clip-path)
						clipPath="url(#c)"
					>
						{/* @ts-expect-error - React-compat camelCase prop on a plain div (not SVG-mapped) */}
						<div strokeWidth="2" />
					</foreignObject>
					{/* eslint-enable crank/no-react-svg-props */}
				</svg>,
			),
		).toBe(
			// rect and foreignObject get SVG prop mapping (stroke-width, clip-path)
			// div inside foreignObject does NOT (strokeWidth stays as-is)
			'<svg viewBox="0 0 100 100"><rect stroke-width="2"></rect><foreignObject x="0" y="0" width="100" height="100" clip-path="url(#c)"><div strokeWidth="2"></div></foreignObject></svg>',
		);
	});

	test("dangerouslySetInnerHTML renders content", () => {
		expect(
			renderer.render(
				// @ts-expect-error - React-compat prop (Crank coerces dangerouslySetInnerHTML to innerHTML)
				<div dangerouslySetInnerHTML={{__html: "<b>bold</b>"}} />,
			),
		).toBe("<div><b>bold</b></div>");
	});

	test("dangerouslySetInnerHTML not rendered as attribute", () => {
		const result = renderer.render(
			// @ts-expect-error - React-compat prop (Crank coerces dangerouslySetInnerHTML to innerHTML)
			<div dangerouslySetInnerHTML={{__html: "<em>hi</em>"}} />,
		) as string;
		expect(!result.includes("dangerouslySetInnerHTML")).toBeTruthy();
		expect(result).toBe("<div><em>hi</em></div>");
	});

	test("style children render raw", () => {
		expect(
			renderer.render(
				<style>{'a > b { font-family: "Atkinson", sans-serif; }'}</style>,
			),
		).toBe('<style>a > b { font-family: "Atkinson", sans-serif; }</style>');
	});

	test("script children render raw", () => {
		expect(
			renderer.render(<script>{'if (a < b && c) alert("hi");'}</script>),
		).toBe('<script>if (a < b && c) alert("hi");</script>');
	});

	test("closing tag neutralized in style", () => {
		expect(
			renderer.render(<style>{'a::before { content: "</StYlE>"; }'}</style>),
		).toBe('<style>a::before { content: "<\\/StYlE>"; }</style>');
	});

	test("closing tag neutralized in script", () => {
		expect(renderer.render(<script>{'const s = "</script>";'}</script>)).toBe(
			'<script>const s = "<\\/script>";</script>',
		);
	});

	test("svg style children stay escaped", () => {
		expect(
			renderer.render(
				<svg>
					<style>{'a > b { fill: "red"; }'}</style>
				</svg>,
			),
		).toBe("<svg><style>a &gt; b { fill: &quot;red&quot;; }</style></svg>");
	});

	test("title and textarea children stay escaped", () => {
		expect(renderer.render(<title>{"a < b & c"}</title>)).toBe(
			"<title>a &lt; b &amp; c</title>",
		);
		expect(renderer.render(<textarea>{"a < b"}</textarea>)).toBe(
			"<textarea>a &lt; b</textarea>",
		);
	});

	test("Raw inside style unchanged", () => {
		expect(
			renderer.render(
				<style>
					<Raw value={"a > b {}"} />
				</style>,
			),
		).toBe("<style>a > b {}</style>");
	});

	test("JSON script types escape every angle bracket", () => {
		const data = {note: ["<!--", "<scr", "ipt>alert(1)<", "/script>"].join("")};
		const result = renderer.render(
			<script type="application/ld+json">{JSON.stringify(data)}</script>,
		) as string;
		const inner = result.slice(
			result.indexOf(">") + 1,
			result.lastIndexOf("<"),
		);
		expect(inner.includes("<")).toBe(false);
		expect(JSON.parse(inner)).toEqual(data);
	});

	test("classic scripts keep comment syntax", () => {
		const comment = ["// <!-- fine", "let a;"].join("\n");
		expect(renderer.render(<script>{comment}</script>)).toBe(
			["<scr", "ipt>", comment, "<", "/script>"].join(""),
		);
	});

	test("JSON-LD script round-trips", () => {
		const data = {url: "https://example.com/</script>?a=1&b=2"};
		const result = renderer.render(
			<script type="application/ld+json">{JSON.stringify(data)}</script>,
		) as string;
		const inner = result.slice(
			result.indexOf(">") + 1,
			result.lastIndexOf("<"),
		);
		expect(JSON.parse(inner)).toEqual(data);
	});
});
