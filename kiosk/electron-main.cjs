const { app, BrowserWindow } = require("electron");
const { writeFile } = require("node:fs/promises");
const { readFileSync } = require("node:fs");
const path = require("node:path");

// 화면 인스턴스(s01..s08)는 config/topology.json의 포트를 쓴다.
// IVI_INSTANCE가 없으면 기존 IVI_VARIANT / IVI_MOCK_PORT 방식으로 돌아간다.
const instanceId = (process.env.IVI_INSTANCE || "").trim().toLowerCase();
let instance = null;
if (instanceId) {
  try {
    const topology = JSON.parse(
      readFileSync(path.join(__dirname, "..", "config", "topology.json"), "utf8")
        .replace(/^\uFEFF/, ""),
    );
    const basePort = Number(topology.basePort) || 4201;
    const primary = topology.primary;
    if (primary && typeof primary === "object" && primary.id === instanceId) {
      instance = { id: instanceId, variant: primary.variant, port: primary.port };
    } else {
      const index = Array.isArray(topology.slots)
        ? topology.slots.findIndex(
          (_, position) => `s${String(position + 1).padStart(2, "0")}` === instanceId,
        )
        : -1;
      if (index >= 0) {
        instance = { id: instanceId, variant: topology.slots[index], port: basePort + index };
      }
    }
  } catch {
    // IVI_VARIANT / IVI_MOCK_PORT fallback
  }
}
const instanceVariant =
  instance?.variant === "a" || instance?.variant === "b" ? instance.variant : null;
const variant = instanceVariant ?? (process.env.IVI_VARIANT === "b" ? "b" : "a");
const defaultPort = process.env.IVI_MOCK_PORT ?? instance?.port ?? (variant === "b" ? 4175 : 4174);
const defaultUrl = `http://127.0.0.1:${defaultPort}`;
const targetUrl = process.env.IVI_KIOSK_URL || defaultUrl;
const smokeTest = process.argv.includes("--smoke-test");
const smokeScreenshot =
  process.env.IVI_KIOSK_SMOKE_SCREENSHOT || "/tmp/ivi-kiosk-smoke.png";

app.commandLine.appendSwitch("disable-pinch");
app.commandLine.appendSwitch("overscroll-history-navigation", "0");
app.commandLine.appendSwitch("touch-events", "enabled");

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: 1920,
    height: 1080,
    backgroundColor: "#000000",
    frame: false,
    fullscreen: true,
    kiosk: true,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.once("ready-to-show", () => window.show());

  if (smokeTest) {
    const html = encodeURIComponent(`<!doctype html>
      <html lang="ko">
        <head>
          <meta charset="utf-8">
          <style>
            html, body { width: 100%; height: 100%; margin: 0; background: #000; color: #fff; }
            body { display: grid; place-items: center; font: 48px sans-serif; }
          </style>
        </head>
        <body>IVI Kiosk Runtime Ready</body>
      </html>`);
    await window.loadURL(`data:text/html;charset=utf-8,${html}`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const image = await window.webContents.capturePage();
    await writeFile(smokeScreenshot, image.toPNG());
    console.log(`[IVI KIOSK] smoke screenshot=${smokeScreenshot}`);
    app.quit();
    return;
  }

  console.log(`[IVI KIOSK] instance=${instance?.id ?? variant} variant=${variant.toUpperCase()} url=${targetUrl}`);
  await window.loadURL(targetUrl);
});

app.on("window-all-closed", () => app.quit());

