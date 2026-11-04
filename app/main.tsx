import React from "react";
import ReactDOM from "react-dom/client";
import Root from "./Root";
import { warmDriveMap } from "./Drive3DLayer";
import "./styles/main.css";

// Before the first render: the driving map worker starts now (map renderer v2).
warmDriveMap();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
