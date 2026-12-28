import type {WebIntrinsicElements} from "../src/jsx-web";
type E = WebIntrinsicElements<{key?: string}>;
declare const nn: number | null; declare const ms: MediaStream;
// @ts-expect-error - a handler is a function
const a1: E["button"] = {onclick: 5};
// @ts-expect-error - a handler is a function
const a2: E["button"] = {onclick: "alert()"};
// @ts-expect-error - form has an index signature, which is not a prop
const a4: E["form"] = {totallyBogus: Symbol()};
// @ts-expect-error - select has an index signature, which is not a prop
const a6: E["select"] = {totallyBogus: 1};
// @ts-expect-error - readonly
const a7: E["div"] = {parentNode: null};
// @ts-expect-error - readonly
const a8: E["div"] = {clientWidth: 5};
// @ts-expect-error - not one of the button types
const a9: E["button"] = {type: "bogus"};
// @ts-expect-error - a method
const a10: E["div"] = {remove: () => {}};

// Values which are not the type of the DOM property, but which JSX allows.
const ok1: E["button"] = {onclick: (ev) => {ev.clientX;}, type: "submit", disabled: true};
const ok2: E["img"] = {width: nn, height: "100", loading: "lazy"};
const ok3: E["video"] = {srcObject: ms, muted: true};
const ok4: E["input"] = {form: "id", list: "x", valueAsDate: new Date(), hidden: "until-found", files: null};
const ok5: E["svg"] = {width: "100%", height: 5, viewBox: "0 0 1 1", class: "x", style: "a"};
const ok6: E["div"] = {style: "color: red", class: "x", part: "p", dir: "rtl", draggable: "true", contentEditable: true, innerHTML: "x"};
const ok7: E["a"] = {relList: "x", rel: "x", download: true, href: "#", ping: "x"};
const ok8: E["output"] = {for: "a b"};
const ok9: E["iframe"] = {sandbox: "allow-scripts", width: "100%"};
const ok10: E["td"] = {colspan: 2, headers: "h"};
const ok11: E["label"] = {for: "x", htmlFor: "x"};
const ok12: E["circle"] = {cx: 5, r: "5", fill: "red"};
const ok13: E["link"] = {sizes: "any", as: "font"};

// Names which React made up are not props. Names of DOM properties are.
// @ts-expect-error - onclick
const r1: E["button"] = {onClick: () => {}};
// @ts-expect-error - ondblclick
const r2: E["button"] = {onDoubleClick: () => {}};
// @ts-expect-error - innerHTML
const r3: E["div"] = {dangerouslySetInnerHTML: {__html: ""}};
// @ts-expect-error - stroke-width
const r4: E["path"] = {strokeWidth: 2};
const r5: E["label"] = {className: "x", htmlFor: "y", tabIndex: 0, ariaLabel: "z"};

// ARIA attributes with a word for false take booleans, and all of them take
// null.
declare const on: boolean;
const aria1: E["button"] = {"aria-hidden": true, "aria-expanded": false, "aria-busy": "false", "aria-checked": "mixed", "aria-current": "page"};
const aria2: E["button"] = {"aria-label": on ? "Close" : null, "aria-hidden": undefined, "aria-level": null};
// @ts-expect-error - this would be the label "false"
const aria3: E["button"] = {"aria-label": on && "Close"};
// @ts-expect-error - not a value of aria-sort
const aria4: E["th"] = {"aria-sort": true};

const n1: E["a"] = {href: on && "/x", download: null};
const n2: E["input"] = {value: null, defaultValue: "x", defaultChecked: true, maxlength: undefined};
const n3: E["textarea"] = {value: "x", defaultValue: "y"};

// Attributes which one of the sources leaves out, and another has.
const s1: E["input"] = {list: "options"};
const s2: E["g"] = {fill: "none", "stroke-width": 2};
const s3: E["use"] = {"xlink:href": "#icon"};
const s4: E["animate"] = {fill: "freeze"};
const s5: E["div"] = {"xml:lang": "en", "xml:space": null, itemprop: "name"};
// @ts-expect-error - only for the source of a picture
const s6: E["picture"] = {width: 1};
// @ts-expect-error - not every SVG element has it
const s7: E["linearGradient"] = {systemLanguage: "en"};
