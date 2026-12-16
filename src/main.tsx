import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { isTauriEnv } from "./api";
import { Island } from "./components/Island";
import App from "./App";
import "./index.css";
import "../assets/material.css";

const island = isTauriEnv() && getCurrentWindow().label === "island";
if (!isTauriEnv()) document.body.classList.add("browser-stage");
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {island ? <Island onOpen={() => invoke("open_launcher")} /> : <App />}
  </React.StrictMode>,
);
