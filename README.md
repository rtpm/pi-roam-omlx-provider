# oMLX Provider for Pi Roam

An independent Pi Roam plugin (`modeldiscovery.openai`) for oMLX and other servers that expose the OpenAI Chat Completions API. It adds a **model provider with a live catalog**. Existing “Compatible endpoint” providers are unchanged.

## Install

On the Pi Roam server:

```sh
pi-roam plugin install git:github.com/rtpm/pi-roam-omlx-provider
```

To update an installation from that source:

```sh
pi-roam plugin update git:github.com/rtpm/pi-roam-omlx-provider
```

If an older installation is registered under the previous repository URL, update the exact source shown by `pi-roam plugin sources` instead of adding it twice.

Use the same `--pi` or `--dir` flag you normally use if the server is not the default Pi. The plugin ships as source and has no runtime npm dependencies of its own.

## Add a provider

1. In Pi Roam, choose **Add provider** on Home, or **+ New → Model provider** in the place that should use the models.
2. Select **oMLX / OpenAI-compatible (auto-discovery)**. Enter the API base, for example `https://models.example.org/v1` or `http://127.0.0.1:8000/v1`. A bare origin implies `/v1`; explicit paths are preserved.
3. If the endpoint requires a key, enable **Use an inference API key** and enter it. Click **Make**. Configuration is saved in Pi Roam and the API key is stored in its vault. **No environment variables or server restart are needed.**
4. Open the new provider’s **Settings** to inspect its models or click **Refresh models**. Select a model in the session’s model picker. To rotate the key for the same endpoint, use **Set or replace API key** in Settings.

Use an address reachable from the Pi Roam server and session workers. `localhost` refers to the machine on which those processes are running. Prefer HTTPS with a key; off-loopback HTTP with a key requires an explicit opt-in in the form. To use a different URL, add a new provider, so an existing key can never be sent to a different URL through a settings edit.

## oMLX and other endpoints

- Discovery uses `GET <base>/models` with the **same inference key as chat**. An oMLX inference sub-key is sufficient; the main admin key is not needed. Without a configured key, discovery sends no Bearer token.
- Optional **Read additional oMLX limits if available** also tries `GET <base>/models/status` with the same key. If that route is unavailable or rejects the key, discovery still uses `/models`. The plugin does not call `/admin/api` or load models while discovering them.
- Exact model IDs and aliases come from `/models`. Context comes from `max_model_len`, then the optional oMLX status response, then `context_length` (as published by Quartermaster). The optional status response can also supply an output limit. Defaults are 8,192 context tokens and 2,048 output tokens. Hidden or otherwise unlisted models are never added from `/models/status` alone.
- Only chat models are offered. The plugin skips explicitly typed non-chat models and does not infer reasoning or pricing. A server that supplies only IDs cannot tell the plugin which are non-chat. Explicit `vlm` models are marked image-capable.
- A failed refresh keeps the last successful list in memory for the current credential. A successful empty list removes models. The plugin fetches the catalog again after a restart. There is no polling.
- Device policy can restrict creation and allowed API URLs. The provider does not follow redirects during discovery.

References: [oMLX v0.8.8 inference routes](https://github.com/jundot/omlx/blob/v0.8.8/omlx/server.py) and [oMLX admin API](https://github.com/jundot/omlx/blob/v0.8.8/docs/admin-api.md).

### Upgrading from 0.1

The original **OpenAI Model Discovery** is labeled as the legacy environment provider in Settings and still reads its existing `PI_ROAM_DISCOVERY_*` variables. You can ignore it if you do not use that mode. To move off environment variables, create the new type above and switch your sessions to it; enrollment does not reuse credentials from existing providers.

## Development

```sh
npm install --ignore-scripts
npm test
npm run check
```

The npm development dependency is 1.11.0 (1.10.0 is not published to npm). The plugin was also checked against the installed 1.10.0 package.

## License

[MIT](LICENSE).
