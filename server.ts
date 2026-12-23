import { defineFacet, type EpochMs, invalid, type JsonValue, method, obj, unknown } from "@earendil-works/pi-roam/v1";
import { ModelId, ModelProviderInfo, ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { type Endpoint, fetchCatalog, readEndpoint } from "./catalog.ts";
import { Discovery, NAME, PROVIDER_TYPE } from "./contract.ts";
import { LIVE_DEFINITIONS, serveLiveProvider } from "./live.ts";
import { messages } from "./messages.ts";
import { type ChatModel, chatModel } from "./model.ts";
import { modelDiscoveryPlugin } from "./plugin.ts";

type Listing = {
	models: ReadonlyMap<string, ChatModel>;
	at?: EpochMs;
	error?: string;
};

const Catalog = modelDiscoveryPlugin.local("catalog", {
	version: 1,
	params: {},
	members: {
		rows: ModelRows,
		refreshed: ModelsRefreshedAt,
		info: ModelProviderInfo,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

const Cache = modelDiscoveryPlugin.thingValue(Discovery, "cache", {
	version: 1,
	schema: PromptCache,
	empty: { retention: "short", warm: false },
});

export default defineFacet((host, facet) => {
	serveLiveProvider(host, facet);
	let endpoint: Endpoint | undefined;
	let configProblem: string | undefined;
	try {
		endpoint = readEndpoint(process.env);
	} catch (error) {
		configProblem = error instanceof Error ? error.message : "Invalid server environment.";
	}

	host.serve(Catalog, (_params, self) => {
		const listing = self.writable<Listing>({ models: new Map(), error: configProblem });
		let active: Promise<void> | undefined;
		let lifetime: AbortSignal | undefined;

		function refresh() {
			const target = endpoint;
			if (target === undefined) {
				throw invalid("args", "Discovery is not configured.", { message: messages.message("notConfigured") });
			}
			if (active !== undefined) return active;
			active = fetchCatalog(target, lifetime)
				.then(
					(rows) => {
						if (lifetime?.aborted) return;
						const models = new Map(rows.map((row) => [row.id, chatModel(row, target.baseUrl)]));
						listing.set({ models, at: Date.now() as EpochMs });
					},
					(error: unknown) => {
						// The HTTP client never includes headers, input URLs, or remote response bodies in its errors.
						const details = error instanceof Error ? error.message : "Catalog request failed.";
						if (!lifetime?.aborted) listing.set({ ...listing.value, error: details });
						throw invalid("args", details, { message: messages.message("catalogFailed") });
					},
				)
				.finally(() => {
					active = undefined;
				});
			return active;
		}

		self.onLive(async (ctx) => {
			lifetime = ctx.abortSignal;
			if (endpoint && listing.value.at === undefined) await refresh().catch(() => undefined);
		});

		return {
			rows: modelRows(
				self,
				self.derive([listing], ([{ models }]) => [...models.values()].map(modelInfo)),
			),
			refreshed: self.derive(
				[listing],
				([{ at }]): ModelsRefreshedAt =>
					endpoint === undefined
						? { kind: "none" }
						: at === undefined
							? { kind: "never" }
							: { kind: "refreshed", at },
			),
			info: self.derive(
				[listing],
				([{ error, at }]): ModelProviderInfo => ({
					providerType: PROVIDER_TYPE,
					providerName: NAME,
					method: "api_key",
					status: endpoint ? "signedIn" : "signInAgain",
					catalog:
						error && at === undefined
							? { kind: "failed", message: messages.message("catalogFailed"), details: error }
							: { kind: "listed" },
				}),
			),
			definition: async ({ model }) => {
				const definition = listing.value.models.get(model);
				return definition === undefined ? null : modelDefinition(definition);
			},
			refresh: async () => {
				await refresh();
				return null;
			},
		};
	});

	thingServer(host, Discovery, {
		values: [Cache],
		implement: ({ thing, self }) => {
			const catalog = self.get(Catalog, {});
			const cache = Cache.at(self, thing);
			return {
				info: self.derive([catalog.info], ([info]) => info),
				models: self.list("models", catalog.rows).value,
				modelsRefreshedAt: self.derive([catalog.refreshed], ([time]) => time),
				refreshModels: (_args, ctx) => catalog.refresh({}, ctx),
				authorize: async ({ model }, ctx) => {
					if (!endpoint)
						throw invalid("args", "Discovery is not configured.", { message: messages.message("notConfigured") });
					if (model !== undefined && (await catalog.definition({ model }, ctx)) == null) {
						throw invalid("args", "Model not offered.", { message: messages.message("notOffered") });
					}
					return {
						auth: { apiKey: endpoint.key ?? "not-needed", baseUrl: endpoint.baseUrl },
						source: "OpenAI Model Discovery",
					};
				},
				signInAgain: async () => {
					throw invalid("args", "This provider's credentials are set in the server environment.");
				},
				promptCache: cache.value,
				setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
			};
		},
	});

	facet.contribute(ModelDefinitions, [
		{
			kind: Discovery.name,
			definition: async (_thing, model, ctx) =>
				((await (await ctx.get(Catalog, {})).definition({ model }, ctx)) ?? undefined) as JsonValue | undefined,
			typed: async () => [],
		},
		LIVE_DEFINITIONS,
	]);
});
