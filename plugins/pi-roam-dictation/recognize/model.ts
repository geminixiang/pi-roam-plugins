import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const SHA256 = "37d2574613cc92c38e54cca156fab132e83fa10ce79c32e6fbe393f4b52912d9";
const SIZE = 1_080_732_091;
const ADDRESS =
	"https://huggingface.co/shdennlin/breeze-asr-25-ggml/resolve/36c726093efe1760d1dd39c3cfe8b6a7282437d1/ggml-breeze-asr-25-q5_k.bin";

export const modelPath = (dataDir: string) => path.join(dataDir, "geminixiang.dictation", "breeze-asr-25-q5_k.bin");

export async function hasModel(dataDir: string): Promise<boolean> {
	const found = await stat(modelPath(dataDir)).catch(() => undefined);
	return found?.size === SIZE;
}

export async function downloadModel(
	dataDir: string,
	onPercent: (percent: number) => void,
	signal: AbortSignal | undefined,
): Promise<void> {
	const file = modelPath(dataDir);
	const partial = `${file}.partial`;
	await mkdir(path.dirname(file), { recursive: true });
	const hash = createHash("sha256");
	let got = 0;
	const counted = new Transform({
		transform(chunk: Buffer, _encoding, done) {
			hash.update(chunk);
			got += chunk.length;
			onPercent(Math.floor((got / SIZE) * 100));
			done(null, chunk);
		},
	});
	try {
		const answer = await fetch(ADDRESS, signal === undefined ? {} : { signal });
		if (!answer.ok || answer.body === null) throw new Error(`the model's address answered ${answer.status}`);
		await pipeline(Readable.from(answer.body), counted, createWriteStream(partial));
		if (hash.digest("hex") !== SHA256) throw new Error("the downloaded model is not the expected one");
		await rename(partial, file);
	} finally {
		await rm(partial, { force: true });
	}
}
