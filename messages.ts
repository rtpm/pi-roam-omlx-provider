import { modelDiscoveryPlugin } from "./plugin.ts";

export const messages = modelDiscoveryPlugin.messages({
	en: {
		kindTitle: "OpenAI Model Discovery",
		catalogFailed: "Could not fetch the model catalog.",
		notConfigured: "Set PI_ROAM_DISCOVERY_BASE_URL in the Pi Roam server environment.",
		notOffered: "This model is no longer offered. Select another model.",
	},
	pl: {
		kindTitle: "OpenAI Model Discovery",
		catalogFailed: "Nie udało się pobrać katalogu modeli.",
		notConfigured: "Ustaw PI_ROAM_DISCOVERY_BASE_URL w środowisku serwera Pi Roam.",
		notOffered: "Ten model nie jest już dostępny. Wybierz inny model.",
	},
});
