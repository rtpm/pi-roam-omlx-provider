import type { Model } from "@earendil-works/pi-roam/v1";
import type { Discovered } from "./catalog.ts";
import { PROVIDER_TYPE } from "./contract.ts";

export type ChatModel = Model<"openai-completions">;

export function chatModel(row: Discovered, baseUrl: string): ChatModel {
	return {
		id: row.id,
		name: row.id,
		provider: PROVIDER_TYPE,
		api: "openai-completions",
		baseUrl,
		contextWindow: row.contextWindow,
		maxTokens: row.maxTokens,
		reasoning: false,
		input: row.vision ? ["text", "image"] : ["text"],
		// No public cost metadata in the catalog; do not pretend to know the gateway's prices.
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		compat: { supportsStore: false, supportsDeveloperRole: false, maxTokensField: "max_tokens" },
	};
}
