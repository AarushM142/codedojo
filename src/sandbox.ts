import source from "virtual:runner";
import type { Job } from "./runner/entry";
import { Refusal } from "./engine/contract";

const CSS = `
*{box-sizing:border-box}body{margin:0;padding:20px;font:16px/1.5 system-ui,sans-serif;color:#1b2540;background:#fff}
h1{font-size:22px;margin:0 0 14px}h2{font-size:17px;margin:18px 0 6px}label{display:block;font-size:14px;margin:12px 0 4px}
input{font:inherit;padding:7px 10px;border:1px solid #8b95ad;border-radius:4px;width:100%;max-width:260px;margin-right:8px}
button{font:inherit;font-size:14px;padding:7px 12px;border:1px solid #1b2540;background:#fff;border-radius:4px;cursor:pointer;margin:6px 6px 0 0}
button:disabled{opacity:.5;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid #2f5fd0;outline-offset:1px}
ul{padding-left:20px}li{margin:4px 0}[role=alert]{color:#a3271f}[role=status]{color:#1f6b46}.row span{display:inline-block;min-width:92px}`;

const html = (script: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'">
<title>Exercise app</title><style>${CSS}</style></head><body><div id="app"></div><script>${script}</script></body></html>`;

export function makeFrame(): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  // No allow-same-origin: student code gets an empty origin of its own.
  frame.setAttribute("sandbox", "allow-scripts");
  frame.title = "Exercise app";
  frame.srcdoc = html(source);
  return frame;
}

/** Runs one job in a fresh hidden frame and throws the frame away afterwards. */
export function runJob<T>(job: Job, timeoutMs = 45000): Promise<T> {
  return new Promise((resolve, reject) => {
    const frame = makeFrame(), key = Math.random().toString(36);
    frame.className = "hidden-frame";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    const finish = (act: () => void) => { clearTimeout(timer); removeEventListener("message", listen); frame.remove(); act(); };
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.type === "ready") frame.contentWindow!.postMessage({ key, job }, "*");
      if (e.data?.key !== key) return;
      if (e.data.type === "done") finish(() => resolve(e.data.result));
      if (e.data.type === "failed") finish(() => reject(e.data.code ? new Refusal(e.data.code, e.data.message) : new Error(e.data.message)));
    };
    const timer = setTimeout(() => finish(() => reject(new Error("The run took too long and was stopped."))), timeoutMs);
    addEventListener("message", listen);
    document.body.appendChild(frame);
  });
}
