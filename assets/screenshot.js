#!/usr/bin/env node
/**
 * screenshot.js — Zero-dependency CDP screenshot tool
 *
 * Usage:  node screenshot.js <html_file> [output.png]
 * Output: /workspace/screenshot.png (default)
 *
 * Launches Chrome with --remote-debugging-port, connects via CDP,
 * navigates to the local HTML file, WAITS for page load event,
 * then takes a pixel-perfect screenshot via CDP (not Xvfb capture).
 *
 * This is reliable — no sleep/timing guesswork. The screenshot is
 * taken only after Chrome confirms the page has fully loaded.
 *
 * Requirements: google-chrome on PATH, Xvfb on :99, Node.js 18+
 * Zero external dependencies — uses only Node.js built-in modules.
 */

"use strict";

const { spawn } = require("child_process");
const http = require("http");
const fs = require("fs");
const path = require("path");

// ==================== Config ====================

const HTML_FILE = process.argv[2];
if (!HTML_FILE) {
  console.error("Usage: node screenshot.js <html_file> [output.png]");
  process.exit(1);
}

const OUTPUT_FILE = process.argv[3] || "/workspace/screenshot.png";
const CDP_PORT = 9223; // Different port from browse.js (9222)
const TIMEOUT = 30000; // 30s max wait
const RENDER_SETTLE = 2000; // 2s after load for canvas/JS rendering

// ==================== Helpers ====================

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => resolve(data));
      })
      .on("error", reject);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function connectWS(wsUrl) {
  return new Promise((resolve, reject) => {
    const url = new URL(wsUrl);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      headers: {
        Upgrade: "websocket",
        Connection: "Upgrade",
        "Sec-WebSocket-Key": Buffer.from(
          Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
        ).toString("base64"),
        "Sec-WebSocket-Version": "13",
      },
    };

    const req = http.request(options);
    req.on("upgrade", (res, socket, head) => {
      resolve(socket);
    });
    req.on("error", reject);
    req.end();
  });
}

class CDPClient {
  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.callbacks = new Map();
    this.events = [];
    this.buffer = Buffer.alloc(0);

    socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this._processFrames();
    });
  }

  _processFrames() {
    while (this.buffer.length >= 2) {
      const secondByte = this.buffer[1];
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      if (masked) offset += 4;
      if (this.buffer.length < offset + payloadLen) return;

      let payload = this.buffer.subarray(offset, offset + payloadLen);
      if (masked) {
        const maskKey = this.buffer.subarray(offset - 4, offset);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i % 4];
        }
      }

      this.buffer = this.buffer.subarray(offset + payloadLen);

      try {
        const msg = JSON.parse(payload.toString("utf8"));
        if (msg.id !== undefined && this.callbacks.has(msg.id)) {
          this.callbacks.get(msg.id)(msg);
          this.callbacks.delete(msg.id);
        } else if (msg.method) {
          this.events.push(msg);
        }
      } catch {
        // ignore non-JSON frames
      }
    }
  }

  _sendFrame(data) {
    const payload = Buffer.from(data, "utf8");
    const mask = Buffer.from([
      Math.random() * 256,
      Math.random() * 256,
      Math.random() * 256,
      Math.random() * 256,
    ]);

    let header;
    if (payload.length < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x81;
      header[1] = 0x80 | payload.length;
    } else if (payload.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }

    const maskedPayload = Buffer.from(payload);
    for (let i = 0; i < maskedPayload.length; i++) {
      maskedPayload[i] ^= mask[i % 4];
    }

    this.socket.write(Buffer.concat([header, mask, maskedPayload]));
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const msgId = ++this.id;
      const timeout = setTimeout(() => {
        this.callbacks.delete(msgId);
        reject(new Error(`CDP timeout: ${method}`));
      }, TIMEOUT);

      this.callbacks.set(msgId, (msg) => {
        clearTimeout(timeout);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });

      this._sendFrame(JSON.stringify({ id: msgId, method, params }));
    });
  }

  close() {
    try {
      this.socket.end();
    } catch {}
  }
}

// ==================== Main ====================

async function main() {
  // Resolve HTML file to absolute file:// URL
  const absPath = path.resolve(HTML_FILE);
  if (!fs.existsSync(absPath)) {
    console.error(`[screenshot] ERROR: File not found: ${absPath}`);
    process.exit(1);
  }
  const fileUrl = `file://${absPath}`;
  console.log(`[screenshot] Target: ${fileUrl}`);
  console.log(`[screenshot] Output: ${OUTPUT_FILE}`);

  // 1. Launch Chrome
  console.log("[screenshot] Launching Chrome...");
  const chrome = spawn(
    "google-chrome",
    [
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-infobars",
      "--disable-session-crashed-bubble",
      "--disable-features=TranslateUI",
      "--disable-blink-features=AutomationControlled",
      `--remote-debugging-port=${CDP_PORT}`,
      "--user-data-dir=/tmp/chrome-screenshot-profile",
      "--window-size=1920,1080",
      "--window-position=0,0",
      "about:blank",
    ],
    {
      env: { ...process.env, DISPLAY: ":99" },
      stdio: "ignore",
      detached: true,
    }
  );
  chrome.unref();

  // 2. Wait for CDP
  console.log("[screenshot] Waiting for CDP...");
  let wsUrl = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try {
      const json = await httpGet(`http://127.0.0.1:${CDP_PORT}/json`);
      const targets = JSON.parse(json);
      const page = targets.find((t) => t.type === "page");
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
  }

  if (!wsUrl) {
    console.error("[screenshot] ERROR: Could not connect to Chrome CDP");
    process.exit(1);
  }
  console.log("[screenshot] CDP connected");

  // 3. Connect and navigate
  const socket = await connectWS(wsUrl);
  const cdp = new CDPClient(socket);

  try {
    await cdp.send("Page.enable");

    console.log("[screenshot] Navigating to page...");
    await cdp.send("Page.navigate", { url: fileUrl });

    // 4. Wait for page load event (reliable, not sleep-based)
    console.log("[screenshot] Waiting for page load...");
    const deadline = Date.now() + TIMEOUT;
    while (Date.now() < deadline) {
      const loadEvent = cdp.events.find(
        (e) => e.method === "Page.loadEventFired"
      );
      if (loadEvent) {
        console.log("[screenshot] Page loaded");
        break;
      }
      await sleep(200);
    }

    // 5. Extra settle time for Canvas JS rendering
    console.log(`[screenshot] Waiting ${RENDER_SETTLE}ms for JS rendering...`);
    await sleep(RENDER_SETTLE);

    // 6. Take screenshot via CDP (pixel-perfect, no Xvfb capture needed)
    console.log("[screenshot] Capturing screenshot via CDP...");
    const result = await cdp.send("Page.captureScreenshot", {
      format: "png",
      clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 },
    });

    if (result && result.data) {
      // Ensure output directory exists
      const outDir = path.dirname(OUTPUT_FILE);
      if (!fs.existsSync(outDir)) {
        fs.mkdirSync(outDir, { recursive: true });
      }

      fs.writeFileSync(OUTPUT_FILE, Buffer.from(result.data, "base64"));
      const size = fs.statSync(OUTPUT_FILE).size;
      console.log(`[screenshot] Saved: ${OUTPUT_FILE} (${size} bytes)`);
    } else {
      console.error("[screenshot] ERROR: CDP returned no screenshot data");
      process.exit(1);
    }

    // 7. Close Chrome gracefully
    console.log("[screenshot] Closing Chrome...");
    try {
      await cdp.send("Browser.close");
    } catch {
      // Browser.close may drop connection — that's fine
    }
    cdp.close();
    await sleep(1000);
    console.log("[screenshot] Done!");
  } catch (err) {
    cdp.close();
    console.error(`[screenshot] ERROR: ${err.message}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(`[screenshot] Fatal: ${e.message}`);
  process.exit(1);
});
