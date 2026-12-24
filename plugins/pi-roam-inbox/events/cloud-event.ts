export type CloudEvent = {
	readonly specversion: "1.0";
	readonly source: string;
	readonly id: string;
	readonly type: string;
	readonly subject?: string;
	readonly time?: string;
	readonly data?: unknown;
	readonly [extension: string]: unknown;
};

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";
const isOptionalText = (value: unknown) => value === undefined || typeof value === "string";

export const isCloudEvent = (value: unknown): value is CloudEvent =>
	isRecord(value) &&
	value.specversion === "1.0" &&
	isName(value.source) &&
	isName(value.id) &&
	isName(value.type) &&
	isOptionalText(value.subject) &&
	isOptionalText(value.time);
