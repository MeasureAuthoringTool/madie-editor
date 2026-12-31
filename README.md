# madie-editor

This is a single-spa Application responsible for the MADiE application's editor

## Building the npm package

This project is consumed as an npm package; it does not need a development
server. Use `npm run build:dev` for a development bundle or `npm run build:local`
to build and create a package archive. The existing entry points and exports
are unchanged.

The CQL builder uses Tailwind 4 utility classes with the `me:` prefix to avoid
collisions with consuming applications. PostCSS compiles the utilities, and the
package entry point imports the generated stylesheet into the JavaScript bundle.
Consumers do not need Tailwind, a separate CSS import, or source scanning.
Preflight is excluded so the package does not reset the application's styles.

The custom `bg-slate` color remains `#ededed`. The `editor-space-x-5` utility
preserves the previous sibling margins and hidden-child behavior rather than
adopting Tailwind 4's changed `space-x-*` behavior. Utilities are unlayered to
remain effective alongside existing unlayered component styles.
Run `npm run test:styles` to verify utility coverage and stylesheet isolation.
Tailwind 4 targets modern browsers (Chrome 111+, Safari 16.4+, Firefox 128+).

The `assert` and `process` development dependencies provide the browser
polyfills needed by the ANTLR parser and its utilities. They replace reliance
on the unused Node polyfill plugin and the consuming application's polyfills.

## Usage

```js
import React, { useState } from "react";
import { MadieEditor } from "@madie/madie-editor";

const Usage = () => {
  const [content, setContent] = useState("");

  const handleChange = (nextValue) => {
    setContent(nextValue);
  };

  return (
    <div>
      <MadieEditor value={content} onChange={handleChange} />
    </div>
  );
};
```

## Props

Common props you may want to include:

- `parseDebounceTime` - debounce time to invoke parser in milliseconds (default 1500ms)
- `onChange`\* - subscribe to change events
- `value`\* - control the current value

`*` - denotes a required prop

## Inline comment tracking prototype

This proof of concept is **on by default** in `MadieCqlEditor` and
`MadieTerminologyEditor`. Left-click a line number or the glyph margin to place
a marker on that line. Keystrokes and edits are then logged to the console with
the line each marker is expected to target. It tracks comment IDs, not comment
text or threads. The host still owns the Comments panel, comment storage,
permissions, and save workflow.

Markers live only as long as the editor instance. They are lost on reload or
remount (for example, `madie-measure` remounts the editor while saving).
Replacing the whole value (for example, discarding changes) marks them
`unresolved`.

### Testing in madie-measure

```sh
# in madie-editor
npm run build:local
# in madie-measure, then restart its dev server
rm -rf node_modules/@madie/madie-editor
npm install ../madie-editor/madie-madie-editor-<version>.tgz --no-save
```

### Research findings

Monaco's tracked decorations follow edits in the current text model, including
insertions above a line, and do not depend on the line's contents. A zero-width
decoration at column 1 with `NeverGrowsWhenTypingAtEdges` also works for
duplicate and blank lines. The prototype uses a separate right-hand glyph
margin lane so validation indicators do not replace comment indicators.
It observes content changes as well: a decoration alone cannot tell whether its
original line was deleted, and decoration IDs cannot be persisted across model
recreation. Monaco's [versioned public API declarations](https://unpkg.com/monaco-editor@0.53.0/monaco.d.ts)
describe range stickiness, content-change ranges, flushes, and glyph lanes;
the [Monaco README](https://github.com/microsoft/monaco-editor#concepts)
describes the model lifecycle.

For ordinary in-model edits, decoration tracking plus change events is preferable
to diffing all text on every keystroke. A diff may help reconcile changes made
outside the model, but cannot reliably distinguish identical lines or blank
lines without additional identity/history. Do not silently attach a comment
based only on matching text or a stale line number. A server revision mismatch,
external edit, or wholesale model replacement needs revision-aware
reconciliation and, when ambiguous, an explicit user reattachment.

The prototype marks an anchor `deleted` when an edit removes the entire line
and an adjacent line break; clearing the text while leaving the line keeps the
anchor. Replacements that consume a line and its boundary are marked
`unresolved`, as are model flushes and model switches. Lines split at column 1 stay associated with the original
content after the inserted newline; other splits stay associated with the first
part. Line joins, adjacent blank lines, cut/paste, and full-document replacements
can be inherently ambiguous. A deleted or unresolved anchor is not
automatically restored by undo or matched to pasted text: the host must offer
explicit reattachment. No approach based solely on a text snapshot can infer
intent for all such edits.

### Host integration contract

All line numbers are **1-based**. Persist anchors alongside the comment thread
and the exact CQL revision they describe:

```ts
type InlineCommentAnchor =
  | { commentId: string; status: "attached"; lineNumber: number }
  | {
      commentId: string;
      status: "deleted" | "unresolved";
      lastKnownLineNumber: number;
    };
```

1. Supply `onInlineCommentControllerReady` to get the controller. Once the
   editor is ready and the matching CQL revision is loaded, call
   `controller.setAnchors(anchors)`. On unmount the callback receives `null`;
   discard the controller. An editor model switch invalidates it: remount the
   editor and hydrate again. Never hydrate saved anchors against a different
   revision without reconciliation.
2. To create a comment, use `controller.getCurrentLineNumber()` to capture the
   current editor line (including an empty line). Create a stable, unique
   comment/thread ID and call `setAnchors` with the full updated list, adding
   `{ commentId, status: "attached", lineNumber }`. Also use `setAnchors` for
   thread removal and explicit reattachment. It validates IDs and line numbers;
   it does not emit a change callback. Do not call it on every render.
3. Keep the latest snapshot from `onInlineCommentAnchorsChange` in the host's
   draft state. It fires after an edit changes any anchor, including when a
   commented line is deleted. Persist the CQL and that snapshot **atomically
   against the same revision**, with conflict detection; otherwise a reload can
   associate comments with the wrong lines. Handle save failures, unsaved
   changes, discarded edits, and concurrent authors in the host. A snapshot can
   also be read synchronously using `controller.getAnchors()`.
4. On `onInlineCommentSelect(commentIds, lineNumber)`, open the Comments panel
   and identify the returned threads; several comments may share one line.
   For panel-to-editor navigation, call `controller.revealComment(commentId)`;
   `false` means no attached destination exists. Show deleted and unresolved
   comments in the panel with their status and a reattach action instead of
   navigating to `lastKnownLineNumber`. Provide an accessible keyboard action in
   the host to open comments for the editor's current line; the gutter glyph
   itself is mouse-operated.

Each edit inspects the active anchors and the edit's change ranges, rather than
diffing the document: approximately O(anchors × changes) plus Monaco's own
tracking. Snapshot creation and host notifications occur only when an anchor
changes. In a local browser smoke test, 20 newline insertions at the beginning
of a 2,000-line model with 500 anchors averaged about 0.6 ms per synchronous
model edit; this is illustrative, not a production benchmark, and excludes
network saves and a real Comments panel. Profile realistic documents, bulk
edits, rendering, and save workloads before production use.

### Prototype console diagnostics

Filter the browser console for `[MADiE inline-comments]`. Each message starts
with the event and the expected target line of every marker, followed by an
immutable JSON snapshot with a sequence number, timestamp, model ID, Monaco version IDs,
cursor position, document length, and all comment IDs/statuses.

`anchors-set` records requested placement. `model-edited` compares `before`
with current `anchors`, including each decoration's exact range, line start/end
offsets, maximum column, and empty-line flag. Edit records include the replaced
range, old offset/length, inserted length, line-break count, and undo/redo/flush
flags. Even edits that leave the line number unchanged are logged so changes to
columns and offsets remain visible. Deleted/unresolved comments retain their
IDs and last known line; their current range is `null`, not a guessed location.
The preceding `before` snapshot preserves their former coordinates in the log.
Key presses (`key-down`, logged before the edit applies), reads, gutter clicks,
reveals, model switches, and disposal are logged too.

Lines and columns are **1-based**; offsets are **0-based UTF-16 code units**,
not bytes or Unicode code points. A line's end offset excludes its newline, and
its maximum column is its UTF-16 length plus one. Edit ranges/offsets describe
the **old** model; current anchor coordinates describe the **new** model.
Monaco version IDs are local editor history, not the server review revision.
These logs diagnose in-memory association only: they do not prove a review was
saved or survived a reload. Enable DevTools **Preserve log** to compare
controller hydration after navigation/reload. **Logs include typed keys,
inserted text, and marked CQL lines**, and verbose snapshots add overhead.
Remove these prototype logs before releasing to users.
