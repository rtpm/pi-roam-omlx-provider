import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeContext, openAICompletionsApi } from "@earendil-works/pi-roam/v1/worker";
import { chatModel } from "../model.ts";

// Synthetic OpenAI-compatible wire frames; no live endpoint or credentials.
const id = "local-chat";
const envelope = { id: "chatcmpl-fixture", object: "chat.completion.chunk", created: 1, model: id };
const choice = (delta: object, finish_reason: string | null = null) => ({
	...envelope,
	choices: [{ index: 0, delta, finish_reason }],
});
const role = choice({ role: "assistant", content: null });
const thinking = choice({ reasoning_content: "A" });
const text = choice({ content: "Hi!" });
const usage = (completion_tokens: number) => ({
	...envelope,
	choices: [],
	usage: { prompt_tokens: 17, completion_tokens, total_tokens: 17 + completion_tokens },
});
const sse = (frame: object | "[DONE]") => `data: ${typeof frame === "string" ? frame : JSON.stringify(frame)}\n\n`;

async function replay(frames: (object | "[DONE]")[], maxTokens: number) {
	const model = chatModel({ id, contextWindow: 8192, maxTokens: 2048, vision: false }, "http://fixture.invalid/v1");
	const wire = new TextEncoder().encode(frames.map(sse).join(""));
	// Split across lines and JSON tokens, not just at event boundaries.
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (let offset = 0; offset < wire.length; offset += 43) controller.enqueue(wire.slice(offset, offset + 43));
			controller.close();
		},
	});
	const stream = openAICompletionsApi().streamSimple(
		model,
		normalizeContext({ messages: [{ role: "user", content: "Hi", timestamp: 0 }] }),
		{
			apiKey: "fixture-only",
			maxTokens,
			reasoning: "medium",
			fetch: async (input, init) => {
				const request = new Request(input, init);
				assert.equal(request.url, "http://fixture.invalid/v1/chat/completions");
				const sent = await request.json();
				assert.equal(sent.max_tokens, maxTokens);
				assert.equal(sent.reasoning_effort, undefined);
				assert.deepEqual(sent.stream_options, { include_usage: true });
				return new Response(body, { headers: { "content-type": "text/event-stream" } });
			},
		},
	);
	const events = [];
	for await (const event of stream) events.push(event.type);
	return { message: await stream.result(), events };
}

test("passes reasoning then text through the installed stream path and accounts for final usage", async () => {
	const { events, message } = await replay([role, thinking, text, choice({}, "stop"), usage(4), "[DONE]"], 64);
	assert.deepEqual(
		events.filter((event) => event.endsWith("_delta")),
		["thinking_delta", "text_delta"],
	);
	assert.ok(events.includes("thinking_end"));
	assert.ok(events.includes("text_end"));
	assert.equal(events.at(-1), "done");
	assert.deepEqual(
		message.content.map((block) => block.type),
		["thinking", "text"],
	);
	const block = message.content[1];
	assert.ok(block?.type === "text");
	assert.equal(block.text, "Hi!");
	assert.equal(message.stopReason, "stop");
	assert.equal(message.rawStopReason, "stop");
	assert.equal(message.usage.output, 4);
});

test("does not manufacture text when the upstream ends after one thinking token with length", async () => {
	const { events, message } = await replay([role, thinking, choice({}, "length"), usage(1), "[DONE]"], 1);
	assert.deepEqual(events, ["start", "thinking_start", "thinking_delta", "thinking_end", "done"]);
	assert.deepEqual(
		message.content.map((block) => block.type),
		["thinking"],
	);
	assert.equal(message.stopReason, "length");
	assert.equal(message.rawStopReason, "length");
	assert.equal(message.usage.output, 1);
});

test("accepts EOF with finish_reason and rejects DONE alone without a finish_reason", async () => {
	const eof = await replay([role, thinking, text, choice({}, "stop"), usage(4)], 64);
	assert.equal(eof.message.stopReason, "stop");
	const missing = await replay([role, thinking, "[DONE]"], 64);
	assert.equal(missing.message.stopReason, "error");
	assert.match(missing.message.errorMessage ?? "", /without finish_reason/);
});
