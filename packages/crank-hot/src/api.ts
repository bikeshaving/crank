import {API} from "typescript/sync";
import {BunTransport} from "./bun-transport.ts";

let api: API | undefined;

/**
 * Returns the TypeScript compiler, which runs in a process of its own. The
 * process is started the first time it is needed, is shared by every module,
 * and is killed when this process exits.
 */
export function getAPI(): API {
	return (api ||= new API(
		process.versions.bun ? {transport: new BunTransport()} : {},
	));
}
