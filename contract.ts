import { obj } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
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
