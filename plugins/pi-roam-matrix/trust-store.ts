import { matchesPolicy } from "./slack-bridge.ts";
import type { Self } from "@earendil-works/pi-roam/v1";
import { grants, verified, matrixServices, type Grant } from "./grants-server.ts";
import { key } from "./routing.ts";
import { allowlist, trusted, virtual } from "./scope.ts";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import {
	arr,
	bool,
	contribute,
	method,
	nul,
	obj,
	sleep,
	str,
	union,
	type Context,
	type FacetHost,
	type PiRoamPrincipal,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { matrix } from "./plugin.ts";
import { login } from "./grants-server.ts";
import { discover, type Policy } from "./trust.ts";
const snapshot = obj({ account: str(), name: str(), rooms: arr(obj({ id: str(), label: str(), dm: bool() })) });
export type Trusted = Static<typeof snapshot>;
export const Trust = matrix.local("trust", {
	version: 1,
	params: {},
	members: { snapshot: method(obj({}), union([snapshot, nul()])) },
});
export async function policy(path: string): Promise<Policy | null> {
	const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch((e: NodeJS.ErrnoException) => {
		if (e.code !== "ENOENT") throw e;
		return null;
	});
	if (!file) return null;
	try {
		const stat = await file.stat();
		if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
			throw Error("Use private Matrix settings");
		const p: Policy = JSON.parse(await file.readFile("utf8"));
		if (!matchesPolicy(p) || !/^[-a-z0-9_]+$/.test(p.name)) throw Error("Invalid Matrix settings");
		return p;
	} finally {
		await file.close();
	}
}
export function trustKey(account: string, config: Policy) {
	return config.generation
		? key(account, config.login, config.name, config.generation)
		: key(account, config.login, config.name);
}
export function serveTrust(host: FacetHost<PiRoamPrincipal>) {
	host.serve(
		Trust,
		(_, self) => {
			const runtime = self.registry(ServerRuntime),
				things = self.get(Things, {}),
				current = login(self);
			let cached: { key: string; until: number; value: Trusted } | undefined;
			let pending: Promise<Trusted> | undefined;
			async function get(ctx: Context) {
				const config = await policy(join(runtime.value.dataDir, "matrix-trust.json"));
				if (!config) {
					cached = undefined;
					return null;
				}
				const auth = await current(await things.owner({}, ctx), ctx);
				const scope = trustKey(auth.account, config);
				if (cached?.key === scope && cached.until > Date.now()) return cached.value;
				if (pending) {
					await pending;
					return get(ctx);
				}
				pending = discover(auth, config).then(({ rooms, name }) => ({ account: scope, name, rooms }));
				try {
					const value = await pending;
					const latest = await policy(join(runtime.value.dataDir, "matrix-trust.json"));
					if (!latest || trustKey(auth.account, latest) !== scope) throw Error("Matrix workspace access changed");
					cached = { key: scope, until: Date.now() + 30000, value };
					return value;
				} finally {
					pending = undefined;
				}
			}
			self.onLive(async (ctx) => {
				for (;;) {
					try {
						await get(ctx);
					} catch {
						ctx.abortSignal?.throwIfAborted();
					}
					await sleep(30000, ctx);
				}
			});
			return { snapshot: (_args, ctx) => get(ctx) };
		},
		{ untraced: true },
	);
	contribute(host, matrix.id("watch-trusted"), (self) => {
		self.get(Trust, {});
	});
}
export function trustedGrants(self: Pick<Self<PiRoamPrincipal>, "get">) {
	const manual = grants(self);
	const trust = self.get(Trust, {}),
		things = self.get(Things, {}),
		current = login(self);
	async function list(ctx: Context, sessions: string[] = []) {
		const prior = await manual.list(ctx);
		const t = await trust.snapshot({}, ctx);
		if (!t) return prior;
		return [...prior, ...Array.from(new Set(sessions)).flatMap((session) => allowlist(t, session))];
	}
	return {
		list,
		async reader(g: Grant, rooms: string[], ctx: Context) {
			if (!trusted(g.id)) return manual.reader(g, rooms, ctx);
			const t = await trust.snapshot({}, ctx);
			if (!t || t.account !== g.account || !rooms.length) throw Error("Trust disabled");
			const permits = allowlist(t, g.session);
			if (
				!permits.some((p) => p.id === g.id && p.room === g.room) ||
				!rooms.every((room) => permits.some((p) => !virtual(p.room) && p.room === room))
			)
				throw Error("Unknown trusted room");
			const auth = await current(await things.owner({}, ctx), ctx);
			if ((await trust.snapshot({}, ctx))?.account !== t.account) throw Error("Matrix login changed");
			return verified(matrixServices, auth, g.session, rooms);
		},
	};
}
