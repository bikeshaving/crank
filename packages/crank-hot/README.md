# @b9g/crank-hot

Hot reloading for [Crank](https://crank.js.org) components. When you save a
file, the page updates without reloading, and components keep their state
where they can.

```tsx
function* Counter(this: Context, {label}: {label: string}) {
	let count = 0;
	const onclick = () => this.refresh(() => count++);

	for ({label} of this) {
		// Edit anything in this loop and `count` keeps its value.
		yield <button onclick={onclick}>{label}: {count}</button>;
	}
}
```

This package is experimental and for development only. You don't change
your app's code to use it.

## What an edit does

In this README, a component **restarts** when it is unmounted and mounted
again from scratch: its state is lost and its cleanups run. The page itself
never reloads.

| You edit | Result |
| --- | --- |
| The body of a generator component's props loop | The component re-renders with the new code. Its variables, child components, DOM nodes, focus and input values are all kept. |
| A function component | It re-renders with the new code. Its child components keep their state. |
| Any other part of a generator component | That component restarts. Its parent and siblings are not affected. |
| A helper function or a constant | The next render uses the new one. Components that used it outside their props loop restart. |
| Code that throws when it renders | The error is logged once and the page keeps showing the last successful render. Every later render tries the new code again. |

## Installing

```
npm install --save-dev @b9g/crank-hot typescript@6
```

Requires `@b9g/crank` 0.7 or later, and TypeScript 5 or 6. TypeScript is
required even for JavaScript projects, because the transform uses its
parser. TypeScript 7 does not work yet, because it no longer has the parser
which the transform calls.

### Vite

```ts
// vite.config.ts
import crankHot from "@b9g/crank-hot/vite";

export default {plugins: [crankHot()]};
```

### Bun

```toml
# bunfig.toml
[serve.static]
plugins = ["@b9g/crank-hot/bun"]
```

### esbuild

The build must be a bundle in `esm` format with an `outdir`, served by
esbuild's own server.

```ts
import * as esbuild from "esbuild";
import crankHot from "@b9g/crank-hot/esbuild";

const ctx = await esbuild.context({
	entryPoints: ["src/main.tsx"],
	bundle: true,
	format: "esm",
	outdir: "dist",
	plugins: [crankHot()],
});
await ctx.watch();
await ctx.serve({servedir: "dist"});
```

### Other development servers

Any server that supports `import.meta.hot` can call the transform directly.
The Vite and Bun plugins do nothing more than this.

```ts
import {transform} from "@b9g/crank-hot/transform";

const {code, map} = transform(source, {id: "src/counter.tsx"});
```

The transform does not compile anything: TypeScript and JSX in the source
are still TypeScript and JSX in `code`. Run it before the step that compiles
them.

There is one optional setting, `runtime`. It is the module specifier that
the output imports the runtime from, and it defaults to
`"@b9g/crank-hot/runtime"`.

Webpack and Rspack are not supported.

## How your code is treated

You don't need to write components differently. These rules explain why a
given edit keeps state or restarts a component.

### What counts as a component

A component is a top-level function that has a capitalized name, or is the
default export, and does at least one of these:

- uses `this`
- loops over its second parameter, as in `for (props of ctx)`
- creates elements, with JSX or with a `jsx` or `html` tagged template

A capitalized function that does none of these is treated as an ordinary
function. An example is a `Range(3)` generator that yields numbers.

The result of a function call is not a component either. With
`const Fancy = withTheme(Card)`, `Fancy` is created again each time its
module is re-evaluated, so anything rendered through it restarts.

### Which code keeps state when edited

In a generator component, only the body of the props loop can be edited
without a restart. The props loop is `for (props of this)`, or the same loop
over the component's second parameter.

A component that renders in a different loop, such as `while (true)`, still
works. Any edit to it restarts it.

### Which modules are re-evaluated

A module that exports only components is swapped by itself when you edit it.

When you edit any other module, the modules that import it are re-evaluated
too.

### When code outside the props loop causes a restart

The code outside the props loop runs once, when the component mounts. Any
value it read at that time stays in the component's variables. If one of
those values has since been replaced, the component would be holding a stale
copy, so it restarts instead.

A component restarts when the code outside its props loop uses any of these:

- A function in the same module that you edited, or that calls a function
  you edited.
- A `const`, class, import or global that now holds a different value.
- A module-level `let` variable, or a dynamic `import()`. Neither can be
  compared, so they always count as changed, and the component restarts on
  every edit to its module.

## Limits

- **Server code is not reloaded.** Only the page updates. If a server also
  renders your components, it keeps rendering the old version until you
  restart it.
- **A function component that creates no elements is not detected.** For
  example, one that only returns its children or a string. It still renders
  correctly, but editing its module restarts the components it renders.
- **Using a module-level class outside the props loop.** Every time a module
  is re-evaluated, its classes are new objects with fresh static fields. A
  component that uses one outside its props loop restarts on every edit to
  that module. The esbuild plugin is the exception: it keeps a class whose
  source has not changed.
- **Using a module-level function as a value in both places.** A function is
  also a new object after every re-evaluation, even if its source is
  unchanged. If a component passes or stores the function outside its props
  loop and also refers to it inside the loop, for example
  `listeners.add(onTick)` and `listeners.has(onTick)`, the component
  restarts on every edit to its module. Calling the function in both places
  does not cause this. The same pattern split across two different
  components is not detected, and the two will disagree after an edit.
- **Calling an imported component as a plain function.** Suppose code
  outside a props loop calls a component directly, like `Row(props)` rather
  than `<Row />`, and `Row` is imported from a module that exports only
  components. Editing `Row` does not restart the caller, which keeps the old
  result.
- **Changes to object properties are not detected.** If code outside the
  props loop reads `config.limit`, and something later assigns to
  `config.limit`, the component does not restart. Only variables, imports,
  globals and properties of the global object are compared.
- **Side effects without a cleanup remain after a restart.** A restart runs
  the component's `this.cleanup()` callbacks, like any unmount. An event
  listener or timer that the component never removes is still active
  afterwards.
- **State created inside the props loop.** If the loop body starts a timer
  on its first pass and stores it in a component variable, that timer and
  its original callback survive later edits to the loop body.
- **Some props loops cannot be swapped.** Any edit to these components
  restarts them: a loop that is exited with a `break` or `continue` to a
  label outside it, and a loop nested inside a block when the code after the
  loop cannot be joined onto a single line, for example because it contains
  a multi-line template string.
- **Variable names in the debugger.** Inside a props loop, a component
  variable `n` appears as `__locals.n`. Line numbers match your source, with
  the exception described under
  [What a component becomes](#what-a-component-becomes).
- **Vite and React's development JSX.** JSX compiled in React's development
  mode adds props that Crank would render as attributes. The plugin turns
  that mode off unless your Vite configuration sets it explicitly.

## Trying it

`todomvc/` contains TodoMVC, configured for each development server.

```
bun install
bun run build             # builds Crank; run in the repository root
cd packages/crank-hot
bun run build
bun run todomvc:vite      # or todomvc:bun, or todomvc:esbuild
```

Open http://localhost:8000/ (set `PORT` to change it). Add some todos and
type something in the input. Then:

- Edit the JSX in `todomvc/src/todo-item.tsx`. The todos and the text you
  typed are still there.
- Edit the code above the loop in `todomvc/src/app.tsx`. The app restarts
  and the todos are gone, but the page does not reload.

## How it works

The body of a props loop runs once per render and keeps nothing between
renders. The rest of the component runs once and holds all the state. That
is why the loop body can be replaced between two renders and the rest
cannot.

**The transform** (`src/compile.ts`) moves the body of each props loop into
a separate generator function, called the view, declared inside the
component. It also registers each component with the runtime. The loop body
used the component's variables directly, so each reference is rewritten to
read from an object that the loop passes in: `n` becomes `__locals.n`. The
transform asks TypeScript's binder which declaration each name refers to, so
it has no scoping rules of its own (`src/rewrite.ts`).

**The runtime** (`src/runtime.js`) wraps each component in a function that
never changes. The rest of the app only ever holds this wrapper, so no code
is left pointing at an old version. Each version of a component is
registered with two things: a hash of its code outside the props loop, and a
function that returns the values that code uses. If both match the previous
version, existing instances stay mounted and call the new view on their next
render. If either differs, the wrapper renders the new version as a
different component, which makes Crank unmount the old instances.

**The Vite and Bun plugins** (`src/vite.ts`, `src/bun.ts`) run the
transform. A module that exports only components calls
`import.meta.hot.accept()`, so the server swaps it without touching its
importers.

**The esbuild plugin** (`src/esbuild.ts`) works differently, because esbuild
cannot swap a single module. The page loads each new bundle next to the
previous ones, which re-evaluates every module. To avoid recreating
everything, `src/graph.ts` hashes each top-level variable, function and
class together with everything it refers to. One whose hash is unchanged
keeps its previous value.

### What a component becomes

```tsx
export function* Counter({name}) { if (__hot.isExtracting()) return __hot.extract(__hotView); __hot.mount(key, this);
	let n = 0;
	for ({name} of this) { const __result = yield* __hot.view(key).call(this, {…}); … } function* __hotView(__locals) {
		const label = format(__locals.name, __locals.n);
		yield <button onclick={__locals.onclick}>{label}</button>;
	}
}
```

The transform only appends to existing lines and to the end of the module,
so every line of your code stays on its original line number. On each pass,
the loop gets the newest view from the runtime and calls it with an object
that has a getter and setter for each variable in scope.

To get the view out of a new version of a component, the runtime calls the
component once in a special mode. Function declarations are hoisted, so the
first statement can return `__hotView` before any other code in the
component runs. Parameter destructuring and defaults would still run during
that call, so the runtime passes a placeholder object. The placeholder can
be destructured to any depth without throwing, and it is never `undefined`,
so default values are not evaluated.

**Loops inside `try`.** A props loop is often wrapped in `try`/`finally`. A
function declared inside the `try` block would not be visible to the first
statement of the component. So the transform closes the `try` after the
loop, declares the view, and opens a second `try` for the rest. An error
from the first part is saved and rethrown in the second, so your `catch` and
`finally` clauses run as written:

```tsx
try {
	for ({} of this) { … } } catch (__hotCaught) { __hotThrew = true; __hotError = __hotCaught; } function* __hotView(__locals) {
		yield <p>{__locals.n}</p>;
	} try { if (__hotThrew) throw __hotError;
} finally {
	cleanup();
}
```

This changes two behaviors. A debugger set to pause on uncaught exceptions
pauses at the rethrow, not at the original `throw`. And if something calls
`return(value)` on the generator, that value is not what the generator
returns.

**Loops inside other blocks.** When the props loop is nested in any other
kind of block, the view is declared after the whole component. The code that
followed the loop is moved up onto the line where the loop starts, so the
debugger shows wrong line numbers for that code. This is the line-number
exception mentioned under Limits.

### Source maps

Because line numbers do not change, the tool that compiles the output
afterwards produces a source map with correct lines even if it ignores the
transform's own map. Bun's development server is such a tool: it does not
read source maps from plugins.

For tools that do read it, the transform returns a source map with a mapping
for every token, so columns are correct too. A rewritten reference such as
`__locals.n` maps back to `n`.

## Working on it

```
bun run test          # transform and runtime tests, using the HTML renderer
bun run test:e2e      # browser tests against each development server, plus TodoMVC
bun run dev           # serves the example used by the browser tests, with Bun
bun run build         # writes dist/
```

- `test/battery/` has one test per kind of edit. Each test gets its own
  modules and render root. The files are named for what they cover: `views`,
  `setup`, `inputs`, `functions`, `kinds`, `identity`, `crank`, `transform`,
  `maps` and `bundle`.
- `test/battery/rewrite.test.tsx` covers loop bodies and `try` statements
  that are hard to rewrite correctly. The expected output of each is stored
  as a snapshot. **Do not regenerate these snapshots to make a failing test
  pass; fix the transform.** They were recorded from an earlier
  implementation, since removed, that evaluated the loop body inside `with`
  blocks and so let the JavaScript engine resolve every name. That makes
  them a trustworthy reference for what the rewrite should produce.
- `e2e/` runs the example with each of the three servers in Chromium,
  Firefox and WebKit. It covers a page that renders on the client, a page
  that hydrates, and a page with one component for each kind of state a full
  reload would lose, such as form input, scroll position and keyed children.
- `e2e/todomvc.e2e.ts` starts TodoMVC with each server, importing the built
  package by name the way an app would.
- `e2e/debug.ts` uses the Chrome DevTools Protocol to check that an error
  reports its original line, and that a breakpoint set on a source line
  pauses there, both before and after an edit. It runs in Chromium only.
