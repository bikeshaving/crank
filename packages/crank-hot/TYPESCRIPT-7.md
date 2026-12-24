# Porting crank-hot to TypeScript 7

This branch is a spike from 4 December 2026. It is not meant to be merged.
It ports the transform from the TypeScript 5 and 6 compiler API to the API in
`typescript@7.1.1-rc`, to find out how hard the real port will be.

## Why a port is needed

From 7.0, `import ts from "typescript"` gives only `version` and
`versionMajorMinor`. `createSourceFile`, `forEachChild`, `transpileModule`
and `createProgram` are gone. The released package requires TypeScript 5 or
6 for this reason.

## What the spike found

The port is small. With it, the 210 unit tests pass and the 77 snapshots of
`test/battery/__snapshots__/rewrite.test.tsx.snap` match byte for byte, with
no change to the tests, the runtime or the public API.

- **Parsing and walking** come from `typescript/ast`. `forEachChild` is a
  method of a node. `isClassLike` is `isClassLikeDeclaration`,
  `ImportClause.isTypeOnly` is `phaseModifier === SyntaxKind.TypeKeyword`,
  and `IterationStatement` is `isIterationStatement(node, false)`.
- **Which declaration a name refers to** comes from a snapshot with a
  one-file program on an in-memory file system (`createFileSystem` from
  `typescript/fs`). `getSymbolAtLocation` and
  `getShorthandAssignmentValueSymbol` behave as before. The declarations of
  a symbol are handles, and `handle.resolve()` returns the same node as the
  tree does.
- **`transpileModule`** is a method of the API object. Its output always
  starts with `"use strict";`, which changes the value of a signature hash
  and not whether two signatures are equal.
- **A hole in an array pattern** (`[, a]`) is a `BindingElement` with no
  `name`, not an `OmittedExpression`. The transform threw on one until this
  was handled. No test covers it; the real port should add one.
- A transform takes about 1 ms either way. The module loads in 30 to 45 ms,
  against 160 to 220 ms.

## What blocks it

`typescript/sync` cannot start under Bun. On POSIX, its `SyncRpcChannel`
reads `child.stdout._handle.fd`, and the piped streams of a child process
have no `_handle` in Bun 1.4.4. The `/bun` plugin and `bun test` cannot use
it.

- https://github.com/microsoft/TypeScript/issues/64387
- https://github.com/oven-sh/bun/issues/39747

TypeScript 7.1 has no parser which runs in the process, `typescript/wasm` is
published without its `.wasm` file, and the sync client does not support
sockets. The async API would make `transform` async.

`src/bun-transport.ts` is how the tests run under Bun here. It speaks the
message format of `tsc --api` over two named pipes. TypeScript calls that
format unversioned, so the file must not ship.

Checked again on 24 December 2026 with `typescript@7.1.2` and Bun 1.5.0: the
tests and snapshots still pass with the transport, and without it Bun still
fails. Node 26 is fine. Two pull requests to Bun which would fix it are open
and not reviewed: https://github.com/oven-sh/bun/pull/50325 and
https://github.com/oven-sh/bun/pull/51113

## Not checked

- The Vite and esbuild plugins in a development server under Node. The e2e
  suites were not run.
- Windows and Linux.
- Versions of Node before 22.3 and 20.16, which lack
  `process.getBuiltinModule`.
- The memory of the `tsc --api` process over a long session.

## When to come back

When either issue above is fixed, delete `src/bun-transport.ts`, run the
tests under Bun, and run the e2e suites. A parser which is not TypeScript
and runs in the process would avoid the child process altogether, and has
not been tried.
