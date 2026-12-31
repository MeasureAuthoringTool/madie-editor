import React from "react";
import { render } from "@testing-library/react";
import CqlEditorWithTerminology from "../cqlEditorWithTerminology/CqlEditorWithTerminology";
import { createInlineCommentController } from "./inlineComments";

jest.mock("@monaco-editor/react", () => {
  const React = require("react");
  const model = { id: "model", onDidChangeContent: jest.fn() };
  const editor = {
    getModel: () => model,
    getPosition: jest.fn(),
    setPosition: jest.fn(),
    onKeyDown: () => ({ dispose: jest.fn() }),
    onDidChangeCursorPosition: () => ({ dispose: jest.fn() }),
    createDecorationsCollection: () => ({ set: jest.fn(), clear: jest.fn() }),
    revealLineInCenter: jest.fn(),
  };
  return {
    __esModule: true,
    useMonaco: () => null,
    default: function MockEditor({ onMount }) {
      React.useEffect(() => onMount?.(editor, {}), []);
      return null;
    },
  };
});

jest.mock("./inlineComments", () => ({
  createInlineCommentController: jest.fn(),
}));

describe("inline comments integration", () => {
  it("exposes the controller and forwards change and selection events", () => {
    const controller = {
      setAnchors: jest.fn(),
      getAnchors: jest.fn(),
      getCurrentLineNumber: jest.fn(),
      revealComment: jest.fn(),
      dispose: jest.fn(),
    };
    (createInlineCommentController as jest.Mock).mockReturnValue(controller);
    const ready = jest.fn();
    const onChange = jest.fn();
    const onSelect = jest.fn();
    const { unmount } = render(
      <CqlEditorWithTerminology
        value=""
        onInlineCommentControllerReady={ready}
        onInlineCommentAnchorsChange={onChange}
        onInlineCommentSelect={onSelect}
      />
    );
    expect(ready).toHaveBeenCalledWith(controller);
    const [, notifyChange, notifySelect] = (
      createInlineCommentController as jest.Mock
    ).mock.calls[0];
    const anchors = [{ commentId: "a", status: "attached", lineNumber: 1 }];
    notifyChange(anchors);
    notifySelect(["a"], 1);
    expect(onChange).toHaveBeenCalledWith(anchors);
    expect(onSelect).toHaveBeenCalledWith(["a"], 1);
    unmount();
    expect(controller.dispose).toHaveBeenCalled();
    expect(ready).toHaveBeenLastCalledWith(null);
  });
});
