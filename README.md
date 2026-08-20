# Inline Writing Assistant

Inline Writing Assistant is an Obsidian plugin for explicit, context-aware
writing operations on selected text and named blanks. Every document change
requires a preview choice or acceptance.

## Development proxy setup

The development defaults use `http://127.0.0.1:1234` with
`/v1/chat/completions`. Configure a model exposed by the proxy in plugin
settings, then use **Test connection**. The model remains empty by default
because available model IDs vary by server.

The request is a non-streaming OpenAI chat completions request:

```json
{
  "model": "configured-model",
  "reasoning_effort": "high",
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "..." }
  ]
}
```

Settings support multiple named OpenAI-compatible providers. Each provider has
its own HTTP or HTTPS base URL, endpoint, model, reasoning effort, and custom
request headers. Choose one provider as the global default. Reasoning effort
supports `none`, `low`, `medium`, `high`, `xhigh`, and `max`; **Endpoint
default** omits `reasoning_effort`. Requests do not use streaming, provider
SDKs, `n`, or provider-specific response-format fields.

## Using the assistant

Select text, then choose an action directly from the optional selection toolbar.
The command palette, a user-assigned hotkey, and the editor context menu provide
the same actions. **Alternatives** is always first. Drag from its selection
toolbar button and release over **Simpler**, **Shorter**, **More natural**, or
**Something else** to request a refinement directly. A normal click generates
alternatives, whose results offer the same refinements. Editable custom actions
live in settings, where they can be created, reordered, edited, and deleted. The
settings page also exposes the system, built-in operation, refinement, and JSON
output prompts for editing.

Choose **Custom** from the selection toolbar to describe a change in free text.
The **Custom instruction** command and a user-assigned hotkey provide the same
flow. A selection targets only that text; without a selection, the operation
targets the full Markdown body and excludes YAML frontmatter from the request.
Selection results use the alternatives chooser. Full-document results show line
diffs and require **Apply** on the chosen option.

Place the cursor where a sentence should continue and run **Continue sentence**.
The assistant shows several possible continuations, and choosing one inserts it
at the cursor. Assign any preferred hotkey to this command in Obsidian's Hotkeys
settings.

Use three question marks when the missing text can be inferred from its
surroundings:

```markdown
The release is ??? for teams with large projects.
```

The shorthand must appear at a word boundary, so ordinary text ending in
question marks is ignored.

Put a description directly inside braces when the blank needs more direction:

```markdown
{{briefly explain the performance improvement}}
```

Every double-braced value outside metadata and code is treated as a blank.

Run **Fill blanks**, review every proposed fill, and choose **Accept all**.
Markers in YAML frontmatter, fenced code blocks, and inline code are ignored.
All markers are validated and replaced in one editor transaction, so one undo
restores every marker. Any malformed response or changed marker prevents the
entire edit.

Use **Writing assistant** to open the right-side view for the active note.
Context is stored in plugin data by note path and follows note renames. The
panel also provides per-note provider, model, and reasoning effort settings.
Each note inherits the global values until an override is selected. Choosing
another provider clears the note's model and reasoning overrides. The mappings
are removed when a note is deleted. A toggle beside **Global settings** controls
the automatic selection popup globally.

On Obsidian Desktop, the same view accepts an absolute path to a Claude Code or
Pi session JSONL file. Attaching it stores a cleaned snapshot containing user
and assistant text. System records, thinking, tool calls, tool results, and
subagents are excluded. The view reports the source size, transcript character
count, and an approximate token count. Use **Refresh** to read changes from the
source file.

Coding agents can create or open a note, attach writing context, and focus it in
Obsidian through the desktop CLI. Write a versioned request to a temporary file:

```json
{
  "version": 1,
  "path": "Messages/Feature announcement.md",
  "content": "# Feature announcement\n\n",
  "context": "The parser feature is complete. Emphasize the simpler setup."
}
```

Then target the intended vault explicitly:

```sh
obsidian vault="Writing" inline-writing-assistant:handoff \
  request="/absolute/path/to/handoff.json"
```

The destination is vault-relative. When it does not exist, the command creates
missing folders and the note. When it exists, omit `content` to attach or clear
its context without replacing the note. The command opens the note, reveals the
Writing assistant view, and returns JSON. Requests are limited to 2 MB, document
content to 1,000,000 characters, and context to 500,000 characters. Obsidian
Desktop 1.12.2 or later and its CLI installation are required.

Commands use these stable IDs:

- `open-assistant`: open the shared action chooser for selected text
- `suggest-alternatives`: request alternatives directly
- `run-action`: open the shared action chooser
- `custom-instruction`: follow a free-text instruction for the selection or note
- `continue-sentence`: suggest text to insert at the cursor
- `fill-blanks`: fill valid markers in the active Markdown note
- `open-document-context`: open Writing assistant for the active note

The desktop CLI command is `inline-writing-assistant:handoff`.

No default hotkey is assigned. `Mod+Shift+Space` is a suggested user-assigned
hotkey for `open-assistant`.

## Keyboard and accessibility

Arrow keys move through actions and suggestions. Enter runs or accepts the
highlighted item. Number keys choose visible suggestions. Escape cancels and
invalidates an in-flight request. Enter or `r` retries an error. Tab and
Shift+Tab stay in the open assistant, and focus returns to the editor when it
closes.

The assistant uses dialog, listbox, option, selected-state, and polite live
region semantics. It uses Obsidian theme variables, preserves a visible
non-color selection marker, respects reduced-motion preferences, and renders as
a bottom sheet in narrow panes.

## Privacy and safety

The optional in-memory debug log records up to 100 LLM calls with their system
prompt, user prompt, response or error, model, and timing. Entries open in a
separate Obsidian window and are cleared when Obsidian restarts. Debug logging
is disabled by default.

Requests occur only after an explicit command or click. The selection toolbar
does not send data. Selection and sentence continuation operations send the
complete active note with the target range or cursor marked, plus context saved
for that note. Fill operations send the active note scaffold, its blank
manifest, and its saved context. **Test connection** sends a fixed diagnostic
message without note text or document context.

The plugin reads the active note, any conversation JSONL path explicitly
attached in the Writing assistant view, and any handoff request path explicitly
passed to its desktop CLI command. It does not scan the vault or agent history,
collect telemetry, execute remote code, or log header values. Prompt, note,
context, and response content stays in memory only when debug logging is
enabled. Model output is rendered and inserted as plain text.

Provider header values are stored through Obsidian's secret storage. Provider
settings contain only secret identifiers. Per-document context and cleaned
conversation snapshots are stored as plaintext in the plugin's `data.json`.
Syncing the `.obsidian` directory may sync this file and its contents. The
configured server receives request content under that server's own privacy and
retention policy.

Before applying a suggestion, the plugin verifies the active file, invoking
editor, exact range, and original selected text. Before filling blanks, it
verifies every captured marker. Replacements use one editor transaction. Late
responses are ignored after cancellation, another operation, a file switch, or
plugin unload.

## Development

Install the pinned toolchain and activate the tracked pre-commit hook:

```sh
npm install
```

The hook formats supported staged files with oxfmt without overwriting unstaged
edits. Run the complete workflow with:

```sh
npm run check
```

Focused commands are `npm run format`, `npm run format:check`, `npm run lint`,
`npm run typecheck`, `npm test`, and `npm run build`. The build writes the
ignored production bundle to `main.js`.
