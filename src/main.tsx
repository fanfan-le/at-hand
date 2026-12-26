import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "./api";
import { Island } from "./components/Island";
import App from "./App";
import { ShotHost } from "./shot/Editor";
import { RecordHost } from "./record/RecordHost";
import { HoverTooltip } from "./components/HoverTooltip";
import "./index.css";
import "../assets/material.css";
import "./themes.css";
import "./vdi.css";
import "./desk.css";
import "./partner-themes.css";
import "./arcade.css";

const label = isTauriEnv() ? getCurrentWindow().label : "preview";
if (!isTauriEnv()) document.body.classList.add("browser-stage");
const isRecordWindow = label.startsWith("record-");
const enableHoverTooltip = label !== "island" && label !== "record-bar" && label !== "record-frame";
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <>
    {label.startsWith("shot-") || label === "preview" ? <ShotHost /> : null}
    {isRecordWindow || label === "preview" ? <RecordHost /> : null}
    {enableHoverTooltip ? <HoverTooltip /> : null}
    <React.StrictMode>
      {label === "island" ? (
        <Island onOpen={(preview) => invoke(preview === undefined ? "open_launcher" : "hover_launcher", { preview })} />
      ) : (
        !label.startsWith("shot-") && !isRecordWindow && <App />
      )}
    </React.StrictMode>
  </>,
);
