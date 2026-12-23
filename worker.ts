import { defineFacet } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Discovery, NAME, PROVIDER_TYPE } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, Discovery);
	self.contribute(ModelProviderCode, [
		{
			kind: Discovery.name,
			load: async () => {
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
			},
		},
	]);
});
