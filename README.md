# OpenAI Model Discovery

An independent Pi Roam plugin (`modeldiscovery.openai`) that adds a **separate model provider** to Global. It does not modify existing “Compatible endpoint” providers.

## Install and configure

On the Pi Roam server, put this directory somewhere permanent, then run `pi-roam plugin install /absolute/path/to/pi-roam-model-discovery`. The plugin is source-only and has no runtime npm dependencies. Run the command with the same Pi name or `--dir` used by the server, if not the default Pi.

Set these variables in the **Pi Roam server process** environment (e.g. via your service manager; not in the browser or a session). Restart that Pi after changing them.

| Variable | Value |
|---|---|
| `PI_ROAM_DISCOVERY_BASE_URL` | Required. OpenAI API base, e.g. `https://models.example.org/v1` or `http://127.0.0.1:8000/v1`. A bare origin implies `/v1`; explicit paths are preserved. |
| `PI_ROAM_DISCOVERY_API_KEY` | Optional Bearer inference key. Supply it privately via the service environment. Do not put it in this repository. |
| `PI_ROAM_DISCOVERY_OMLX_STATUS` | `1` enables optional oMLX metadata from `GET /v1/models/status`. |
| `PI_ROAM_DISCOVERY_CONTEXT_WINDOW` | Fallback context capacity for servers that do not report it (default `8192`). |
| `PI_ROAM_DISCOVERY_MAX_TOKENS` | Fallback maximum output (default `2048`). |
| `PI_ROAM_DISCOVERY_ALLOW_HTTP` | `1` allows a real API key over non-loopback HTTP. Leave unset unless the path is protected by another trusted transport. Prefer HTTPS. |

If the inference server runs on another machine, use an address reachable from the Pi Roam server and its session workers. `localhost` only works when those processes can reach the inference server on their own loopback interface.

## Behavior

- Fetches `GET <base>/models` on first use in the server process. To update the list later, open **Global → OpenAI Model Discovery → Settings → Refresh models**. No polling, admin writes, downloads, or model loads.
- Publishes the exact returned IDs (including oMLX aliases) as selectable OpenAI Chat Completions models. Excludes explicitly typed non-chat models; a generic endpoint that reports only IDs does not provide enough information to distinguish every model type. Unadvertised capabilities, reasoning, and pricing are not inferred. Missing costs appear as zero, not a billing estimate.
- oMLX’s `max_model_len` takes priority for the context limit. Optional `/models/status` can add output limits and supplies a fallback context length. It cannot add models omitted by `/models`. An unavailable status endpoint does not stop discovery. Only explicitly advertised `vlm` models are marked image-capable.
- A failed catalog refresh keeps the last successful list in memory; a successful empty catalog removes all previously discovered models. The list is fetched again after restart. Requests use the server-configured endpoint and optional key, not credentials from the browser.
- There is one discovered endpoint per Pi in this version. This is a chat provider; image generation, embeddings, transcription and ranking are not implemented.

Reference: [oMLX v0.8.8 inference routes](https://github.com/jundot/omlx/blob/v0.8.8/omlx/server.py) and [oMLX admin API](https://github.com/jundot/omlx/blob/v0.8.8/docs/admin-api.md). The admin API requires the main key for settings; this plugin deliberately does not call it.

## Development

```sh
npm install --ignore-scripts
npm test
npm run check
```

The npm development dependency is 1.11.0 (1.10.0 is not published to npm). The plugin was also checked against the installed 1.10.0 package.

## License

[MIT](LICENSE).
