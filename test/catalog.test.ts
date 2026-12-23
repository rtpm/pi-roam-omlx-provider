import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { fetchCatalog, parseCatalog, readEndpoint } from "../catalog.ts";

const defaults = { contextWindow: 8192, maxTokens: 2048 };

test("normalizes the base URL without duplicating /v1 or losing a proxy prefix", () => {
	assert.equal(
		readEndpoint({ PI_ROAM_DISCOVERY_BASE_URL: "https://example.test/" })?.baseUrl,
		"https://example.test/v1",
	);
	assert.equal(
		readEndpoint({ PI_ROAM_DISCOVERY_BASE_URL: "https://example.test/local/v1/" })?.baseUrl,
		"https://example.test/local/v1",
	);
	assert.equal(readEndpoint({}), undefined);
	assert.throws(
		() => readEndpoint({ PI_ROAM_DISCOVERY_BASE_URL: "http://user:pass@example.test/v1" }),
		/without credentials/u,
	);
	assert.throws(
		() => readEndpoint({ PI_ROAM_DISCOVERY_BASE_URL: "http://example.test/v1", PI_ROAM_DISCOVERY_API_KEY: "demo" }),
		/Use HTTPS/u,
	);
});

test("keeps visible IDs/aliases, deduplicates, excludes non-chat types and clamps limits", () => {
	const catalog = {
		data: [
			{ id: "local-chat" },
			{ id: "vision-alias", model_type: "vlm", max_model_len: 4096 },
			{ id: "embed", model_type: "embedding" },
			{ id: "rerank", model_type: "reranker" },
			{ id: "local-chat" },
		],
	};
	const status = {
		models: [
			{ id: "vision-physical", model_alias: "vision-alias", max_context_window: 8192, max_tokens: 8192 },
			{ id: "hidden", max_tokens: 2000, is_hidden: true },
		],
	};
	assert.deepEqual(parseCatalog(catalog, status, defaults), [
		{ id: "local-chat", contextWindow: 8192, maxTokens: 2048, vision: false },
		{ id: "vision-alias", contextWindow: 4096, maxTokens: 4095, vision: true },
	]);
});

test("accepts an empty catalog but rejects malformed or partially malformed data", () => {
	assert.deepEqual(parseCatalog({ data: [] }, null, defaults), []);
	assert.throws(() => parseCatalog({ models: [] }, null, defaults), /data array/u);
	assert.throws(() => parseCatalog({ data: [{ id: "valid" }, { id: null }] }, null, defaults), /model ID/u);
});

test("sends only read requests with Bearer auth, falls back on 401 for optional status, rejects redirects", async (t) => {
	const seen: Array<[string | undefined, string | undefined, string | undefined]> = [];
	const fixture = createServer((req, res) => {
		seen.push([req.method, req.url, req.headers.authorization]);
		if (req.url === "/v1/models") {
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify({ data: [{ id: "local-chat", max_model_len: 16384 }] }));
		} else if (req.url === "/redirect/models") {
			res.writeHead(302, { location: "/v1/models" }).end();
		} else if (req.url === "/broken/models") {
			res.writeHead(401).end("secret-in-error-body");
		} else res.writeHead(401).end();
	});
	t.after(() => new Promise<void>((resolve) => fixture.close(() => resolve())));
	await new Promise<void>((resolve) => fixture.listen(0, "127.0.0.1", resolve));
	const address = fixture.address();
	assert.ok(address && typeof address !== "string");
	const origin = `http://127.0.0.1:${address.port}`;
	const endpoint = readEndpoint({
		PI_ROAM_DISCOVERY_BASE_URL: origin,
		PI_ROAM_DISCOVERY_API_KEY: "fake-key-only",
		PI_ROAM_DISCOVERY_OMLX_STATUS: "1",
	})!;
	assert.deepEqual(await fetchCatalog(endpoint), [
		{ id: "local-chat", contextWindow: 16384, maxTokens: 2048, vision: false },
	]);
	assert.deepEqual(
		seen.toSorted((a, b) => String(a[1]).localeCompare(String(b[1]))),
		[
			["GET", "/v1/models", "Bearer fake-key-only"],
			["GET", "/v1/models/status", "Bearer fake-key-only"],
		],
	);
	await assert.rejects(fetchCatalog({ ...endpoint, baseUrl: `${origin}/redirect`, omlxStatus: false }), /redirect/u);
	await assert.rejects(fetchCatalog({ ...endpoint, baseUrl: `${origin}/broken`, omlxStatus: false }), {
		message: "/models returned HTTP 401.",
	});
	assert.equal(seen.filter(([, path]) => path === "/v1/models").length, 1, "redirect target was never requested");
});
