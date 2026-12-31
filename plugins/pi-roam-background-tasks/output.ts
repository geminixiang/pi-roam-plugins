import { createHash } from "node:crypto";

const capacity = 64 * 1024;

export class TaskLog {
	private bytes = Buffer.alloc(0);
	private offset = 0;
	append(chunk: Uint8Array, offset: number) {
		if (offset !== this.offset + this.bytes.length) {
			this.bytes = Buffer.alloc(0);
			this.offset = offset;
		}
		const discard = Math.max(this.bytes.length + chunk.length - capacity, 0);
		this.bytes = Buffer.concat([
			this.bytes.subarray(discard),
			chunk.subarray(Math.max(discard - this.bytes.length, 0)),
		]);
		this.offset += discard;
	}
	snapshot() {
		let start = 0;
		while (start < this.bytes.length && ((this.bytes[start] ?? 0) & 192) === 128) start++;
		return { skipped: this.offset + start, output: this.bytes.subarray(start).toString("utf8") };
	}
}

export function tail(log: { skipped: number; output: string }, lines?: number) {
	const rows = log.output.split("\n");
	const omit = lines === undefined ? 0 : Math.max(0, rows.length - lines - Number(log.output.endsWith("\n")));
	const missed = log.skipped + Buffer.byteLength(rows.slice(0, omit).join("\n")) + Number(omit > 0);
	return (missed ? `[${missed} earlier bytes omitted]\n` : "") + rows.slice(omit).join("\n");
}

export function changedLog(output: string, known?: string) {
	const version = createHash("sha256").update(output).digest("hex");
	return version === known ? null : { version, output };
}
