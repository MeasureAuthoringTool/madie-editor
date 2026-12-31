import * as monaco from "monaco-editor";
import {
  createInlineCommentController,
  InlineCommentAnchor,
} from "./inlineComments";

const setup = (lines: string[]) => {
  let contentHandler: (event: monaco.editor.IModelContentChangedEvent) => void;
  let mouseHandler: (event: monaco.editor.IEditorMouseEvent) => void;
  let modelHandler: () => void;
  let keyHandler: (event: monaco.IKeyboardEvent) => void;
  let nextId = 0;
  const decorations = new Map<string, number>();
  const model = {
    id: "test-model",
    isDisposed: () => false,
    getVersionId: () => 1,
    getAlternativeVersionId: () => 1,
    getValueLength: () => lines.join("\n").length,
    getOffsetAt: ({ lineNumber, column }) =>
      lines
        .slice(0, lineNumber - 1)
        .reduce((offset, line) => offset + line.length + 1, 0) +
      column -
      1,
    getLineCount: () => lines.length,
    getLineContent: (line: number) => lines[line - 1],
    getLineMaxColumn: (line: number) => lines[line - 1].length + 1,
    deltaDecorations: jest.fn((oldIds, newDecorations) => {
      oldIds.forEach((id: string) => decorations.delete(id));
      return newDecorations.map((decoration) => {
        const id = String(++nextId);
        decorations.set(id, decoration.range.startLineNumber);
        return id;
      });
    }),
    getDecorationRange: (id: string) => {
      const line = decorations.get(id);
      return line ? new monaco.Range(line, 1, line, 1) : null;
    },
    onDidChangeContent: (handler) => {
      contentHandler = handler;
      return { dispose: jest.fn() };
    },
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 2, column: 1 }),
    onMouseDown: (handler) => {
      mouseHandler = handler;
      return { dispose: jest.fn() };
    },
    onKeyDown: (handler) => {
      keyHandler = handler;
      return { dispose: jest.fn() };
    },
    onDidChangeModel: (handler) => {
      modelHandler = handler;
      return { dispose: jest.fn() };
    },
    revealLineInCenter: jest.fn(),
    setPosition: jest.fn(),
    focus: jest.fn(),
  };
  const onChange = jest.fn();
  const onSelect = jest.fn();
  const controller = createInlineCommentController(
    editor as unknown as monaco.editor.IStandaloneCodeEditor,
    onChange,
    onSelect
  );
  const edit = (
    nextLines: string[],
    change: Partial<monaco.editor.IModelContentChange>,
    movedLines: number[],
    isFlush = false
  ) => {
    lines.splice(0, lines.length, ...nextLines);
    Array.from(decorations.keys()).forEach((id, index) => {
      decorations.set(id, movedLines[index]);
    });
    contentHandler({
      changes: [change as monaco.editor.IModelContentChange],
      isFlush,
    } as monaco.editor.IModelContentChangedEvent);
  };
  return {
    controller,
    editor,
    model,
    onChange,
    onSelect,
    edit,
    click: (
      lineNumber: number,
      type = monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN,
      leftButton = true
    ) =>
      mouseHandler({
        event: { leftButton },
        target: {
          type,
          detail: { isAfterLines: false },
          position: { lineNumber, column: 1 },
        },
      } as unknown as monaco.editor.IEditorMouseEvent),
    pressKey: (key: string) =>
      keyHandler({
        browserEvent: { key },
      } as unknown as monaco.IKeyboardEvent),
    changeModel: () => modelHandler(),
  };
};

const attached = (
  commentId: string,
  lineNumber: number
): InlineCommentAnchor => ({
  commentId,
  status: "attached",
  lineNumber,
});

describe("inline comment tracking", () => {
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
  });

  it("places one marker per gutter-clicked line and logs its line on keys", () => {
    const { controller, click, pressKey, onChange, onSelect } = setup([
      "one",
      "two",
    ]);
    click(2, monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS);
    click(2);
    click(1, monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN, false);
    expect(controller.getAnchors()).toEqual([attached("inline-comment-1", 2)]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenLastCalledWith(["inline-comment-1"], 2);
    pressKey("a");
    expect(logSpy).toHaveBeenLastCalledWith(
      '[MADiE inline-comments] key-down "a" | inline-comment-1 -> line 2 "two"',
      expect.any(String)
    );
  });

  it("logs immutable before/after coordinates and retained deleted IDs", () => {
    const { controller, edit } = setup(["one", "", "two"]);
    controller.setAnchors([attached("blank", 2)]);
    edit(
      ["added", "one", "", "two"],
      {
        range: new monaco.Range(1, 1, 1, 1),
        rangeOffset: 0,
        rangeLength: 0,
        text: "added\n",
      },
      [3]
    );
    const insertionLog = JSON.parse(logSpy.mock.calls[2][1]);
    expect(insertionLog.event).toBe("model-edited");
    expect(insertionLog.before[0].line).toMatchObject({
      lineNumber: 2,
      startOffset: 4,
      endOffset: 4,
      maxColumn: 1,
    });
    expect(insertionLog.anchors[0].line).toMatchObject({
      lineNumber: 3,
      startOffset: 10,
      endOffset: 10,
      empty: true,
    });
    expect(insertionLog.changes[0]).toMatchObject({
      rangeOffset: 0,
      rangeLength: 0,
      insertedUtf16Length: 6,
      insertedLineBreakCount: 1,
      utf16LengthDelta: 6,
    });
    edit(
      ["added", "one", "two"],
      {
        range: new monaco.Range(3, 1, 4, 1),
        rangeOffset: 10,
        rangeLength: 1,
        text: "",
      },
      [3]
    );
    const deletionLog = JSON.parse(logSpy.mock.calls[3][1]);
    expect(deletionLog.anchors[0]).toMatchObject({
      anchor: { commentId: "blank", status: "deleted", lastKnownLineNumber: 3 },
      range: null,
      line: null,
    });
    expect(insertionLog.anchors[0].anchor.status).toBe("attached");
  });

  it("tracks duplicate and blank lines by decoration, and navigates by ID", () => {
    const { controller, editor, edit, click, onSelect, onChange } = setup([
      "same",
      "",
      "same",
    ]);
    controller.setAnchors([attached("blank", 2), attached("duplicate", 3)]);
    edit(
      ["inserted", "same", "", "same"],
      { range: new monaco.Range(1, 1, 1, 1), text: "inserted\n" },
      [3, 4]
    );
    expect(onChange).toHaveBeenLastCalledWith([
      attached("blank", 3),
      attached("duplicate", 4),
    ]);
    click(4);
    expect(onSelect).toHaveBeenCalledWith(["duplicate"], 4);
    expect(controller.revealComment("blank")).toBe(true);
    expect(editor.revealLineInCenter).toHaveBeenCalledWith(3);
    expect(controller.getCurrentLineNumber()).toBe(2);
  });

  it("retains deleted lines, including a blank last line, and does not navigate to them", () => {
    const { controller, edit, onChange } = setup(["same", "same", ""]);
    controller.setAnchors([attached("second", 2), attached("blank", 3)]);
    edit(
      ["same", ""],
      { range: new monaco.Range(2, 1, 3, 1), text: "" },
      [2, 2]
    );
    expect(controller.getAnchors()).toEqual([
      { commentId: "second", status: "deleted", lastKnownLineNumber: 2 },
      attached("blank", 2),
    ]);
    edit(["same"], { range: new monaco.Range(1, 5, 2, 1), text: "" }, [1]);
    expect(onChange).toHaveBeenLastCalledWith([
      { commentId: "second", status: "deleted", lastKnownLineNumber: 2 },
      { commentId: "blank", status: "deleted", lastKnownLineNumber: 2 },
    ]);
    expect(controller.revealComment("blank")).toBe(false);
  });

  it("retains an anchor when text is cleared without deleting its line", () => {
    const { controller, edit, onChange } = setup(["one", "two"]);
    controller.setAnchors([attached("a", 2)]);
    edit(["one", ""], { range: new monaco.Range(2, 1, 2, 4), text: "" }, [2]);
    expect(controller.getAnchors()).toEqual([attached("a", 2)]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("detects removal of a blank line through its preceding line break", () => {
    const { controller, edit } = setup(["one", "", "two"]);
    controller.setAnchors([attached("blank", 2)]);
    edit(["one", "two"], { range: new monaco.Range(1, 4, 2, 1), text: "" }, [
      1,
    ]);
    expect(controller.getAnchors()).toEqual([
      { commentId: "blank", status: "deleted", lastKnownLineNumber: 2 },
    ]);
  });

  it("marks wholesale replacements and model changes unresolved", () => {
    const { controller, edit, changeModel } = setup(["one", "two"]);
    controller.setAnchors([attached("a", 1), attached("b", 2)]);
    edit(
      ["replacement"],
      { range: new monaco.Range(1, 1, 2, 4), text: "replacement" },
      [1, 1]
    );
    expect(controller.getAnchors()).toEqual([
      { commentId: "a", status: "unresolved", lastKnownLineNumber: 1 },
      { commentId: "b", status: "unresolved", lastKnownLineNumber: 2 },
    ]);
    controller.setAnchors([attached("a", 1)]);
    changeModel();
    expect(controller.getAnchors()).toEqual([
      { commentId: "a", status: "unresolved", lastKnownLineNumber: 1 },
    ]);
    expect(() => controller.setAnchors([])).toThrow();
  });

  it("does not trust positions after a model flush", () => {
    const { controller, edit, onChange } = setup(["same", "same"]);
    controller.setAnchors([attached("a", 2)]);
    edit(
      ["same", "same"],
      { range: new monaco.Range(1, 1, 2, 5), text: "same\nsame" },
      [2],
      true
    );
    expect(onChange).toHaveBeenCalledWith([
      { commentId: "a", status: "unresolved", lastKnownLineNumber: 2 },
    ]);
  });

  it("rejects invalid anchors without destroying existing decorations", () => {
    const { controller } = setup(["one"]);
    controller.setAnchors([attached("a", 1)]);
    expect(() => controller.setAnchors([attached("a", 2)])).toThrow();
    expect(() =>
      controller.setAnchors([attached("a", 1), attached("a", 1)])
    ).toThrow();
    expect(controller.getAnchors()).toEqual([attached("a", 1)]);
  });
});
