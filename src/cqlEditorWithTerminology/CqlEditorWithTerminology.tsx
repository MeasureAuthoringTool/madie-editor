import React, { useState } from "react";
import MadieCqlEditor, {
  EditorPropsType,
} from "../madieCqlEditor/MadieCqlEditor";
import { Allotment } from "allotment";
import "allotment/dist/style.css";
import "./CqlEditorWithTerminology.scss";
import CqlBuilderPanel from "../CqlBuilderPanel/CqlBuilderPanel";
import ExpansionIcon from "@mui/icons-material/KeyboardTabOutlined";
import { IconButton } from "@mui/material";
import Search from "@mui/icons-material/Search";
import ServiceContext from "../api/ServiceContext";

const CqlEditorWithTerminology = ({
  serviceConfig,
  value,
  onChange,
  handleCodeDelete,
  handleDefinitionDelete,
  handleApplyCode,
  handleApplyParameter,
  handleParameterEdit,
  handleParameterDelete,
  handleApplyValueSet,
  handleApplyDefinition,
  handleApplyLibrary,
  handleEditLibrary,
  handleDeleteLibrary,
  handleDefinitionEdit,
  handleApplyFunction,
  handleFunctionDelete,
  handleFunctionEdit,
  height,
  parseDebounceTime = 1500,
  inboundAnnotations,
  inboundErrorMarkers,
  readOnly = false,
  validationsEnabled = true,
  setOutboundAnnotations,
  measureStoreCql,
  cqlMetaData,
  measureModel,
  setEditorVal,
  setIsCQLUnchanged,
  isCQLUnchanged,
  resetCql,
  getCqlDefinitionReturnTypes,
  hasCqlError,
  onInlineCommentControllerReady,
  onInlineCommentAnchorsChange,
  onInlineCommentSelect,
}: EditorPropsType) => {
  const [expanded, setExpanded] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return !params.has("tab");
  });

  const toggleSearch = () => {
    // Fire the event that MonacoCqlEditor listens for to open the find widget.
    window.dispatchEvent(new Event("toggleEditorSearchBox"));
  };
  return (
    <ServiceContext.Provider value={serviceConfig}>
      <div className="allotment-wrapper" id="cql-editor-with-terminology">
        <Allotment defaultSizes={[175, 125]} vertical={false}>
          <Allotment.Pane>
            <div id="header-editor-row">
              <IconButton
                data-testid="editor-search-button"
                aria-label="search button"
                style={{
                  color: "#0073c8",
                }}
                onClick={toggleSearch}
              >
                <Search />
              </IconButton>
              {expanded && (
                <IconButton
                  data-testid="expanded-button"
                  aria-label="editor-expanded"
                  style={{
                    color: "#0073c8",
                  }}
                  onClick={() => {
                    setExpanded(false);
                  }}
                >
                  <ExpansionIcon
                    style={{
                      transform: "rotate(180deg)",
                    }}
                  />
                </IconButton>
              )}
            </div>
            <div className="left-panel">
              <div className="panel-content">
                {/* needs to be difference between parent and sibling */}
                <MadieCqlEditor
                  value={value}
                  onChange={onChange}
                  height={height}
                  parseDebounceTime={parseDebounceTime}
                  inboundAnnotations={inboundAnnotations}
                  inboundErrorMarkers={inboundErrorMarkers}
                  readOnly={readOnly}
                  validationsEnabled={validationsEnabled}
                  setOutboundAnnotations={setOutboundAnnotations}
                  onInlineCommentControllerReady={
                    onInlineCommentControllerReady
                  }
                  onInlineCommentAnchorsChange={onInlineCommentAnchorsChange}
                  onInlineCommentSelect={onInlineCommentSelect}
                />
              </div>
            </div>
          </Allotment.Pane>
          {!expanded && (
            <Allotment.Pane>
              <CqlBuilderPanel
                makeExpanded={() => {
                  setExpanded(true);
                  const url = new URL(window.location.href);
                  url.searchParams.delete("tab");
                  window.history.replaceState({}, "", url.toString());
                }}
                canEdit={!readOnly}
                measureStoreCql={measureStoreCql}
                cqlMetaData={cqlMetaData}
                measureModel={measureModel}
                handleCodeDelete={handleCodeDelete}
                setEditorVal={setEditorVal}
                setIsCQLUnchanged={setIsCQLUnchanged}
                isCQLUnchanged={isCQLUnchanged}
                editorVal={value}
                handleApplyCode={handleApplyCode}
                handleApplyParameter={handleApplyParameter}
                handleParameterEdit={handleParameterEdit}
                handleParameterDelete={handleParameterDelete}
                handleApplyValueSet={handleApplyValueSet}
                handleApplyDefinition={handleApplyDefinition}
                handleDefinitionEdit={handleDefinitionEdit}
                handleDefinitionDelete={handleDefinitionDelete}
                handleApplyLibrary={handleApplyLibrary}
                handleEditLibrary={handleEditLibrary}
                handleDeleteLibrary={handleDeleteLibrary}
                handleApplyFunction={handleApplyFunction}
                handleFunctionDelete={handleFunctionDelete}
                handleFunctionEdit={handleFunctionEdit}
                resetCql={resetCql}
                getCqlDefinitionReturnTypes={getCqlDefinitionReturnTypes}
                hasCqlError={hasCqlError}
              />
            </Allotment.Pane>
          )}
        </Allotment>
      </div>
    </ServiceContext.Provider>
  );
};

export default CqlEditorWithTerminology;
