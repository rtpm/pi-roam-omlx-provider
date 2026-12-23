import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Discovery, LiveProvider, NAME, PROVIDER_TYPE } from "./contract.ts";

async function load(): Promise<Provider> {
	const streams = openAICompletionsApi();
	return {
		id: PROVIDER_TYPE,
		name: NAME,
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: ["openai-completions"],
		getModels: () => [],
		stream: (model, context, options) => streams.stream(model, context, options),
		streamSimple: (model, context, options) => streams.streamSimple(model, context, options),
	};
}

export default defineFacet((_host, self) => {
	thingHarness(self, Discovery);
	thingHarness(self, LiveProvider);
	self.contribute(ModelProviderCode, [
		{ kind: Discovery.name, load },
		{ kind: LiveProvider.name, load },
	]);
});
