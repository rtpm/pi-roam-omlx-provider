import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { Discovery } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["info", "models", "modelsRefreshedAt"] as const;

function Settings({ held, readOnly }: ThingSettingsProps<typeof Discovery, typeof READ>) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt } = held.data;
	const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
	const action = useAction(held.can.manage);
	return (
		<>
			{info.status === "signInAgain" ? <p>{t("notConfigured")}</p> : null}
			<ModelsRow models={models.rows} providerName={info.providerName} />
			<ModelsRefreshedRow
				refreshedAt={modelsRefreshedAt}
				refresh={
					refresh === undefined
						? undefined
						: { run: () => void action.run((ctx) => refresh({}, ctx)), pending: action.pending }
				}
			/>
			{info.catalog.kind === "failed" ? <output>{info.catalog.details}</output> : null}
			<ErrorLine text={action.error} />
		</>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, Discovery, {
		title: messages.message("kindTitle"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: Settings, read: READ },
	});
	self.contribute(Translations, messages.translations);
});
