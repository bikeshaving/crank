---
title: Web Components
description: Write custom elements with Crank. Subclass CrankHTMLElement, declare props and events as static fields, and write a render method which works like any Crank component.
---

The `@b9g/crank/wc` module lets you write custom elements with Crank. Subclass
`CrankHTMLElement` and give it a `render` method. `render` works like any other
Crank component, except that `this` is the element, and the context is the
second argument.

```jsx
import {CrankHTMLElement} from "@b9g/crank/wc";

class XBlinkElement extends CrankHTMLElement {
  *render(props, ctx) {
    let on = true;
    const id = setInterval(() => ctx.refresh(() => on = !on), 750);
    ctx.cleanup(() => clearInterval(id));

    for ({} of ctx) {
      yield (
        <span style={{visibility: on ? "visible" : "hidden"}}>
          <slot />
        </span>
      );
    }
  }
}

customElements.define("x-blink", XBlinkElement);
```

```html
<x-blink>Under Construction</x-blink>
```

The result is an ordinary custom element. It works in plain HTML and in any
framework, and the people using it don't need to know about Crank.

## When to use web components

Inside a Crank application, plain components are simpler. Write a custom element
when you want:

- **A component for people who don't use Crank.** A custom element works in
  React, Vue, a CMS or a static page.
- **Methods.** Callers can use `el.play()` or `el.show()`, as they would with a
  built-in element.
- **Shadow DOM.** Slots and scoped styles are features of elements, not of
  components.

## The render method

`render` receives the element's props and the Crank context. It can be any of
the four kinds of Crank component:

```jsx
render(props, ctx) { /* ... */ }        // sync function
async render(props, ctx) { /* ... */ }  // async function
*render(props, ctx) { /* ... */ }       // sync generator
async *render(props, ctx) { /* ... */ } // async generator
```

As with other components, use a generator to keep state between renders. The
context has its usual methods, including `refresh`, `schedule`, `after` and
`cleanup`.

The element first renders when it is added to the document. If `render` is
async, a shadow DOM element is blank until the first render finishes, unless the
server already rendered it. A light DOM element shows its children in the
meantime.

## Props

Declare the element's props in `static props`, with a type for each:

```jsx
class XMarqueeElement extends CrankHTMLElement {
  static props = {
    label: String,
    speed: Number,
    paused: Boolean,
    size: ["medium", "small", "large"],
    items: null,
  };

  render({label, speed, paused, size, items}) {
    // ...
  }
}
```

Each prop is passed to `render`, and is also a property of the element. Setting
the property re-renders the element.

Every type except `null` is stored in an attribute with the same name in
lowercase. The property and the attribute are always in sync, so `el.speed = 5`
and `el.setAttribute("speed", "5")` do the same thing.

| Type | Reading the property | Setting the property |
|---|---|---|
| `String` | The attribute, or `""` if it is missing. | Sets the attribute. |
| `Number` | The attribute as a number, or `0` if it is missing or not a number. | Sets the attribute. `NaN` and `Infinity` throw an error. |
| `Boolean` | Whether the attribute is present. | Adds or removes the attribute. |
| `["a", "b"]` | The keyword which matches the attribute, ignoring case, or the first keyword if none does. | Sets the attribute, using the spelling in the list if there is a match. |
| `null` | The value which was last set. | Stores the value on the element. There is no attribute. |

Setting a string, number or keyword prop to `null` or `undefined` removes its
attribute.

Use `null` for arrays, objects and anything else which doesn't fit in an
attribute.

### Default values

A missing number is `0` and a missing string is `""`, as with built-in elements,
so a default value in the parameters of `render` has no effect. Use `||`
instead:

```jsx
render({speed}) {
  const duration = 100 / (speed || 6);
  // ...
}
```

This treats `speed="0"` as missing too. To tell them apart, check
`this.hasAttribute("speed")`.

### Setting props

Crank sets declared props as properties, so a Crank parent can pass any value:

```jsx
<x-marquee speed={5} items={["one", "two"]} />
```

Define elements before you render them, so that Crank can tell which props are
properties. If you can't, add the `prop:` prefix, as in `prop:items={items}`.
Properties which are set before an element is defined are kept, and applied once
it is.

### Custom accessors

If you define a getter and setter for a prop, `CrankHTMLElement` uses them
instead of its own. Declare the prop as `null`, and call `requestUpdate()` in the
setter:

```jsx
class XCalendarElement extends CrankHTMLElement {
  static props = {date: null};

  #date = new Date();
  get date() {
    return this.#date;
  }
  set date(value) {
    this.#date = new Date(value);
    this.requestUpdate();
  }

  render({date}) {
    return <span>{date.toDateString()}</span>;
  }
}
```

## Updating

An element re-renders when its props change. If it has other state, there are two
ways to re-render it:

- In the element's own methods and setters, call `this.requestUpdate()`. Updates
  are batched, so several calls in a row cause one render.
- Inside `render`, use `ctx.refresh()`, as in any Crank component.

Updates are not immediate. To wait for them, including async renders, await
`updateComplete`:

```jsx
el.speed = 5;
await el.updateComplete;
```

This promise never rejects. See [Errors](#errors) for how to handle a failed
render.

## Events

Dispatch events with `this.dispatchEvent()`, as with any element. List the
events in `static events`, and the element gets an `on` property for each:

```jsx
class XPlayerElement extends CrankHTMLElement {
  static events = {start: Event, finish: Event};

  start() {
    this.dispatchEvent(new Event("start"));
  }

  // ...
}

el.onstart = () => console.log("started");
el.onstart = null; // removes the handler
```

These work like `onclick` and other built-in handler properties. The event
classes are only used for [TypeScript](#typescript).

Use lowercase names, because frameworks like React and Svelte turn an `onstart`
prop into a listener for `start`. Events which already have a handler property,
like `change` and `input`, keep the built-in one.

## Shadow DOM and light DOM

By default, an element renders into an open shadow root. Its styles are scoped,
and `<slot>` shows its children.

To change the options of the shadow root, set `static shadow` to what you would
pass to
[`attachShadow()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/attachShadow):

```jsx
static shadow = {mode: "open", delegatesFocus: true};
```

To render into the element itself, set `shadow` to `null`. This is called light
DOM. The page's styles apply to the content, and `<label for>` and other
references by ID can reach it, but there are no slots.

Light DOM suits small elements which show a value, like this one, which shows a
time in the reader's own time zone and language:

```jsx
class XTimeElement extends CrankHTMLElement {
  static shadow = null;
  static props = {datetime: String};

  render({datetime}) {
    return new Date(datetime).toLocaleString();
  }
}

customElements.define("x-time", XTimeElement);
```

A light DOM element renders in front of its children and doesn't remove them.
This means you can write a fallback for when JavaScript is unavailable, and hide
it with CSS once the element is defined:

```html
<style>
  x-time:defined > .fallback { display: none }
</style>

<x-time datetime="2027-01-15T17:00Z">
  <span class="fallback">January 15, 2027, 5:00 PM UTC</span>
</x-time>
```

## Styling

To style a shadow DOM element, render a `<style>` element. The styles only apply
inside the shadow root:

```jsx
class XMarqueeElement extends CrankHTMLElement {
  render() {
    return (
      <>
        <style>{`
          .track {
            display: inline-block;
            white-space: nowrap;
            animation: scroll 15s linear infinite;
          }

          @keyframes scroll {
            from { transform: translateX(100%); }
            to { transform: translateX(-100%); }
          }
        `}</style>
        <div class="track">
          <slot />
        </div>
      </>
    );
  }
}
```

Style light DOM elements with the page's own CSS.

## Errors

If `render` throws, the element dispatches an `error` event with the error as
`ev.error`. The error is then reported like any uncaught error, unless a listener
calls `preventDefault()`:

```jsx
el.addEventListener("error", (ev) => {
  showMessage(ev.error);
  ev.preventDefault();
});
```

The failed render is removed, and the next update starts over.

Two kinds of error don't cause this event:

- Errors from `ctx.refresh()` are thrown to its caller, as in any Crank
  component.
- On the server, errors are thrown by `HTMLRenderer.render()`, or reject its
  promise.

If your element dispatches `error` events of its own, for example when a file
fails to load, use a plain `Event` for them. Render errors are always an
`ErrorEvent`, so listeners can check `ev instanceof ErrorEvent`.

## Forms

Set `static formAssociated = true` to let the element take part in forms. Call
`attachInternals()` to get its
[`ElementInternals`](https://developer.mozilla.org/en-US/docs/Web/API/ElementInternals),
and set the form value in `render`, so that it always matches what is on screen:

```jsx
class XCounterElement extends CrankHTMLElement {
  static formAssociated = true;

  #internals = this.attachInternals();
  #value = 0;
  get value() {
    return this.#value;
  }
  set value(value) {
    this.#value = value;
    this.requestUpdate();
  }

  formResetCallback() {
    super.formResetCallback();
    this.#value = 0;
  }

  formStateRestoreCallback(state, mode) {
    super.formStateRestoreCallback(state, mode);
    this.#value = Number(state);
  }

  render() {
    this.#internals.setFormValue(String(this.#value));
    return (
      <button type="button" onclick={() => this.value++}>
        {this.#value}
      </button>
    );
  }
}
```

`formResetCallback` runs when the form is reset, and `formStateRestoreCallback`
when the browser restores or autofills a value. The `super` calls request the
re-render. The element also re-renders when it is disabled or enabled, or moves
to another form.

## Lifecycle

`CrankHTMLElement` implements the custom element callbacks for you:

| When | What happens |
|---|---|
| The element is created | Its shadow root is attached. Nothing is rendered. |
| It is added to the document | It renders right away, or on `DOMContentLoaded` if the page is still loading. |
| An attribute for one of its props changes | It re-renders. |
| It is moved in the document | It keeps its state and re-renders. |
| It is removed from the document | It unmounts, and `cleanup` callbacks run. |

You rarely need to override these callbacks. If you do, call `super`.

Each element is a separate Crank root. Provisions from a Crank parent don't reach
the components inside the element, and errors inside it don't reach the parent.

## TypeScript

Pass the class to `CrankHTMLElement` as a type argument. This types the element's
props and event handlers. Use `ElementProps` for the props of `render`:

```tsx
import type {Context} from "@b9g/crank";
import {CrankHTMLElement} from "@b9g/crank/wc";
import type {ElementProps} from "@b9g/crank/wc";

class XMarqueeElement extends CrankHTMLElement<typeof XMarqueeElement> {
  static shadow: ShadowRootInit = {mode: "open", delegatesFocus: true};
  static events = {bounce: CustomEvent<number>, finish: Event};
  static props = {
    speed: Number,
    size: ["medium", "small", "large"] as const,
    items: null,
  };

  *render(
    {speed, size, items}: ElementProps<typeof XMarqueeElement>,
    ctx: Context,
  ) {
    for ({speed, size, items} of ctx) {
      const list = (items || []) as Array<string>;
      yield (
        <div class={`track ${size}`} data-speed={speed || 6}>
          {list.map((item) => <span>{item}</span>)}
        </div>
      );
    }
  }
}

const el = new XMarqueeElement();
el.speed = 5; // number
el.size = "small"; // "medium" | "small" | "large"
el.onbounce = (ev) => ev.detail.toFixed(); // CustomEvent<number>
el.onnope = () => {}; // error
```

- Annotate the parameters of `render`. TypeScript doesn't infer them from the
  base class.
- Write `as const` after a list of keywords. Otherwise the prop is typed as
  `string`.
- Annotate `static shadow` as `ShadowRootInit`.
- `null` props are typed as `unknown`. Cast them in `render`, or write a typed
  [accessor](#custom-accessors).
- `CustomEvent<number>` can be written as a value in TypeScript 4.7 and later. At
  runtime it is just `CustomEvent`.

To add events in a subclass, include the events of the base class, and declare an
interface with the same name as the subclass:

```tsx
import type {EventHandlers} from "@b9g/crank/wc";

interface XFancyMarqueeElement
  extends EventHandlers<{events: typeof XFancyMarqueeElement.events}> {}
class XFancyMarqueeElement extends XMarqueeElement {
  static events = {...XMarqueeElement.events, sparkle: CustomEvent<string>};
}
```

## Server rendering

To render custom elements on the server, define them on an `HTMLRenderer`:

```jsx
import {HTMLRenderer} from "@b9g/crank/html";
import {CrankHTMLElement} from "@b9g/crank/wc";
import {XTimeElement} from "./x-time.js";

class XCardElement extends CrankHTMLElement {
  static props = {heading: String};

  render({heading}) {
    return (
      <section>
        <h2>{heading}</h2>
        <slot />
      </section>
    );
  }
}

const renderer = new HTMLRenderer();
renderer.define("x-card", XCardElement);
renderer.define("x-time", XTimeElement);

const html = await renderer.render(
  <x-card heading="Next meeting">
    <x-time datetime="2027-01-15T17:00Z" />
  </x-card>
);
```

This is the HTML, with whitespace added:

```html
<x-card heading="Next meeting">
  <template shadowrootmode="open">
    <section><h2>Next meeting</h2><slot></slot></section>
  </template>
  <x-time datetime="2027-01-15T17:00Z"></x-time>
</x-card>
```

The two kinds of element are rendered differently:

- **Shadow DOM elements** are rendered in full. In the browser, the element
  hydrates the HTML from the server, so focus and text typed into inputs are
  kept. Closed shadow roots are the exception: they are rendered again.
- **Light DOM elements** only print their tag and children. Their own content
  appears when the element is defined in the browser. Use shadow DOM for content
  which search engines or readers without JavaScript need.

Attributes come from the props passed to the element. Attributes which the
element sets on itself during a server render are not printed.

### Code which runs on the server

Element classes can be imported and rendered without a DOM. Attributes, `id`,
`className`, `dataset` and events work on the server, but anything which needs a
document throws an error, including `querySelector()`, `style` and `focus()`. Use
those in event listeners, or check `this.isConnected` first, which is always
`false` on the server. Callbacks passed to `ctx.schedule()` and `ctx.after()` run
on the server too, so they need the same check.

`customElements` doesn't exist on the server either, so use `?.` in modules which
both sides import:

```js
globalThis.customElements?.define("x-time", XTimeElement);
```

In the browser, load these modules with `<script type="module">`, so that they
run after the page is parsed.

### Props which are not in the HTML

A prop declared as `null` has no attribute, so the browser can't read its value
from the HTML. If the element is defined before the page sets the prop, it
renders without the prop, and then again with it. The final result is correct,
but the HTML from the server is replaced, along with any focus or typed text in
it.

To keep the HTML from the server, pass the prop with the `prop:` prefix, and
define the element after you hydrate the page:

```jsx
function App() {
  return <x-marquee prop:items={["one", "two"]} />;
}

renderer.hydrate(<App />, document.body);
customElements.define("x-marquee", XMarqueeElement);
```

The prefix is needed because the element isn't defined yet. Without it, Crank
can't tell that `items` is a property, and sets an attribute instead.

If one element renders another, define the outer element first.
