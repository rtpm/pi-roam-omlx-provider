/** Read-only OpenAI discovery. Only /models determines membership, including for oMLX. */
export type Endpoint = {
	readonly baseUrl: string;
	readonly key?: string;
	readonly omlxStatus: boolean;
	readonly contextWindow: number;
	readonly maxTokens: number;
};

export type Discovered = {
	id: string;
	contextWindow: number;
	maxTokens: number;
	vision: boolean;
};

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_MODELS = 4096;
const NON_CHAT = new Set([
	"embedding",
	"embeddings",
	"rerank",
	"reranker",
	"image",
	"image-generation",
	"audio",
	"stt",
	"tts",
	"sts",
	"asr",
	"whisper",
	"transcription",
	"speech",
	"markitdown",
	"classifier",
	"ocr",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

function tokens(value: unknown): number | undefined {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 100_000_000
		? value
		: undefined;
}

/** Host only is shorthand for /v1. Explicit proxy paths stay as given. */
export function normalizedBaseUrl(raw: string): string {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		throw new Error("Enter a valid HTTP(S) base URL.");
	}
	if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
		throw new Error("Use an HTTP(S) base URL without credentials, a query, or a fragment.");
	}
	url.pathname = url.pathname.replace(/\/+$/, "") || "/v1";
	return url.href;
}

export function permitsKey(baseUrl: string, allowHttp: boolean): boolean {
	const { protocol, hostname } = new URL(baseUrl);
	return protocol === "https:" || ["127.0.0.1", "localhost", "[::1]"].includes(hostname) || allowHttp;
}

export const DEFAULT_LIMITS = { contextWindow: 8192, maxTokens: 2048 } as const;

/** Backward compatibility for the original environment-configured provider. */
export function readEndpoint(env: Readonly<Record<string, string | undefined>>): Endpoint | undefined {
	const raw = env.PI_ROAM_DISCOVERY_BASE_URL?.trim();
	if (!raw) return undefined;
	const baseUrl = normalizedBaseUrl(raw);
	const key = env.PI_ROAM_DISCOVERY_API_KEY?.trim() || undefined;
	if (key && !permitsKey(baseUrl, env.PI_ROAM_DISCOVERY_ALLOW_HTTP === "1")) {
		throw new Error("Use HTTPS for an API key on a non-loopback endpoint.");
	}
	return {
		baseUrl,
		...(key ? { key } : {}),
		omlxStatus: env.PI_ROAM_DISCOVERY_OMLX_STATUS === "1",
		contextWindow: tokens(Number(env.PI_ROAM_DISCOVERY_CONTEXT_WINDOW)) ?? DEFAULT_LIMITS.contextWindow,
		maxTokens: tokens(Number(env.PI_ROAM_DISCOVERY_MAX_TOKENS)) ?? DEFAULT_LIMITS.maxTokens,
	};
}

function byStatusId(raw: unknown) {
	const byId = new Map<string, Record<string, unknown>>();
	const aliases = new Map<string, Record<string, unknown> | null>();
	if (isRecord(raw) && Array.isArray(raw.models) && raw.models.length <= MAX_MODELS) {
		for (const row of raw.models) {
			if (!isRecord(row) || row.is_hidden === true) continue;
			if (typeof row.id === "string") byId.set(row.id, row);
			if (typeof row.model_alias === "string" && row.model_alias.length > 0) {
				aliases.set(row.model_alias, aliases.has(row.model_alias) ? null : row);
			}
		}
	}
	return (id: string) => byId.get(id) ?? aliases.get(id) ?? undefined;
}

export function parseCatalog(
	raw: unknown,
	status: unknown,
	defaults: Pick<Endpoint, "contextWindow" | "maxTokens">,
): Discovered[] {
	if (!isRecord(raw) || !Array.isArray(raw.data) || raw.data.length > MAX_MODELS) {
		throw new Error("Invalid or oversized /models response: expected an OpenAI data array.");
	}
	const detailFor = byStatusId(status);
	const result = new Map<string, Discovered>();
	for (const row of raw.data) {
		if (
			!isRecord(row) ||
			typeof row.id !== "string" ||
			row.id.length > 512 ||
			row.id.trim() !== row.id ||
			!row.id ||
			[...row.id].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
		) {
			throw new Error("Invalid /models entry: expected a model ID.");
		}
		const details = detailFor(row.id);
		const type = row.model_type ?? details?.model_type;
		const kind = typeof type === "string" ? type.toLowerCase() : undefined;
		if ((kind !== undefined && NON_CHAT.has(kind)) || result.has(row.id)) continue;
		// Quartermaster publishes this limit as context_length in its OpenAI listing.
		const contextWindow =
			tokens(row.max_model_len) ??
			tokens(details?.max_context_window) ??
			tokens(row.context_length) ??
			defaults.contextWindow;
		const maxTokens = Math.max(1, Math.min(tokens(details?.max_tokens) ?? defaults.maxTokens, contextWindow - 1));
		result.set(row.id, { id: row.id, contextWindow, maxTokens, vision: kind === "vlm" });
	}
	return [...result.values()];
}

async function getJson(endpoint: Endpoint, path: string, signal?: AbortSignal): Promise<unknown> {
	const timeout = AbortSignal.timeout(8000);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	let reply: Response;
	try {
		reply = await fetch(`${endpoint.baseUrl.replace(/\/$/, "")}/${path}`, {
			headers: { Accept: "application/json", ...(endpoint.key ? { Authorization: `Bearer ${endpoint.key}` } : {}) },
			redirect: "error",
			signal: combined,
		});
	} catch {
		throw new Error(`Could not reach /${path} (network, TLS, timeout, or redirect).`);
	}
	if (!reply.ok) {
		await reply.body?.cancel().catch(() => undefined);
		throw new Error(`/${path} returned HTTP ${reply.status}.`);
	}
	const reader = reply.body?.getReader();
	if (!reader) throw new Error(`/${path} returned no response body.`);
	const decoder = new TextDecoder();
	let bytes = 0;
	let body = "";
	try {
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > MAX_BYTES) throw new Error("size limit");
			body += decoder.decode(value, { stream: true });
		}
		return JSON.parse(body + decoder.decode()) as unknown;
	} catch {
		await reader.cancel().catch(() => undefined);
		throw new Error(`/${path} returned invalid, oversized, or incomplete JSON.`);
	} finally {
		reader.releaseLock();
	}
}

export async function fetchCatalog(endpoint: Endpoint, signal?: AbortSignal): Promise<Discovered[]> {
	const [raw, status] = await Promise.all([
		getJson(endpoint, "models", signal),
		endpoint.omlxStatus ? getJson(endpoint, "models/status", signal).catch(() => undefined) : undefined,
	]);
	const models = parseCatalog(raw, status, endpoint);
	const key = endpoint.key;
	if (key && key.length >= 8 && models.some(({ id }) => id.includes(key))) {
		throw new Error("/models returned credential data instead of a model ID.");
	}
	return models;
}
