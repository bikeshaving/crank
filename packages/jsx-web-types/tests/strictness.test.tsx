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
