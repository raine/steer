# Inline Writing Assistant MVP implementation plan

## Product goal

Build an Obsidian plugin for small, context-aware LLM writing operations directly in the editor. The user remains in control of every document change.

The shared operation is:

```text
text + action + optional context -> LLM -> suggestions -> explicit acceptance
```

The MVP supports:

1. Alternative phrasings for selected text.
2. User-defined actions for selected text.
3. Filling explicit named blanks while preserving the surrounding scaffold.
4. Per-document context supplied by the user.
5. A generic OpenAI-compatible chat completions endpoint.

## Product decisions

### Selection UI

A small assistant chip appears near a stable, non-empty selection after a 250 ms debounce. It never opens the full interface automatically.

Users can open the assistant through:

- the selection chip
- a command palette command
- a user-assigned hotkey
- the editor context menu

The selection chip can be disabled in settings. Commands and the editor menu remain available when it is disabled.

### Actions

**Suggest alternatives** is a built-in action that uses the same execution pipeline as user-defined actions. It is always listed first and cannot be deleted.

Seed the action list with editable examples:

- Humanize
- Shorten
- Make clearer

### Blank syntax

Use namespaced markers to avoid collisions with Obsidian templates and other plugins:

```markdown
{{briefly explain what changed}}
```

Blank labels may repeat. The plugin assigns positional request IDs such as `b1`, `b2`, and `b3`.

### Blank safety

The model returns content for blank IDs only. It never returns a rewritten copy of the document.

The plugin replaces marker ranges locally in a single editor transaction. User-written scaffold text is never included in a replacement range.

### Document context

Store per-document context in plugin data keyed by file path. Register vault rename and delete listeners to maintain the mapping.

Expose context through a lightweight right-side Obsidian `ItemView`. The view contains:

- active note name
- context textarea
- character count
- a short disclosure describing when context is sent

Context remains outside the note and is included only when the user explicitly runs an operation.

### Response contracts

Ask the backend for JSON in every request.

Suggestion parsing may tolerate:

- the requested JSON shape
- a raw JSON string array
- JSON inside a markdown code fence
- an unambiguous numbered or bulleted list

Blank filling requires strict keyed JSON. Malformed, missing, or unsafe fills produce an error and no document mutation.

### Mobile

Set `isDesktopOnly` to `false`. Desktop and tablet editing are the primary tested targets. On narrow screens, render the action popover as a bottom sheet.

## UX flows

### Suggest alternatives

1. The user selects text.
2. The assistant chip appears near the end of the selection.
3. The user opens the assistant.
4. The action list appears with **Suggest alternatives** first.
5. The user starts the action.
6. The popover shows a loading state.
7. Numbered alternatives appear.
8. The user selects an alternative with the mouse, arrows and Enter, or a number key.
9. The plugin verifies the captured file, editor, range, and source text.
10. The chosen result replaces the range in one transaction.
11. Focus returns to the editor.

Escape dismisses the UI without modifying the note.

### User-defined action

The flow matches Suggest alternatives. The selected action prompt supplies the ACTION section of the LLM request. Output requirements remain controlled by the plugin.

### Fill blanks

1. The user adds one or more `{{description}}` markers.
2. The user runs **Fill blanks** from a command, the editor menu, or the assistant.
3. The plugin parses and validates markers locally.
4. The plugin captures the document, marker ranges, context, and request session.
5. The model returns a JSON mapping from positional blank IDs to text.
6. A preview lists each label and proposed fill.
7. **Accept all** verifies every captured marker and applies all fills in one transaction.
8. **Cancel** leaves the document unchanged.

Individual blank acceptance, regeneration, and inline diffs are follow-up features.

### Edit document context

1. The user runs **Document context** or opens the context view.
2. The view binds to the active note.
3. Changes save after a short debounce.
4. The assistant popover indicates whether context is attached to the current request.

## Popover states

```text
closed -> chip -> actions -> loading -> results -> closed
                              |
                              -> error -> loading
```

Fill blanks uses `fill-preview` in place of `results`.

```ts
type AssistantState =
  | { type: 'closed' }
  | { type: 'chip'; session: SelectionSession }
  | { type: 'actions'; session: SelectionSession; highlighted: number }
  | { type: 'loading'; session: OperationSession; action: ActionRef; requestId: number }
  | { type: 'results'; session: SelectionSession; suggestions: string[]; highlighted: number }
  | { type: 'fill-preview'; session: FillSession; fills: FillProposal[] }
  | { type: 'error'; session: OperationSession; action: ActionRef; error: AssistantError };
```

Only one assistant session may be visible in the workspace.

## Keyboard and accessibility

### Keyboard behavior

- Arrow Up and Arrow Down move through actions and suggestions.
- Enter runs or accepts the highlighted item.
- Number keys choose visible suggestions directly.
- Escape dismisses the current interface and invalidates an in-flight request.
- Enter or `r` retries from the error state.
- Tab and Shift+Tab remain inside the open dialog.

Do not ship a default hotkey. Suggest `Mod+Shift+Space` in the README.

### Accessibility

- Popover root uses `role="dialog"` and an accessible label.
- Lists use `role="listbox"` and `role="option"` with `aria-selected`.
- Loading and error messages use an `aria-live="polite"` region.
- Every mouse action has a keyboard equivalent.
- Focus enters the popover when opened and returns to the invoking editor when closed.
- Use Obsidian CSS variables for colors, borders, shadows, and spacing.
- Do not rely on color alone for selection state.
- Respect `prefers-reduced-motion`.

## Architecture

```text
src/
  main.ts
  commands.ts
  settings.ts
  settings-tab.ts
  types.ts

  actions/
    builtins.ts
    registry.ts

  context/
    context-view.ts
    store.ts

  editor/
    blanks.ts
    selection.ts
    surrounding.ts

  llm/
    client.ts
    errors.ts
    openai-compatible.ts
    parse.ts

  prompts/
    builder.ts
    templates.ts
    truncate.ts

  session/
    capture.ts
    controller.ts

  ui/
    fill-preview.ts
    popover.ts
    copy.ts

styles.css
```

### Dependency rules

- `main.ts` handles plugin lifecycle and dependency wiring only.
- Prompt construction, parsing, truncation, blank scanning, and settings migration are pure and unit-testable without Obsidian.
- UI modules do not construct raw prompts.
- The LLM client does not know about editor ranges or UI state.
- Editor applicators do not know which backend produced a result.
- Keep files focused and split files that grow beyond roughly 250 lines.

## Settings model

```ts
interface UserAction {
  id: string;
  name: string;
  prompt: string;
}

interface PluginSettings {
  version: 4;
  llm: {
    baseUrl: string;
    endpoint: string;
    model: string;
    apiKey: string;
    reasoningEffort: '' | 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  };
  defaults: {
    suggestionCount: number;
  };
  ui: {
    showSelectionChip: boolean;
  };
  actions: UserAction[];
  documentContexts: Record<string, string>;
}
```

Defaults:

```text
baseUrl: http://127.0.0.1:1234
endpoint: /v1/chat/completions
model: empty
apiKey: empty
reasoningEffort: empty (endpoint default)
suggestionCount: 3
showSelectionChip: true
```

Use an explicit migration function rather than shallow `Object.assign`. It must:

- restore missing nested defaults
- clamp suggestion count to 1 through 5
- validate reasoning effort against supported values
- validate action names and prompts
- generate IDs for actions that lack them
- discard malformed stored values

The API key is stored as plaintext in plugin `data.json`. Disclose that syncing the `.obsidian` directory may sync the key.

## Obsidian integration

Use public Obsidian APIs where available:

- `Plugin.addCommand`
- `Plugin.registerEditorExtension`
- `Plugin.registerView`
- `Plugin.registerEvent`
- `Editor.getRange`
- `Editor.getCursor`
- `Editor.posToOffset`
- `Editor.offsetToPos`
- `Editor.transaction`
- `requestUrl`
- vault rename and delete events
- workspace active-leaf changes
- editor menu events

Use a CodeMirror 6 tooltip extension for selection anchoring and scroll tracking. Keep CodeMirror-specific details isolated in the popover implementation.

Do not use `EditorSuggest`. It is intended for typeahead suggestions on cursor input, not selection actions.

### Commands

Use stable command IDs:

```text
open-assistant
suggest-alternatives
run-action
fill-blanks
open-document-context
```

Command availability must reflect editor state:

- selection actions require a non-empty selection
- Fill blanks requires an active Markdown editor and at least one valid marker
- Document context requires an active file

Do not dynamically register a command for every user-defined action. **Run action** can open the shared action chooser.

## LLM request contract

Join base URL and endpoint safely and send:

```http
POST /v1/chat/completions
Content-Type: application/json
Authorization: Bearer <api-key>
```

Omit Authorization when the API key is empty.

```json
{
  "model": "configured-model",
  "messages": [
    { "role": "system", "content": "..." },
    { "role": "user", "content": "..." }
  ]
}
```

Do not use streaming, provider SDKs, OpenAI `n`, or provider-specific response-format options in the MVP.

Use `requestUrl({ throw: false })` and normalize HTTP and response errors.

## Prompt construction

Every request is assembled from structured parts:

```ts
interface PromptParts {
  action: string;
  target: string;
  document: string;
  context: string;
  output: 'suggestions' | 'fills';
  suggestionCount?: number;
}
```

Suggested user message structure:

```text
ACTION
{built-in or user-defined instruction}

TARGET
{selected text or blank manifest}

DOCUMENT
{complete active note or scaffold}

CONTEXT
{document-specific context or "None supplied"}

OUTPUT INSTRUCTIONS
{plugin-owned response contract}
```

For selection operations, mark the target inside the complete document so the model can preserve grammatical fit.

User-defined prompts occupy ACTION only. They cannot replace OUTPUT INSTRUCTIONS, which always appear last.

### Suggestion output

Request:

```json
{
  "suggestions": ["alternative one", "alternative two", "alternative three"]
}
```

Normalize by:

- trimming whitespace
- removing empty values
- deduplicating
- dropping exact copies of the original selection
- limiting results to the configured count

### Fill output

Request:

```json
{
  "fills": {
    "b1": "content for the first marker",
    "b2": "content for the second marker"
  }
}
```

Require every requested ID exactly once. Reject missing fills, non-string values, excessive lengths, and output containing new fill markers.

## Selection and request safety

### Captured selection

```ts
interface SelectionSession {
  requestId: number;
  filePath: string;
  editor: Editor;
  from: EditorPosition;
  to: EditorPosition;
  originalText: string;
}
```

Before replacement, verify:

1. The invoking editor still exists.
2. The associated file path is unchanged or was updated by a known rename event.
3. `editor.getRange(from, to)` equals `originalText`.

If any check fails, close the popover and show:

```text
The selected text changed, so the suggestion was not applied.
```

Do not search the note for another matching string in the MVP. Exact range validation is safer and easier to explain.

### Request races

Use a monotonically increasing request ID. A response may update the UI only when its ID matches the current loading state.

Closing the popover, switching files, starting another operation, or unloading the plugin invalidates the current ID. `requestUrl` cannot be aborted, so late responses are ignored.

### Fill application

Capture every raw marker and range before making the request. Before applying:

- verify the active file and invoking editor
- verify every captured range still contains its original marker
- verify every blank has a valid fill

Apply all replacements through one `editor.transaction`. If any validation fails, apply nothing.

## Blank parser

Parse `{{description}}` markers while excluding:

- YAML frontmatter
- fenced code blocks
- inline code spans

Validation:

- labels cannot be empty
- markers cannot nest
- malformed markers produce an error
- cap the number of blanks per request
- repeated labels are allowed because positional IDs are authoritative

A reasonable internal cap is 20 blanks and 2,000 generated characters per blank. These limits need not appear in the initial settings UI.

## Error handling

Normalize errors into:

```ts
type AssistantError =
  | { kind: 'config'; message: string }
  | { kind: 'network'; message: string }
  | { kind: 'timeout'; message: string }
  | { kind: 'http'; status: number; message: string }
  | { kind: 'parse'; message: string }
  | { kind: 'empty'; message: string }
  | { kind: 'stale'; message: string }
  | { kind: 'safety'; message: string };
```

User-facing examples:

- Missing model: `Choose a model in Writing Assistant settings.`
- Connection failure: `Could not reach the configured endpoint. Is the server running?`
- 401 or 403: `The endpoint rejected the API key.`
- 404: `Check the endpoint path and model name.`
- Timeout: `The model took too long to respond.`
- Parse failure: `The model did not return usable suggestions.`
- Stale selection: `The selected text changed, so nothing was replaced.`

Show errors inside the open popover. Use `Notice` for command failures when no assistant UI is open.

Add a **Test connection** button to settings. It should report success latency or a normalized error without logging request contents.

## Privacy and security

- Send note content only after an explicit user action.
- Read only the active note.
- Never scan the vault.
- Send the complete active note, selected target, and current document context for selection actions.
- Send the current scaffold and document context for Fill blanks.
- Disclose exactly what is sent in settings and README.
- Do not add telemetry.
- Do not execute remote code.
- Validate the configured base URL as HTTP or HTTPS.
- Render all model output through `textContent`, never `innerHTML`.
- Insert model output as plain text.
- Never log prompts, note content, context, responses, or API keys.

## Testing strategy

### Unit tests

Use Vitest for pure modules.

#### Settings migration

- missing nested sections
- malformed values
- limits and clamping
- actions missing IDs
- unknown fields

#### Prompt builder

- section ordering
- target marking
- empty context
- truncation boundaries
- output instructions remain last
- user action text cannot remove the output contract

#### Suggestion parser

- expected JSON object
- raw string array
- fenced JSON
- numbered and bulleted alternatives
- malformed output
- empty results
- duplicates
- original-text filtering

#### Blank parser and fill parser

- multiple markers
- duplicate labels
- adjacent markers
- frontmatter exclusion
- fenced-code exclusion
- inline-code exclusion
- malformed markers
- missing fill IDs
- extra fill IDs
- unsafe fill text
- transactional edit planning

#### LLM client

Use an injected or mocked transport to test:

- successful OpenAI-compatible response
- missing choices
- missing message content
- HTTP error mapping
- network failure
- timeout behavior

### Manual test matrix

1. Configure a local endpoint and test the connection.
2. Suggest alternatives and accept the second result.
3. Undo restores the original text in one step.
4. Switch notes during a delayed request and verify nothing applies.
5. Edit selected text during a delayed request and verify nothing applies.
6. Create, reorder, edit, and run a custom action.
7. Add context, reload Obsidian, and verify it persists.
8. Rename and delete notes and verify context storage follows correctly.
9. Fill several blanks and confirm scaffold text remains byte-for-byte unchanged outside marker ranges.
10. Undo restores all markers in one step.
11. Return malformed JSON and verify no fill is applied.
12. Complete Suggest with keyboard controls only.
13. Disable the selection chip and use commands and the editor menu.
14. Test source mode and live preview.
15. Verify narrow-pane and mobile bottom-sheet layout.

## Incremental build order

### Phase 1: Plugin scaffold and settings

- Create the Obsidian plugin scaffold.
- Set the plugin name to **Inline Writing Assistant**.
- Set the plugin ID to `inline-writing-assistant`.
- Remove sample commands and UI.
- Implement settings schema, migration, and settings tab.
- Add endpoint validation and Test connection.

Exit criteria:

- Plugin loads and unloads cleanly.
- Settings persist across reloads.
- A compatible endpoint can be tested successfully.

### Phase 2: LLM and prompt core

- Implement OpenAI-compatible request transport.
- Implement typed error normalization.
- Implement prompt builders and parsers.
- Add unit tests.

Exit criteria:

- Pure tests pass.
- A development command can request and parse alternatives without editing the note.

### Phase 3: Safe headless Suggest

- Capture the current selection.
- Build document context around it.
- Request suggestions.
- Apply a chosen canned result through the guarded transaction path.
- Verify one-step undo and stale-selection refusal.

Exit criteria:

- The critical editor write path is safe before popover work begins.

### Phase 4: Inline popover

- Implement the CodeMirror tooltip.
- Implement action, loading, result, and error states.
- Add keyboard scope and accessibility semantics.
- Add request ID invalidation.
- Add commands and editor-menu integration.

Exit criteria:

- Suggest alternatives works end to end inside the editor.
- Mouse and keyboard flows both work.

### Phase 5: User-defined actions

- Add action CRUD.
- Add up and down reordering.
- Seed editable starter actions.
- Run all actions through the shared request path.

Exit criteria:

- Users can create, edit, delete, reorder, and invoke actions.

### Phase 6: Document context

- Implement context storage.
- Handle rename and delete events.
- Add the context `ItemView`.
- Include context in prompts.
- Show context presence in the assistant UI.

Exit criteria:

- Context remains associated with its note across reload and rename.

### Phase 7: Fill blanks

- Implement namespaced marker parsing.
- Implement blank prompt and strict parser.
- Add preview UI.
- Apply fills atomically with complete validation.

Exit criteria:

- Multiple blanks fill correctly.
- Cancel makes no changes.
- Any stale or invalid marker prevents all changes.
- One undo restores every marker.

### Phase 8: Selection chip and release polish

- Add the debounced selection chip.
- Add the disable-chip setting.
- Complete accessibility and narrow-screen passes.
- Add privacy documentation and backend setup examples.
- Run the complete manual matrix.

Exit criteria:

- All MVP success criteria pass in a clean test vault.
- Build and lint complete without errors.

## Explicit follow-ups

Keep these outside the MVP:

- streaming
- multiple providers
- provider-specific APIs
- per-action model or generation settings
- conversation UI
- vault search or RAG
- cross-note memory
- style learning
- suggestion history
- multi-cursor editing
- word-at-cursor fallback
- individual blank regeneration
- inline fill diffs
- drag-and-drop action ordering
- configurable blank delimiters
- coding-agent transcript imports
- keychain storage

## Recommended starting sequence

Start with Phases 1 through 3. Prove configuration, request parsing, exact-range validation, and one-step undo against a real local endpoint before investing in the inline UI. The popover, custom actions, context, and Fill blanks all depend on that operation pipeline and should reuse it without introducing alternate write paths.
