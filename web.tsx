import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyIcon,
	RowList,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	useThing,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { ModelsRefreshedRow, ModelsRow } from "@earendil-works/pi-roam/v1/web/providers";
import { permitsKey } from "./catalog.ts";
import { API_KEY_FLOW, Discovery, LiveProvider } from "./contract.ts";
import { ProviderMake } from "./make.tsx";
import { messages } from "./messages.ts";

const READ = ["info", "models", "modelsRefreshedAt"] as const;

function LegacySettings({ held, readOnly }: ThingSettingsProps<typeof Discovery, typeof READ>) {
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

const CONNECTION = ["connection"] as const;

function LiveSettings({ held, readOnly, workspace, thing }: ThingSettingsProps<typeof LiveProvider, typeof READ>) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt } = held.data;
	const manage = readOnly ? undefined : held.can.manage;
	const refresh = useAction(manage);
	const signIn = useAction(manage);
	const hold = useThing(LiveProvider, workspace, manage ? thing : undefined, CONNECTION);
	const connection = hold.kind === "ready" ? hold.held.data.connection : null;
	return (
		<>
			<RowList>
				{connection ? <ValueRow label={t("address")} value={connection.endpoint.baseUrl} /> : null}
				{connection ? <ValueRow label={t("apiKey")} value={t(connection.hasKey ? "keySaved" : "noKey")} /> : null}
				<ModelsRow models={models.rows} providerName={info.providerName} />
				<ModelsRefreshedRow
					refreshedAt={modelsRefreshedAt}
					refresh={
						!manage
							? undefined
							: { run: () => void refresh.run((ctx) => manage.refreshModels({}, ctx)), pending: refresh.pending }
					}
				/>
			</RowList>
			{info.catalog.kind === "failed" ? <output>{info.catalog.details}</output> : null}
			<ErrorLine text={refresh.error} />
			{manage && connection && permitsKey(connection.endpoint.baseUrl, connection.endpoint.allowHttp) ? (
				<SignInForm
					flow={API_KEY_FLOW}
					name={info.providerName}
					label={t("changeKey")}
					Icon={KeyIcon}
					press="row"
					onDone={(attempt) => void signIn.run((ctx) => manage.signInAgain({ attempt }, ctx))}
				/>
			) : null}
			<ErrorLine text={signIn.error} />
		</>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, Discovery, {
		title: messages.message("legacyTitle"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: LegacySettings, read: READ },
	});
	thingPage(self, LiveProvider, {
		title: messages.message("kindTitle"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		make: { component: ProviderMake },
		settings: { component: LiveSettings, read: READ },
	});
	self.contribute(Translations, messages.translations);
});
