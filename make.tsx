import type { InputOf } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	InputRow,
	type MakeProps,
	RowList,
	SwitchRow,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { useState } from "react";
import { normalizedBaseUrl, permitsKey } from "./catalog.ts";
import { API_KEY_FLOW, type LiveProvider } from "./contract.ts";
import { messages } from "./messages.ts";

export function ProviderMake({ onState, blocked, prefill }: MakeProps<InputOf<typeof LiveProvider>>) {
	const { t } = useMessages(messages);
	const [address, setAddress] = useState(prefill?.connection?.baseUrl ?? "");
	const [omlxStatus, setStatus] = useState(prefill?.connection?.omlxStatus ?? false);
	const [allowHttp, setHttp] = useState(prefill?.connection?.allowHttp ?? false);
	const [withKey, setWithKey] = useState(false);
	const [attempt, setAttempt] = useState<AttemptId>();
	let baseUrl: string | undefined;
	try {
		baseUrl = normalizedBaseUrl(address);
	} catch {
		/* The form shows why below. */
	}

	useMakeState(onState, () => {
		if (baseUrl === undefined) return { kind: "missing", line: t("checkAddress") };
		if (withKey && !permitsKey(baseUrl, allowHttp)) return { kind: "missing", line: t("requireHttps") };
		if (withKey && attempt === undefined) return { kind: "missing", line: t("finishSignIn") };
		return {
			kind: "ready",
			name: new URL(baseUrl).host,
			input: {
				connection: { baseUrl, omlxStatus, allowHttp },
				...(withKey && attempt !== undefined ? { attempt } : {}),
			},
		};
	}, [allowHttp, attempt, baseUrl, omlxStatus, t, withKey]);

	return (
		<div inert={blocked}>
			<RowList>
				<InputRow
					label={t("address")}
					description={t("addressHint")}
					value={address}
					onChange={(value) => {
						setAddress(value);
						setAttempt(undefined);
					}}
					placeholder="https://models.example.org/v1"
				/>
				<SwitchRow label={t("statusOption")} checked={omlxStatus} onChange={setStatus} />
				<SwitchRow
					label={t("keyOption")}
					checked={withKey}
					onChange={(value) => {
						setWithKey(value);
						setAttempt(undefined);
					}}
				/>
				{baseUrl?.startsWith("http:") && !permitsKey(baseUrl, false) ? (
					<SwitchRow label={t("allowHttp")} checked={allowHttp} onChange={setHttp} />
				) : null}
			</RowList>
			{withKey && baseUrl && permitsKey(baseUrl, allowHttp) ? (
				<SignInForm
					key={address}
					flow={API_KEY_FLOW}
					name={t("kindTitle")}
					onDone={setAttempt}
					onUndone={() => setAttempt(undefined)}
					press="choices"
				/>
			) : null}
		</div>
	);
}
