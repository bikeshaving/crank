# @b9g/crank-hot

Hot reloading for [Crank](https://crank.js.org) components. Save a file, and
the page takes the edit without loading again.

```tsx
function* Counter(this: Context, {label}: {label: string}) {
	let count = 0;
	const onclick = () => this.refresh(() => count++);

	for ({label} of this) {
		// Edit anything in here, and `count` is still what it was.
		yield <button onclick={onclick}>{label}: {count}</button>;
	}
}
```

It is experimental, and it is for development only. An app's own code does
not change to use it.

## What an edit does

| The edit | What happens |
| --- | --- |
| Inside the props loop of a generator component | The component keeps its variables, its children, its DOM nodes, focus and what was typed, and renders the new code. |
| A function component | It renders the new code, and everything under it is kept. |
| Anywhere else in a generator component | That component starts again. Nothing above it or beside it does. |
| A helper or a constant | It is used from the next render. A component which used it outside its loop starts again. |
| Code which throws | The error is logged, and the page shows what it showed until the next edit. |

## Installing

```
npm install --save-dev @b9g/crank-hot typescript
```

It needs `@b9g/crank` 0.7 or later, and TypeScript 5 or later. TypeScript's
compiler is how a module is read, whether the module is TypeScript or
JavaScript.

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

The build has to be a bundle in the `esm` format with an `outdir`, served by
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

### Another development server

A server which has `import.meta.hot` can call the transform itself. This is
all the plugins for Vite and Bun do.

```ts
import {transform} from "@b9g/crank-hot/transform";

const {code, map} = transform(source, {id: "src/counter.tsx"});
```

The code which comes back is in the language the source was in, so the
transform goes before whatever compiles TypeScript and JSX. The only other
option is `runtime`, the specifier which the code imports the runtime from,
which is `"@b9g/crank-hot/runtime"` unless it is given.

Webpack and Rspack are not supported.

## Writing components for it

Nothing has to be written differently, and these are the rules which decide
what an edit does.

**A component** is a function at the top level of a module, with a
capitalized name or as the default export, which does at least one of these:

- uses `this`
- loops over its second parameter: `for (props of ctx)`
- makes elements, with JSX or with a `jsx` or `html` template

A capitalized function which does none of them, such as a `Range(3)` which
yields numbers, is an ordinary function. So is what a call returns:
`const Fancy = withTheme(Card)` is evaluated again with its module, like any
other const.

**The loop** of a generator component is the loop over its context:
`for (props of this)`, or the same loop over its second parameter. Edits
inside it keep the component. A component which renders in some other loop,
such as `while (true)`, works, and starts again with every edit to it.

**A module which exports only components** is replaced on its own. An edit
to any other module also evaluates the modules which import it.

**The code outside the loop ran once**, with what its module had then, and
kept what it made. So a component also starts again when something that code
used is no longer what it was:

- A function of the same module which was edited, or which calls one which
  was.
- A const, a class, an import or a global which is a different value.
- A variable of the module declared with `let`, and a module loaded with
  `import()`. These always count as different, so a component which uses
  either outside its loop starts again with every edit to its module.

When a component starts again, `this.cleanup()` runs, as it does for any
unmount.

## Limits

- **Only the page is reloaded.** Nothing here reloads a server. An app which
  a server renders with the same components takes edits in the page only.
- **A component with no elements of its own is not seen as one.** A function
  component which only returns its children, or a string, still renders. An
  edit to its module starts what it renders again.
- **Classes are new with every edit.** Every evaluation of a module makes a
  new class, with static fields of its own. A component which uses a class
  of its module outside its loop starts again with every edit to that
  module. With esbuild, a class is kept while its source is the same.
- **So are functions.** A function whose source is the same is still a new
  function. When a component uses one as a value both outside its loop and
  inside it, as with `listeners.add(onTick)` and `listeners.has(onTick)`,
  the component starts again with every edit to its module. Two different
  components which share a function that way are not noticed.
- **A component which is also called as a function.** If code outside a loop
  calls a component of another module by hand, and that module exports only
  components, an edit to the component does not start the caller again.
- **Properties are not followed.** If code outside a loop read
  `config.limit` and kept it, assigning to the property later is not
  noticed. Bindings, globals and properties of the global object are.
- **What a component gave away is still there.** A listener on the window
  which a component did not remove in a cleanup is still there after the
  component starts again.
- **State which a view sets up for itself.** A view which starts a timer the
  first time it runs, and keeps it in a variable of the component, keeps
  the timer and the old callback through an edit.
- **Some loops cannot be separated**, and any edit to their component starts
  it again: a loop which is left through a label outside it, and a loop
  inside a block when the code after the loop cannot be moved onto one line.
- **In a debugger**, a variable of the component reads as `__locals.n`
  inside its loop. Lines are the lines of the source, with one exception
  under [What a component becomes](#what-a-component-becomes).
- **With Vite**, JSX compiled for React's development mode has props which
  Crank would render, so the plugin turns that mode off unless the app's
  configuration sets it.

## Trying it

`todomvc/` is TodoMVC with the configuration for each development server.

```
bun install
bun run build             # Crank itself, in the root of the repository
cd packages/crank-hot
bun run build
bun run todomvc:vite      # or todomvc:bun, or todomvc:esbuild
```

It is at http://localhost:8000/, or at `PORT`. Add some todos and type in
the field. Then edit the JSX in `todomvc/src/todo-item.tsx`: the todos and
what was typed are still there. Then edit the code above the loop in
`todomvc/src/app.tsx`: the app starts again, without the page loading.

## How it works

The body of a component's loop runs once per render and keeps nothing
between renders. Everything else in the component runs once and holds the
state. So the body can be replaced between two renders, and nothing else
can.

**The transform** (`src/compile.ts`) turns the body of each loop into a
generator function declared inside the component, and registers each
component with the runtime. The body used the variables of the component, so
each use of one is rewritten to go through an object which the loop hands
over: `n` becomes `__locals.n`. TypeScript's binder says what each name
refers to, so the transform has no rules of its own about scope
(`src/rewrite.ts`).

**The runtime** (`src/runtime.js`) gives each component a wrapper, which is
the function the rest of the app sees, so nothing ever holds an old version.
Each version of a component comes with a hash of everything outside its
loop, and a function which returns the values that code uses. When both are
what they were, the instances carry on and run the newest body. Otherwise
the wrapper renders the new version as a different component, and Crank
unmounts the old one.

**The plugins** for Vite and Bun (`src/vite.ts`, `src/bun.ts`) run the
transform, and a module which exports only components accepts its own
replacement through `import.meta.hot`. esbuild has no module replacement, so
its plugin (`src/esbuild.ts`) has the page evaluate each new bundle
alongside the ones before it. Every module runs again, so `src/graph.ts`
gives each top-level binding of the app a hash of its source and of
everything it refers to, and a binding whose hash is the same keeps its
value.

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

The transform only adds to lines and to the end of a module, so every line
is on the line it was written on. On each pass, the loop asks the runtime
for the newest view and hands it an object with a getter and a setter for
each variable in scope.

A function declaration exists from the start of the function it is in. So
when the runtime takes up a new version of a component, it calls the
component once: the first statement returns `__hotView`, and nothing else of
the component runs. The parameters do run for that call, so the component is
called with a value which can be read from and destructured without
throwing, and which is never `undefined`, so that defaults are not
evaluated.

A loop inside a `try` statement is common, and a function declared in the
`try` block could not be reached by that first statement. So the transform
ends the `try` after the loop and starts it again after the view, and
whatever was thrown is thrown again into the `catch` and `finally` clauses
as they were written:

```tsx
try {
	for ({} of this) { … } } catch (__hotCaught) { __hotThrew = true; __hotError = __hotCaught; } function* __hotView(__locals) {
		yield <p>{__locals.n}</p>;
	} try { if (__hotThrew) throw __hotError;
} finally {
	cleanup();
}
```

Two things differ from the source. A debugger which stops on uncaught errors
stops where the error is thrown again. And the value passed to the
generator's `return()` is not what it returns.

A loop inside any other block has its view after the whole component. The
code which came after the loop is moved up to the line the loop starts on,
so the lines of that code are wrong in a debugger. This is the exception
mentioned under Limits.

### Source maps

Because lines do not move, whatever compiles the module afterwards writes a
source map which is right about lines without being given one. This matters
with Bun, whose development server does not read the source map of a plugin.
For servers which do read one, the transform returns a map with a mapping
for every word of the source, so columns are right too, and `__locals.n`
maps to `n`.

## Working on it

```
bun run test          # the transform and the runtime, against the HTML renderer
bun run test:e2e      # a browser against each development server, and TodoMVC
bun run dev           # the example which the browser tests use, with Bun
bun run build         # dist/
```

- `test/battery/` has one case per kind of edit, each with modules and a
  root of its own. The files are named for what they cover: `views`,
  `setup`, `inputs`, `functions`, `kinds`, `identity`, `crank`, `transform`,
  `maps` and `bundle`.
- `test/battery/rewrite.test.tsx` holds views and `try` statements which are
  hard to rewrite correctly, with what each should render as a snapshot. The
  snapshots were recorded from an earlier way of running a view, since
  removed, which evaluated the body inside `with` blocks so that the engine
  itself resolved every name. They are the reference. If one fails, fix the
  transform, and do not record the snapshot again.
- `e2e/` runs the example with each of the three servers in Chromium,
  Firefox and WebKit: a page which renders, a page which hydrates, and a
  page with a component for each thing a full reload would lose, such as
  text in a form, the position of a scroller and keyed children.
- `e2e/todomvc.e2e.ts` starts TodoMVC with each server from the built
  package, the way an app would use it.
- `e2e/debug.ts` uses the protocol of Chrome's developer tools to check that
  an error names the line of the source it came from, and that a breakpoint
  on a line of the source stops there, before and after an edit. It runs in
  Chromium only.
