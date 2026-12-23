import { bool, editor, nul, obj, opt, str, union } from "@earendil-works/pi-roam/v1";
import { AttemptId, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { modelDiscoveryPlugin } from "./plugin.ts";

export const NAME = "OpenAI Model Discovery";
export const PROVIDER_TYPE = "openai-discovery" as ProviderTypeId;

export const Discovery = modelDiscoveryPlugin.thing("endpoint", {
	implements: ModelProvider,
	version: 1,
	seed: { name: NAME, input: {} },
	input: obj({}),
	ticks: {},
});

/** Public connection fields. Never include a key or a vault token. */
export const Connection = obj({
	baseUrl: str({ min: 1, max: 2048 }),
	omlxStatus: bool(),
	allowHttp: bool(),
});

const ConnectionView = union([obj({ endpoint: Connection, hasKey: bool() }), nul()]);

export const LiveProvider = modelDiscoveryPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	input: obj({ connection: Connection, attempt: opt(AttemptId) }),
	state: { connection: ConnectionView },
	ticks: {
		inspect: { label: messages.message("inspect"), gives: ["connection"], for: "people" },
	},
});

export const API_KEY_FLOW = flowOf(LiveProvider);
