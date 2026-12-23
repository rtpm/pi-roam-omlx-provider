import {
	type Ctx,
	type EpochMs,
	type FacetHost,
	type FacetSelf,
	invalid,
	type JsonValue,
	method,
	obj,
	opt,
	type PersonId,
	type PiRoamPrincipal,
	ThingId,
	unknown,
} from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	ModelId,
	ModelProviderInfo,
	ModelsRefreshedAt,
	PromptCache,
	RequestAuth,
} from "@earendil-works/pi-roam/v1/providers";
import { policyRefusal, runBlock, sameRuns, ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, saveSignInCredential } from "@earendil-works/pi-roam/v1/server/auth";
import {
	type ModelDefinitionSource,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { DEFAULT_LIMITS, fetchCatalog, normalizedBaseUrl, permitsKey } from "./catalog.ts";
import { API_KEY_FLOW, Connection, LiveProvider, PROVIDER_TYPE } from "./contract.ts";
import { messages } from "./messages.ts";
import { type ChatModel, chatModel } from "./model.ts";
import { modelDiscoveryPlugin } from "./plugin.ts";
import { Store, serveStore } from "./store.ts";

const PROVIDER_NAME = "oMLX / OpenAI-compatible (auto-discovery)";

type Listing = {
	source: string;
	models: ReadonlyMap<string, ChatModel>;
	at?: EpochMs;
	error?: string;
};

const Catalog = modelDiscoveryPlugin.local("live-models", {
	version: 1,
	params: { thing: ThingId },
	members: {
		rows: ModelRows,
		refreshed: ModelsRefreshedAt,
		info: ModelProviderInfo,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
		authorize: method(obj({ model: opt(ModelId) }), RequestAuth),
	},
});

const Cache = modelDiscoveryPlugin.thingValue(LiveProvider, "live-cache", {
	version: 1,
	schema: PromptCache,
	empty: { retention: "short", warm: false },
});

const runsOf = ({ baseUrl }: { baseUrl: string }) => ({ kind: "url" as const, url: baseUrl });

function parseKey(candidate: unknown): string {
	if (typeof candidate !== "string") throw invalid("args", "Enter a valid API key.");
	const key = candidate.trim();
	if (!key || key.length > 4096 || /[^\x21-\x7e]/u.test(key)) throw invalid("args", "Enter a valid API key.");
	return key;
}

function storeKey(thing: ThingId, person: PersonId, attempt: AttemptId, ctx: Ctx<PiRoamPrincipal>) {
	return saveSignInCredential(
		{ thing, person, attempt, flow: API_KEY_FLOW, binding: "unbound" },
		(value) => ({
			value: parseKey(value),
			metadata: null,
		}),
		ctx,
	);
}

const unavailable = () => invalid("args", "The provider is not available or is still being checked.");
const notOffered = () => invalid("args", "The model is not offered.", { message: messages.message("notOffered") });
const httpsRequired = () =>
	invalid("args", "Use HTTPS for this endpoint.", { message: messages.message("requireHttps") });

async function usingKey<T>(
	thing: ThingId,
	token: string,
	ctx: Ctx<PiRoamPrincipal>,
	run: (key?: string) => T | Promise<T>,
): Promise<T> {
	if (!token) return run();
	return withSecret(
		await ctx.get(Secrets, {}),
		{ thing, token },
		(bytes) => {
			let key: string;
			try {
				key = parseKey(JSON.parse(new TextDecoder().decode(bytes)));
			} catch {
				throw invalid("args", "The stored API key cannot be read. Set it again in Settings.");
			}
			return run(key);
		},
		ctx,
	);
}

function serveCatalog(host: FacetHost<PiRoamPrincipal>) {
	host.serve(Catalog, ({ thing }, self) => {
		const store = self.get(Store, {});
		const rows = self.liveQuery(store.rows.one, { thing }, { first: 1 });
		const judge = self.get(ThingBlocks, { thing, kind: LiveProvider.name });
		const ready = self.derive(
			[rows, judge.judged],
			([
				{
					rows: [row],
				},
				judged,
			]) => (row !== undefined && runBlock(judged, runsOf(row.connection)) === undefined ? row : null),
		);
		const listing = self.writable<Listing | undefined>(undefined);
		const view = (token: string | undefined, list: Listing | undefined) =>
			list?.source === token ? list : undefined;
		const shown = () => view(ready.value?.token, listing.value);
		let active: { token: string; abort: AbortController; work: Promise<void> } | undefined;
		let lifetime: AbortSignal | undefined;

		function refresh(ctx: Ctx<PiRoamPrincipal>) {
			const row = ready.value;
			if (row === null) throw unavailable();
			if (active?.token === row.token && !active.abort.signal.aborted) return active.work;
			active?.abort.abort();
			const abort = new AbortController();
			const signals = [abort.signal, lifetime, ctx.abortSignal].filter(
				(signal): signal is AbortSignal => signal !== undefined,
			);
			const signal = AbortSignal.any(signals);
			const current = () => !signal.aborted && ready.value?.token === row.token;
			const work = usingKey(thing, row.token, ctx, (key) => {
				if (!current()) throw unavailable();
				return fetchCatalog({ ...DEFAULT_LIMITS, ...row.connection, ...(key ? { key } : {}) }, signal);
			})
				.then(
					(models) => {
						if (!current()) return;
						listing.set({
							source: row.token,
							models: new Map(
								models.map((rowModel) => [rowModel.id, chatModel(rowModel, row.connection.baseUrl)]),
							),
							at: Date.now() as EpochMs,
						});
					},
					(err: unknown) => {
						if (!current()) return;
						const details = err instanceof Error ? err.message : "Unable to read the model catalog.";
						listing.set({ source: row.token, models: new Map(), ...shown(), error: details });
						throw invalid("args", details, { message: messages.message("catalogFailed") });
					},
				)
				.finally(() => {
					if (active?.abort === abort) active = undefined;
				});
			active = { token: row.token, abort, work };
			return work;
		}

		const auto = async (ctx: Ctx<PiRoamPrincipal>) => {
			const row = ready.value;
			if (active !== undefined && (row === null || active.token !== row.token)) active.abort.abort();
			if (row !== null && shown() === undefined) await refresh(ctx).catch(() => undefined);
		};
		self.onLive(async (ctx) => {
			lifetime = ctx.abortSignal;
			await auto(ctx);
		});
		self.on(ready, (_change, ctx) => auto(ctx));

		return {
			rows: modelRows(
				self,
				self.derive([ready, listing], ([row, list]) =>
					[...(view(row?.token, list)?.models.values() ?? [])].map(modelInfo),
				),
			),
			refreshed: self.derive([ready, listing], ([row, stored]): ModelsRefreshedAt => {
				const list = view(row?.token, stored);
				return !row
					? { kind: "none" }
					: list?.at === undefined
						? { kind: "never" }
						: { kind: "refreshed", at: list.at };
			}),
			info: self.derive([ready, listing], ([row, stored]): ModelProviderInfo => {
				const list = view(row?.token, stored);
				return {
					providerType: PROVIDER_TYPE,
					providerName: PROVIDER_NAME,
					method: "api_key",
					status: row ? "signedIn" : "signInAgain",
					catalog:
						list?.error && list.at === undefined
							? { kind: "failed", message: messages.message("catalogFailed"), details: list.error }
							: { kind: "listed" },
				};
			}),
			definition: async ({ model }) => {
				const found = shown()?.models.get(model);
				return found ? modelDefinition(found) : null;
			},
			refresh: async (_args, ctx) => {
				await refresh(ctx);
				return null;
			},
			authorize: async ({ model }, ctx) => {
				const row = ready.value;
				if (row === null || (model !== undefined && !shown()?.models.has(model))) throw notOffered();
				return usingKey(thing, row.token, ctx, (key) => {
					if (ready.value?.token !== row.token || (model !== undefined && !shown()?.models.has(model)))
						throw notOffered();
					return {
						auth: {
							apiKey: key ?? "not-needed",
							...(key === undefined ? { headers: { Authorization: null } } : {}),
							baseUrl: row.connection.baseUrl,
						},
						source: PROVIDER_NAME,
					};
				});
			},
		};
	});
}

export function serveLiveProvider(host: FacetHost<PiRoamPrincipal>, facet: FacetSelf) {
	serveStore(host);
	serveCatalog(host);
	facet.contribute(CredentialFlows, [
		{
			flow: API_KEY_FLOW,
			methods: [{ method: "api_key", label: messages.message("apiKey") }],
			failures: "own",
			run: async (interaction) =>
				parseKey(await interaction.prompt({ type: "secret", message: "Enter your API key" })),
		},
	]);

	thingServer(host, LiveProvider, {
		values: [Cache],
		policy: {
			restrict: {
				runs: {
					prepared: Connection,
					prepare: async ({ connection, attempt }) => {
						let baseUrl: string;
						try {
							baseUrl = normalizedBaseUrl(connection.baseUrl);
						} catch {
							throw invalid("args", "Invalid API base URL.", { message: messages.message("checkAddress") });
						}
						if (attempt !== undefined && !permitsKey(baseUrl, connection.allowHttp)) throw httpsRequired();
						return { ...connection, baseUrl };
					},
					runsOf,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						const row = await things.judgedRow({ thing }, ctx);
						if (row === null) return;
						const stored = await (await ctx.get(Store, {})).read({ thing }, ctx);
						if (stored === null || (row.runs !== undefined && sameRuns(row.runs, runsOf(stored.connection))))
							return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns(
							{ thing, token, current: { kind: "known", runs: runsOf(stored.connection) } },
							ctx,
						);
					},
				},
			},
		},
		making: async ({ thing, input, prepared, by }, ctx) => {
			if (prepared === undefined || by.kind !== "person" || by.person === undefined) throw unavailable();
			const token = input.attempt === undefined ? "" : (await storeKey(thing, by.person, input.attempt, ctx)).token;
			await (await ctx.get(Store, {})).make({ thing, connection: prepared, token }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(Store, {})).remove({ thing }, ctx);
		},
		implement: ({ thing, caller, self }) => {
			const store = self.get(Store, {});
			const catalog = self.get(Catalog, { thing });
			const cache = Cache.at(self, thing);
			const rows = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			return {
				info: self.derive([catalog.info], ([info]) => info),
				models: self.list("models", catalog.rows).value,
				modelsRefreshedAt: self.derive([catalog.refreshed], ([time]) => time),
				connection: () =>
					self.derive(
						[rows],
						([
							{
								rows: [row],
							},
						]) => (row ? { endpoint: row.connection, hasKey: row.token !== "" } : null),
					),
				refreshModels: (_args, ctx) => catalog.refresh({}, ctx),
				authorize: (args, ctx) => catalog.authorize(args, ctx),
				signInAgain: async ({ attempt }, ctx) => {
					const old = rows.value.rows[0];
					if (caller.kind !== "person" || old === undefined) throw unavailable();
					const judge = await ctx.get(ThingBlocks, { thing, kind: LiveProvider.name });
					const block = runBlock(judge.judged.value, runsOf(old.connection));
					if (block !== undefined) throw policyRefusal(LiveProvider.name, block);
					if (!permitsKey(old.connection.baseUrl, old.connection.allowHttp)) throw httpsRequired();
					const { token } = await storeKey(thing, caller.person, attempt, ctx);
					await store.rotate({ thing, old: old.token, token }, ctx);
					if (old.token)
						await (await ctx.get(Secrets, {})).remove({ thing, token: old.token }, ctx).catch(() => undefined);
					return null;
				},
				promptCache: cache.value,
				setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
			};
		},
	});
}

export const LIVE_DEFINITIONS: ModelDefinitionSource = {
	kind: LiveProvider.name,
	definition: async (thing, model, ctx) =>
		((await (await ctx.get(Catalog, { thing })).definition({ model }, ctx)) ?? undefined) as JsonValue | undefined,
	typed: async () => [],
};
