import {
	arr,
	checkValue,
	type Context,
	type FacetHost,
	method,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type Reference,
	type Self,
	str,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import { OneThing, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { companionPlugin } from "../plugin.ts";
import { models, type Vendor } from "./types.ts";

const Account = companionPlugin.thing("voice-account", {
	version: 1,
	seed: { name: "Companion Voice", input: {} },
	input: obj({}),
	ticks: {},
});
const vendors = Object.keys(models) as Vendor[];
const VendorName = oneOf(...vendors);
const credential = obj({ key: str(), workspace: str() });
const tokens = companionPlugin.table("voice-tokens", {
	version: 1,
	columns: { vendor: str(), token: str() },
	key: ["vendor"],
});
const Vault = companionPlugin.local("voice-vault", {
	version: 1,
	params: {},
	members: {
		status: method(obj({}), arr(VendorName)),
		save: method(obj({ vendor: VendorName, key: str(), workspace: str() })),
		read: method(obj({ vendor: VendorName }), credential),
	},
});

export function voiceKeys(self: Pick<Self<PiRoamPrincipal>, "get">) {
	const vault = self.get(Vault, {});
	return {
		status: (ctx: Context) => vault.status({}, ctx),
		async save(vendor: Vendor, key: string, workspace: string, ctx: Context) {
			await vault.save({ vendor, key, workspace }, ctx);
		},
		read: (vendor: Vendor, ctx: Context) => vault.read({ vendor }, ctx),
	};
}

type Index = {
	list(ctx: Context): Promise<Map<string, string>>;
	set(vendor: Vendor, token: string | undefined, ctx: Context): Promise<void>;
};

export function keyStore(
	secrets: Reference<typeof Secrets>,
	index: Index,
	account: (ctx: Context) => Promise<ThingId>,
) {
	let tail = Promise.resolve();
	function serialize(change: () => Promise<void>) {
		const run = tail.then(change);
		tail = run.catch(() => {});
		return run;
	}
	async function save(vendor: Vendor, key: string, workspace: string, ctx: Context) {
		const thing = await account(ctx);
		const token = (await index.list(ctx)).get(vendor);
		if (!key) {
			if (!token) return;
			await index.set(vendor, undefined, ctx);
			await secrets.remove({ thing, token }, ctx);
			return;
		}
		const value = new TextEncoder().encode(JSON.stringify({ key, workspace: vendor === "qwen" ? workspace : "" }));
		try {
			if (token) await secrets.replace({ thing, token, value }, ctx);
			else await index.set(vendor, await secrets.put({ thing, value }, ctx), ctx);
		} finally {
			value.fill(0);
		}
	}
	return {
		recover(ctx: Context) {
			return serialize(async () => {
				const thing = await account(ctx);
				await secrets.keepOnly({ thing, tokens: [...(await index.list(ctx)).values()] }, ctx);
			});
		},
		async status(ctx: Context) {
			const current = await index.list(ctx);
			return vendors.filter((name) => current.has(name));
		},
		save(vendor: Vendor, key: string, workspace: string, ctx: Context) {
			return serialize(() => save(vendor, key.trim(), workspace.trim(), ctx));
		},
		async read(vendor: Vendor, ctx: Context) {
			const token = (await index.list(ctx)).get(vendor);
			if (!token) throw new Error("Voice API key not configured");
			return withSecret(
				secrets,
				{ thing: await account(ctx), token },
				(bytes) => {
					try {
						const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
						if (!checkValue(credential, value)) return value as { key: string; workspace: string };
					} catch {}
					throw new Error("Invalid voice credential");
				},
				ctx,
			);
		},
	};
}

export function serveVoiceKeys(host: FacetHost<PiRoamPrincipal>) {
	thingServer(host, Account, { implement: () => ({}) });
	host.serve(
		Vault,
		(_params, self) => {
			const table = self.table(tokens);
			const account = self.get(OneThing, { kind: Account.name });
			const store = keyStore(
				self.get(Secrets, {}),
				{
					list: (ctx) =>
						self.tx(async (tx) => {
							const result = new Map<string, string>();
							for await (const row of tx.rows(table, query(tokens))) result.set(row.vendor, row.token);
							return result;
						}, ctx),
					set: (vendor, token, ctx) =>
						self.tx((tx) => {
							if (token) tx.put(table, { vendor, token });
							else tx.delete(table, { vendor });
						}, ctx),
				},
				(ctx) => until(account.thing, (id) => id !== "", ctx),
			);
			self.open(
				(ctx) => store.recover(ctx),
				() => {},
			);
			return {
				status: (_, ctx) => store.status(ctx),
				save: async ({ vendor, key, workspace }, ctx) => {
					await store.save(vendor, key, workspace, ctx);
					return null;
				},
				read: ({ vendor }, ctx) => store.read(vendor, ctx),
			};
		},
		{ untraced: true },
	);
}
