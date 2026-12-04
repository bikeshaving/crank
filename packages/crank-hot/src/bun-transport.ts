import {execFileSync, spawn} from "node:child_process";
import type {ChildProcess} from "node:child_process";
import {
	closeSync,
	mkdtempSync,
	openSync,
	readSync,
	rmSync,
	writeSync,
} from "node:fs";
import {createRequire} from "node:module";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

// SPIKE ONLY. The transport which typescript/sync spawns its process with
// reads and writes the pipes of the process synchronously through
// `child.stdout._handle.fd`, which Bun does not have, so `new API()` throws
// in Bun. This is a transport over two named pipes which speaks the same
// protocol: [type, method, payload] as a MessagePack array of three, with
// the method and payload as binary. The protocol is not versioned or
// public, so this is not something to ship.

const REQUEST = 1;
const RESPONSE = 4;
const ERROR = 5;

function getExecutable(): string {
	const require = createRequire(
		fileURLToPath(import.meta.resolve("typescript/package.json")),
	);
	const name = `@typescript/typescript-${process.platform}-${process.arch}`;
	return join(dirname(require.resolve(`${name}/package.json`)), "lib", "tsc");
}

function binHeader(length: number): Buffer {
	const header = Buffer.alloc(5);
	header[0] = 0xc6;
	header.writeUInt32BE(length, 1);
	return header;
}

export class BunTransport {
	lastBytesSent = 0;
	lastBytesReceived = 0;
	child: ChildProcess;
	input: number;
	output: number;
	constructor() {
		const dir = mkdtempSync(join(tmpdir(), "crank-hot-"));
		execFileSync("mkfifo", [join(dir, "in"), join(dir, "out")]);
		// Opened for reading and writing first, so that opening does not wait
		// for the other end. The process gets ends of its own, so that its
		// input ends when this process does.
		this.input = openSync(join(dir, "in"), "r+");
		this.output = openSync(join(dir, "out"), "r+");
		const stdin = openSync(join(dir, "in"), "r");
		const stdout = openSync(join(dir, "out"), "w");
		rmSync(dir, {recursive: true});
		this.child = spawn(
			getExecutable(),
			[
				"--api",
				"--cwd",
				process.cwd(),
				`--useCaseSensitiveFileNames=${process.platform === "linux"}`,
			],
			{stdio: [stdin, stdout, "inherit"]},
		);
		closeSync(stdin);
		closeSync(stdout);
		this.child.unref();
		process.on("exit", () => this.child.kill());
	}

	read(length: number): Buffer {
		const buffer = Buffer.allocUnsafeSlow(length);
		for (let pos = 0; pos < length; ) {
			pos += readSync(this.output, buffer, pos, length - pos, null);
		}

		return buffer;
	}

	readBin(): Buffer {
		const marker = this.read(1)[0];
		const length =
			marker === 0xc4
				? this.read(1)[0]
				: marker === 0xc5
					? this.read(2).readUInt16BE(0)
					: this.read(4).readUInt32BE(0);
		return length ? this.read(length) : Buffer.alloc(0);
	}

	requestBinarySync(method: string, payload: Uint8Array): Uint8Array {
		const name = Buffer.from(method);
		const message = Buffer.concat([
			Buffer.from([0x93, REQUEST]),
			binHeader(name.length),
			name,
			binHeader(payload.length),
			payload,
		]);
		for (let pos = 0; pos < message.length; ) {
			pos += writeSync(this.input, message, pos);
		}

		const type = this.read(2)[1];
		this.readBin();
		const result = this.readBin();
		if (type === ERROR) {
			throw new Error(result.toString());
		} else if (type !== RESPONSE) {
			throw new Error(`Unexpected message from TypeScript: ${type}`);
		}

		return result;
	}

	requestSync(method: string, payload: string): string {
		return this.requestBinarySync(method, Buffer.from(payload)).toString();
	}

	close(): void {
		this.child.kill();
	}
}
