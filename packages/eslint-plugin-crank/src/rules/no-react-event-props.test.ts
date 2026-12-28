import {describe, it} from "@b9g/libuild/test";
import {noReactEventProps} from "./no-react-event-props.js";
import {createTsRuleTester} from "../test-helpers/rule-tester.js";

const ruleTester = createTsRuleTester();

describe("no-react-event-props", () => {
	it("should allow lowercase event handlers (valid Crank syntax)", () => {
		ruleTester.run("no-react-event-props", noReactEventProps, {
			valid: [
				{code: `<button onclick={handleClick}>Click</button>`},
				{code: `<input onchange={handleChange} />`},
				{code: `<input oninput={handleInput} />`},
				{code: `<form onsubmit={handleSubmit}>Submit</form>`},
				{code: `<input onkeydown={handleKey} />`},
				{code: `<input onkeyup={handleKey} />`},
				{code: `<div onmousedown={handleMouse} />`},
				{code: `<div onmouseup={handleMouse} />`},
				{code: `<div onmouseover={handleMouse} />`},
				{code: `<div onmouseout={handleMouse} />`},
				{code: `<input onfocus={handleFocus} />`},
				{code: `<input onblur={handleBlur} />`},
				{code: `<div onscroll={handleScroll} />`},
				{code: `<div onwheel={handleWheel} />`},
				// Non-event props should not be affected
				{code: `<div customProp={value} />`},
				{code: `<div className={styles.button} />`},
				{code: `<Component myCallback={fn} />`},
			],
			invalid: [],
		});
	});

	describe("should detect and fix React-style camelCase event handlers", () => {
		for (const {event, correct, code, output} of [
			{
				event: "onClick",
				correct: "onclick",
				code: `<button onClick={handleClick}>Click</button>`,
				output: `<button onclick={handleClick}>Click</button>`,
			},
			{
				event: "onDoubleClick",
				correct: "ondblclick",
				code: `<div onDoubleClick={handleClick} />`,
				output: `<div ondblclick={handleClick} />`,
			},
			{
				event: "onInput",
				correct: "oninput",
				code: `<input onInput={handleInput} />`,
				output: `<input oninput={handleInput} />`,
			},
			{
				event: "onSubmit",
				correct: "onsubmit",
				code: `<form onSubmit={handleSubmit}>Submit</form>`,
				output: `<form onsubmit={handleSubmit}>Submit</form>`,
			},
		]) {
			it(`should fix ${event} to ${correct}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code,
							output,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: event, standard: correct},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("keyboard events", () => {
		for (const {camel, lower} of [
			{camel: "onKeyDown", lower: "onkeydown"},
			{camel: "onKeyUp", lower: "onkeyup"},
			{camel: "onKeyPress", lower: "onkeypress"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<input ${camel}={handleKey} />`,
							output: `<input ${lower}={handleKey} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("mouse events", () => {
		for (const {camel, lower} of [
			{camel: "onMouseDown", lower: "onmousedown"},
			{camel: "onMouseUp", lower: "onmouseup"},
			{camel: "onMouseOver", lower: "onmouseover"},
			{camel: "onMouseOut", lower: "onmouseout"},
			{camel: "onMouseEnter", lower: "onmouseenter"},
			{camel: "onMouseLeave", lower: "onmouseleave"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<div ${camel}={handleMouse} />`,
							output: `<div ${lower}={handleMouse} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("focus/blur events", () => {
		for (const {camel, lower, handler} of [
			{camel: "onFocus", lower: "onfocus", handler: "handleFocus"},
			{camel: "onBlur", lower: "onblur", handler: "handleBlur"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<input ${camel}={${handler}} />`,
							output: `<input ${lower}={${handler}} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("touch events", () => {
		for (const {camel, lower} of [
			{camel: "onTouchStart", lower: "ontouchstart"},
			{camel: "onTouchMove", lower: "ontouchmove"},
			{camel: "onTouchEnd", lower: "ontouchend"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<div ${camel}={handleTouch} />`,
							output: `<div ${lower}={handleTouch} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("drag events", () => {
		for (const {camel, lower, handler} of [
			{camel: "onDragStart", lower: "ondragstart", handler: "handleDrag"},
			{camel: "onDragEnd", lower: "ondragend", handler: "handleDrag"},
			{camel: "onDrop", lower: "ondrop", handler: "handleDrop"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<div ${camel}={${handler}} />`,
							output: `<div ${lower}={${handler}} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	describe("media events", () => {
		for (const {camel, lower, handler} of [
			{camel: "onPlay", lower: "onplay", handler: "handlePlay"},
			{camel: "onPause", lower: "onpause", handler: "handlePause"},
			{camel: "onEnded", lower: "onended", handler: "handleEnded"},
		]) {
			it(`should detect and fix ${camel}`, () => {
				ruleTester.run("no-react-event-props", noReactEventProps, {
					valid: [],
					invalid: [
						{
							code: `<video ${camel}={${handler}} />`,
							output: `<video ${lower}={${handler}} />`,
							errors: [
								{
									messageId: "noReactEventProp",
									data: {react: camel, standard: lower},
								},
							],
						},
					],
				});
			});
		}
	});

	it("should handle multiple event handlers in one component", () => {
		ruleTester.run("no-react-event-props", noReactEventProps, {
			valid: [],
			invalid: [
				{
					code: `<button onClick={handleClick} onMouseOver={handleHover}>Hover</button>`,
					output: `<button onclick={handleClick} onmouseover={handleHover}>Hover</button>`,
					errors: [
						{
							messageId: "noReactEventProp",
							data: {react: "onClick", standard: "onclick"},
						},
						{
							messageId: "noReactEventProp",
							data: {react: "onMouseOver", standard: "onmouseover"},
						},
					],
				},
			],
		});
	});

	it("should suggest names for onChange without fixing it", () => {
		ruleTester.run("no-react-event-props", noReactEventProps, {
			valid: [{code: `<SearchBox onChange={search} />`}],
			invalid: [
				{
					code: `<input onChange={search} />`,
					output: null,
					errors: [
						{
							messageId: "noReactOnChange",
							suggestions: [
								{
									messageId: "useEvent",
									data: {standard: "oninput"},
									output: `<input oninput={search} />`,
								},
								{
									messageId: "useEvent",
									data: {standard: "onchange"},
									output: `<input onchange={search} />`,
								},
							],
						},
					],
				},
			],
		});
	});

	it("should handle complex components with mixed props", () => {
		ruleTester.run("no-react-event-props", noReactEventProps, {
			valid: [],
			invalid: [
				{
					code: `
            <input
              type="text"
              value={value}
              onInput={handleChange}
              onFocus={handleFocus}
              onBlur={handleBlur}
              className="input"
            />
          `,
					output: `
            <input
              type="text"
              value={value}
              oninput={handleChange}
              onfocus={handleFocus}
              onblur={handleBlur}
              className="input"
            />
          `,
					errors: [
						{
							messageId: "noReactEventProp",
							data: {react: "onInput", standard: "oninput"},
						},
						{
							messageId: "noReactEventProp",
							data: {react: "onFocus", standard: "onfocus"},
						},
						{
							messageId: "noReactEventProp",
							data: {react: "onBlur", standard: "onblur"},
						},
					],
				},
			],
		});
	});

	it("should work with TypeScript type annotations", () => {
		ruleTester.run("no-react-event-props", noReactEventProps, {
			valid: [],
			invalid: [
				{
					code: `
            function* Component() {
              const handleClick = (e: MouseEvent) => {
                console.log(e);
              };
              yield <button onClick={handleClick}>Click</button>;
            }
          `,
					output: `
            function* Component() {
              const handleClick = (e: MouseEvent) => {
                console.log(e);
              };
              yield <button onclick={handleClick}>Click</button>;
            }
          `,
					errors: [
						{
							messageId: "noReactEventProp",
							data: {react: "onClick", standard: "onclick"},
						},
					],
				},
			],
		});
	});
});
