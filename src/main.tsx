import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "./api";
import { Island } from "./components/Island";
import App from "./App";
import { ShotHost } from "./shot/Editor";
import "./index.css";
import "../assets/material.css";
import "./themes.css";
import "./vdi.css";
import "./desk.css";
import "./partner-themes.css";
import "./arcade.css";

const label = isTauriEnv() ? getCurrentWindow().label : "preview";
if (!isTauriEnv()) document.body.classList.add("browser-stage");
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <>
    {label.startsWith("shot-") || label === "preview" ? <ShotHost /> : null}
    <React.StrictMode>
      {label === "island" ? (
        <Island onOpen={(preview) => invoke(preview === undefined ? "open_launcher" : "hover_launcher", { preview })} />
      ) : (
        !label.startsWith("shot-") && <App />
      )}
    </React.StrictMode>
  </>,
);
