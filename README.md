# Inline Writing Assistant

Inline Writing Assistant is an Obsidian plugin for explicit, context-aware writing operations on selected text.

## Development proxy setup

The development defaults use `http://127.0.0.1:18765` with `/v1/chat/completions`. Safe compatibility probes showed that this proxy accepts the OpenAI chat completions message shape without streaming. Its Responses API requires streaming and proxy-specific request fields, so chat completions is the compatible MVP surface.

Choose a model exposed by the proxy in plugin settings. The model remains empty by default because available model IDs vary by server. Use **Test connection** after configuration.

Any generic OpenAI-compatible server can be used by changing the base URL, endpoint, model, and optional API key. Requests do not use streaming, provider SDKs, `n`, or provider-specific response-format fields.

## Commands

- **Open assistant for selection** requests alternatives and opens an explicit choice modal.
- **Suggest alternatives** runs the same guarded flow.
- **Request suggestions without editing** exercises request and parsing without changing the note.

No default hotkey is assigned. `Mod+Shift+Space` is a suggested user-assigned hotkey.

## Privacy and safety

Requests occur only after an explicit command. Selection operations send the selected text and a bounded surrounding window. The plugin reads only the active note and does not scan the vault or collect telemetry.

Prompts, note contents, context, model responses, and API keys are never logged. API keys are stored as plaintext in the plugin `data.json`; syncing `.obsidian` may sync that file. Before applying a suggestion, the plugin verifies the active file, invoking editor, exact range, and original selected text. Replacement uses one editor transaction so one undo restores the selection.

## Development

```sh
npm install
npm test
npm run lint
npm run build
```
