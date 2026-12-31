import * as monaco from "monaco-editor";

export type InlineCommentAnchor =
  | { commentId: string; status: "attached"; lineNumber: number }
  | {
      commentId: string;
      status: "deleted" | "unresolved";
      lastKnownLineNumber: number;
    };

export interface InlineCommentController {
  setAnchors(anchors: InlineCommentAnchor[]): void;
  getAnchors(): InlineCommentAnchor[];
  getCurrentLineNumber(): number | null;
  revealComment(commentId: string): boolean;
}

type TrackedAnchor = {
  anchor: InlineCommentAnchor;
  decorationId?: string;
};

// A line is removed only when its content and an adjacent line break are
// consumed. Clearing the text without removing the line keeps the anchor.
const removesLine = (
  change: monaco.editor.IModelContentChange,
  line: number,
  lineCount: number,
  lineMaxColumn: number,
  previousLineMaxColumn: number
): boolean => {
  const { startLineNumber, startColumn, endLineNumber, endColumn } =
    change.range;
  return (
    (startLineNumber <= line &&
      (startLineNumber < line || startColumn === 1) &&
      endLineNumber > line) ||
    (lineMaxColumn === 1 &&
      line > 1 &&
      startLineNumber === line - 1 &&
      startColumn === previousLineMaxColumn &&
      endLineNumber === line &&
      endColumn === 1) ||
    (line === lineCount &&
      line > 1 &&
      startLineNumber < line &&
      (startLineNumber < line - 1 || startColumn <= previousLineMaxColumn) &&
      endLineNumber === line &&
      endColumn >= lineMaxColumn &&
      (lineMaxColumn > 1 ||
        startLineNumber < line - 1 ||
        startColumn === previousLineMaxColumn))
  );
};

export const createInlineCommentController = (
  editor: monaco.editor.IStandaloneCodeEditor,
  onChange: (anchors: InlineCommentAnchor[]) => void,
  onSelect: (commentIds: string[], lineNumber: number) => void
): InlineCommentController & monaco.IDisposable => {
  const model = editor.getModel();
  if (!model) {
    throw new Error("Inline comments require a Monaco editor model");
  }

  let tracked: TrackedAnchor[] = [];
  let lineCount = model.getLineCount();
  let previousColumns = new Map<number, number>();
  let modelChanged = false;
  let diagnosticSequence = 0;

  const snapshotLocations = () =>
    tracked.map(({ anchor, decorationId }) => {
      const range =
        decorationId && !modelChanged && !model.isDisposed()
          ? model.getDecorationRange(decorationId)
          : null;
      const lineNumber = range?.startLineNumber;
      const lineMaxColumn = lineNumber
        ? model.getLineMaxColumn(lineNumber)
        : null;
      return {
        anchor: { ...anchor },
        decorationId: decorationId ?? null,
        range: range
          ? {
              startLineNumber: range.startLineNumber,
              startColumn: range.startColumn,
              endLineNumber: range.endLineNumber,
              endColumn: range.endColumn,
              startOffset: model.getOffsetAt({
                lineNumber: range.startLineNumber,
                column: range.startColumn,
              }),
              endOffset: model.getOffsetAt({
                lineNumber: range.endLineNumber,
                column: range.endColumn,
              }),
            }
          : null,
        line:
          lineNumber && lineMaxColumn
            ? {
                lineNumber,
                text: model.getLineContent(lineNumber),
                startColumn: 1,
                maxColumn: lineMaxColumn,
                utf16Length: lineMaxColumn - 1,
                empty: lineMaxColumn === 1,
                startOffset: model.getOffsetAt({ lineNumber, column: 1 }),
                endOffset: model.getOffsetAt({
                  lineNumber,
                  column: lineMaxColumn,
                }),
              }
            : null,
      };
    });

  const describeTargets = (): string =>
    tracked
      .map(({ anchor }) => {
        if (anchor.status !== "attached") {
          return `${
            anchor.commentId
          } -> ${anchor.status.toUpperCase()} (was line ${
            anchor.lastKnownLineNumber
          })`;
        }
        const text =
          modelChanged || model.isDisposed()
            ? ""
            : ` ${JSON.stringify(model.getLineContent(anchor.lineNumber))}`;
        return `${anchor.commentId} -> line ${anchor.lineNumber}${text}`;
      })
      .join("; ") || "no inline comment placed";

  let previousLocations = snapshotLocations();
  const logDiagnostics = (event: string, details: object = {}) => {
    const cursor = editor.getPosition();
    const modelDisposed = model.isDisposed();
    // Serialize now: DevTools otherwise shows live objects after later edits.
    // eslint-disable-next-line no-console -- Prototype anchor-placement diagnostics.
    console.log(
      `[MADiE inline-comments] ${event} | ${describeTargets()}`,
      JSON.stringify({
        event,
        sequence: ++diagnosticSequence,
        timestamp: new Date().toISOString(),
        modelId: model.id,
        versionId: model.getVersionId(),
        alternativeVersionId: model.getAlternativeVersionId(),
        modelChanged,
        modelDisposed,
        lineCount: modelDisposed ? null : model.getLineCount(),
        utf16Length: modelDisposed ? null : model.getValueLength(),
        cursor,
        cursorOffset:
          cursor && !modelChanged && !modelDisposed
            ? model.getOffsetAt(cursor)
            : null,
        anchors: snapshotLocations(),
        ...details,
      })
    );
  };
  logDiagnostics("controller-created");

  const rememberColumns = () => {
    lineCount = model.getLineCount();
    previousColumns = new Map();
    tracked.forEach(({ anchor }) => {
      if (anchor.status === "attached") {
        previousColumns.set(
          anchor.lineNumber,
          model.getLineMaxColumn(anchor.lineNumber)
        );
        if (anchor.lineNumber > 1) {
          previousColumns.set(
            anchor.lineNumber - 1,
            model.getLineMaxColumn(anchor.lineNumber - 1)
          );
        }
      }
    });
  };

  const getAnchors = (): InlineCommentAnchor[] =>
    tracked.map(({ anchor }) => ({ ...anchor }));

  const setAnchors = (anchors: InlineCommentAnchor[]) => {
    if (modelChanged) {
      throw new Error(
        "Cannot set inline comments after the editor model changes"
      );
    }
    const ids = new Set<string>();
    anchors.forEach((anchor) => {
      if (!anchor.commentId || ids.has(anchor.commentId)) {
        throw new Error("Inline comment IDs must be nonempty and unique");
      }
      ids.add(anchor.commentId);
      if (
        anchor.status !== "attached" &&
        anchor.status !== "deleted" &&
        anchor.status !== "unresolved"
      ) {
        throw new Error(`Invalid status for comment ${anchor.commentId}`);
      }
      if (
        anchor.status === "attached" &&
        (!Number.isInteger(anchor.lineNumber) ||
          anchor.lineNumber < 1 ||
          anchor.lineNumber > model.getLineCount())
      ) {
        throw new Error(`Invalid line for comment ${anchor.commentId}`);
      }
      if (
        anchor.status !== "attached" &&
        (!Number.isInteger(anchor.lastKnownLineNumber) ||
          anchor.lastKnownLineNumber < 1)
      ) {
        throw new Error(
          `Invalid last known line for comment ${anchor.commentId}`
        );
      }
    });
    const attached = anchors.filter(
      (
        anchor
      ): anchor is Extract<InlineCommentAnchor, { status: "attached" }> =>
        anchor.status === "attached"
    );
    const decorationIds = model.deltaDecorations(
      tracked.flatMap(({ decorationId }) =>
        decorationId ? [decorationId] : []
      ),
      attached.map((anchor) => ({
        range: new monaco.Range(anchor.lineNumber, 1, anchor.lineNumber, 1),
        options: {
          stickiness:
            monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          glyphMarginClassName: "madie-cql-glyph-comment",
          glyphMargin: { position: monaco.editor.GlyphMarginLane.Right },
          glyphMarginHoverMessage: { value: "Show inline comments" },
          isWholeLine: true,
        },
      }))
    );
    let index = 0;
    tracked = anchors.map((anchor) => ({
      anchor: { ...anchor },
      decorationId:
        anchor.status === "attached" ? decorationIds[index++] : undefined,
    }));
    rememberColumns();
    logDiagnostics("anchors-set", {
      before: previousLocations,
      requestedAnchors: anchors.map((anchor) => ({ ...anchor })),
    });
    previousLocations = snapshotLocations();
  };

  const contentSubscription = model.onDidChangeContent((event) => {
    const before = previousLocations;
    const previousLineCount = lineCount;
    let changed = false;
    tracked.forEach((entry) => {
      const { anchor, decorationId } = entry;
      if (anchor.status !== "attached") return;
      const removed = event.changes.find((change) =>
        removesLine(
          change,
          anchor.lineNumber,
          lineCount,
          previousColumns.get(anchor.lineNumber) ?? 1,
          previousColumns.get(anchor.lineNumber - 1) ?? 1
        )
      );
      const range = decorationId && model.getDecorationRange(decorationId);
      if (event.isFlush || removed || !range) {
        entry.anchor = {
          commentId: anchor.commentId,
          status:
            event.isFlush || !removed || removed.text
              ? "unresolved"
              : "deleted",
          lastKnownLineNumber: anchor.lineNumber,
        };
        if (decorationId && !event.isFlush) {
          model.deltaDecorations([decorationId], []);
        }
        entry.decorationId = undefined;
        changed = true;
      } else if (range.startLineNumber !== anchor.lineNumber) {
        entry.anchor = { ...anchor, lineNumber: range.startLineNumber };
        changed = true;
      }
    });
    rememberColumns();
    logDiagnostics("model-edited", {
      before,
      previousLineCount,
      associationsChanged: changed,
      notifiedHost: changed,
      editVersionId: event.versionId,
      isFlush: event.isFlush,
      isUndoing: event.isUndoing,
      isRedoing: event.isRedoing,
      eolLength: event.eol?.length,
      changes: event.changes.map((change) => ({
        range: {
          startLineNumber: change.range.startLineNumber,
          startColumn: change.range.startColumn,
          endLineNumber: change.range.endLineNumber,
          endColumn: change.range.endColumn,
        },
        rangeOffset: change.rangeOffset,
        rangeLength: change.rangeLength,
        removedEndOffset: change.rangeOffset + change.rangeLength,
        insertedText: change.text,
        insertedUtf16Length: change.text.length,
        insertedLineBreakCount: (change.text.match(/\r\n|\r|\n/g) ?? []).length,
        utf16LengthDelta: change.text.length - change.rangeLength,
      })),
    });
    previousLocations = snapshotLocations();
    if (changed) onChange(getAnchors());
  });

  let commentSequence = 0;
  const addComment = (lineNumber: number): string => {
    let commentId: string;
    do {
      commentId = `inline-comment-${++commentSequence}`;
    } while (tracked.some(({ anchor }) => anchor.commentId === commentId));
    setAnchors([
      ...getAnchors(),
      { commentId, status: "attached", lineNumber },
    ]);
    return commentId;
  };

  const mouseSubscription = editor.onMouseDown((event) => {
    const { target } = event;
    if (
      modelChanged ||
      !event.event.leftButton ||
      (target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
        target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS) ||
      target.detail.isAfterLines
    )
      return;
    const { lineNumber } = target.position;
    const ids = tracked
      .filter(
        ({ anchor }) =>
          anchor.status === "attached" && anchor.lineNumber === lineNumber
      )
      .map(({ anchor }) => anchor.commentId);
    const added = !ids.length;
    if (added) ids.push(addComment(lineNumber));
    logDiagnostics(added ? "gutter-click-added" : "gutter-click-selected", {
      commentIds: ids,
      lineNumber,
    });
    if (added) onChange(getAnchors());
    onSelect(ids, lineNumber);
  });

  // Fires before the model changes; "model-edited" reports the result.
  const keySubscription = editor.onKeyDown((event) => {
    const { key, code, ctrlKey, metaKey, shiftKey, altKey } =
      event.browserEvent;
    logDiagnostics(`key-down ${JSON.stringify(key)}`, {
      key,
      code,
      ctrlKey,
      metaKey,
      shiftKey,
      altKey,
    });
  });

  const modelSubscription = editor.onDidChangeModel(() => {
    modelChanged = true;
    let changed = false;
    tracked.forEach((entry) => {
      if (entry.anchor.status === "attached") {
        entry.anchor = {
          commentId: entry.anchor.commentId,
          status: "unresolved",
          lastKnownLineNumber: entry.anchor.lineNumber,
        };
        changed = true;
      }
    });
    model.deltaDecorations(
      tracked.flatMap(({ decorationId }) =>
        decorationId ? [decorationId] : []
      ),
      []
    );
    tracked.forEach((entry) => {
      entry.decorationId = undefined;
    });
    contentSubscription.dispose();
    logDiagnostics("model-switched", {
      before: previousLocations,
      nextModelId: editor.getModel()?.id ?? null,
    });
    previousLocations = snapshotLocations();
    if (changed) onChange(getAnchors());
  });

  return {
    setAnchors,
    getAnchors: () => {
      logDiagnostics("anchors-read");
      return getAnchors();
    },
    getCurrentLineNumber: () => {
      logDiagnostics("current-line-read");
      return editor.getPosition()?.lineNumber ?? null;
    },
    revealComment: (commentId) => {
      const entry = tracked.find(
        ({ anchor }) => anchor.commentId === commentId
      );
      if (!entry || entry.anchor.status !== "attached") {
        logDiagnostics("reveal-unavailable", { commentId });
        return false;
      }
      editor.revealLineInCenter(entry.anchor.lineNumber);
      editor.setPosition({ lineNumber: entry.anchor.lineNumber, column: 1 });
      editor.focus();
      logDiagnostics("comment-revealed", { commentId });
      return true;
    },
    dispose: () => {
      logDiagnostics("controller-disposed");
      contentSubscription.dispose();
      mouseSubscription.dispose();
      keySubscription.dispose();
      modelSubscription.dispose();
      if (!model.isDisposed()) {
        model.deltaDecorations(
          tracked.flatMap(({ decorationId }) =>
            decorationId ? [decorationId] : []
          ),
          []
        );
      }
      tracked = [];
    },
  };
};
