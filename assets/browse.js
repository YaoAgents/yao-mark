#!/usr/bin/env node
/**
 * browse.js — Zero-dependency CDP page content extractor
 *
 * Usage:  node browse.js <URL>
 * Output: /workspace/page-content.json (title, url, content, headings, links)
 *
 * Launches Chrome with --remote-debugging-port, connects via CDP WebSocket,
 * navigates to the URL, waits for load, extracts text content, then saves.
 *
 * Requirements: google-chrome on PATH, Xvfb on :99, Node.js 18+
 * Zero external dependencies — uses only Node.js built-in modules.
 */

"use strict";

const { execSync, spawn } = require("child_process");
const http = require("http");
const fs = require("fs");

// ==================== Config ====================

const TARGET_URL = process.argv[2];
if (!TARGET_URL) {
  console.error("Usage: node browse.js <URL>");
  process.exit(1);
}

const CDP_PORT = 9222;
const OUTPUT_FILE = "/workspace/page-content.json";
const PAGE_LOAD_TIMEOUT = 30000; // 30s
const SETTLE_DELAY = 3000; // 3s after load for JS rendering

// ==================== Helpers ====================

/** HTTP GET as Promise → string */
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

/** Sleep ms */
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Connect to WebSocket (raw, no dependency) */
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

/** Minimal CDP WebSocket client */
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
      const firstByte = this.buffer[0];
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

      if (masked) offset += 4; // skip mask key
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
      header[0] = 0x81; // FIN + text
      header[1] = 0x80 | payload.length; // masked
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

    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) {
      masked[i] ^= mask[i % 4];
    }

    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const msgId = ++this.id;
      const timeout = setTimeout(() => {
        this.callbacks.delete(msgId);
        reject(new Error(`CDP timeout: ${method}`));
      }, PAGE_LOAD_TIMEOUT);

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
  console.log(`[browse] Target URL: ${TARGET_URL}`);

  // 1. Launch Chrome with remote debugging
  console.log("[browse] Launching Chrome...");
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
      "--user-data-dir=/tmp/chrome-cdp-profile",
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

  // 2. Wait for CDP to be ready
  console.log("[browse] Waiting for CDP...");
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
    console.error("[browse] ERROR: Could not connect to Chrome CDP");
    process.exit(1);
  }
  console.log(`[browse] CDP connected: ${wsUrl}`);

  // 3. Connect WebSocket
  const socket = await connectWS(wsUrl);
  const cdp = new CDPClient(socket);

  try {
    // Enable Page events
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");

    // Navigate
    console.log(`[browse] Navigating to: ${TARGET_URL}`);
    await cdp.send("Page.navigate", { url: TARGET_URL });

    // Wait for page load
    console.log("[browse] Waiting for page load...");
    await sleep(SETTLE_DELAY);

    // Try waiting for loadEventFired via polling
    for (let i = 0; i < 10; i++) {
      const loadEvent = cdp.events.find(
        (e) => e.method === "Page.loadEventFired"
      );
      if (loadEvent) break;
      await sleep(1000);
    }

    // Extra settle time for JS rendering
    await sleep(SETTLE_DELAY);

    // 4. Extract content via Runtime.evaluate
    console.log("[browse] Extracting content...");

    const extraction = await cdp.send("Runtime.evaluate", {
      expression: `
        (function() {
          // Title
          var title = document.title || '';

          // Meta description
          var metaDesc = '';
          var metaEl = document.querySelector('meta[name="description"]') ||
                       document.querySelector('meta[property="og:description"]');
          if (metaEl) metaDesc = metaEl.getAttribute('content') || '';

          // Headings
          var headings = [];
          document.querySelectorAll('h1, h2, h3').forEach(function(h) {
            var text = h.innerText.trim();
            if (text && text.length < 200) {
              headings.push({ level: parseInt(h.tagName[1]), text: text });
            }
          });

          // Main text content — try article/main first, fall back to body
          var mainEl = document.querySelector('article') ||
                       document.querySelector('[role="main"]') ||
                       document.querySelector('main') ||
                       document.body;

          // Remove script, style, nav, footer, header noise
          var clone = mainEl.cloneNode(true);
          clone.querySelectorAll('script, style, nav, footer, header, aside, [role="navigation"], [role="banner"], [role="contentinfo"], noscript, iframe').forEach(function(el) {
            el.remove();
          });

          var bodyText = clone.innerText || '';
          // Clean up excessive whitespace
          bodyText = bodyText.replace(/\\n{3,}/g, '\\n\\n').trim();

          // Limit to ~15000 chars to stay manageable
          if (bodyText.length > 15000) {
            bodyText = bodyText.substring(0, 15000) + '\\n\\n[Content truncated at 15000 characters]';
          }

          // Key links
          var links = [];
          document.querySelectorAll('a[href]').forEach(function(a) {
            var text = a.innerText.trim();
            var href = a.href;
            if (text && text.length > 2 && text.length < 100 && href.startsWith('http') && links.length < 30) {
              links.push({ text: text, href: href });
            }
          });

          return JSON.stringify({
            title: title,
            url: location.href,
            meta_description: metaDesc,
            headings: headings.slice(0, 30),
            content: bodyText,
            links: links
          });
        })()
      `,
      returnByValue: true,
    });

    if (extraction && extraction.result && extraction.result.value) {
      const pageData = JSON.parse(extraction.result.value);

      // 5. Also take a screenshot for visual reference
      console.log("[browse] Taking screenshot...");
      try {
        const screenshot = await cdp.send("Page.captureScreenshot", {
          format: "png",
          clip: { x: 0, y: 0, width: 1920, height: 1080, scale: 1 },
        });
        if (screenshot && screenshot.data) {
          fs.writeFileSync(
            "/workspace/page-screenshot.png",
            Buffer.from(screenshot.data, "base64")
          );
          console.log("[browse] Screenshot saved: /workspace/page-screenshot.png");
        }
      } catch (e) {
        console.warn("[browse] Screenshot failed (non-critical):", e.message);
      }

      // 6. Save extracted content
      fs.writeFileSync(OUTPUT_FILE, JSON.stringify(pageData, null, 2));
      console.log(`[browse] Content saved: ${OUTPUT_FILE}`);
      console.log(`[browse] Title: ${pageData.title}`);
      console.log(`[browse] Content length: ${pageData.content.length} chars`);
      console.log(`[browse] Headings: ${pageData.headings.length}`);
      console.log(`[browse] Links: ${pageData.links.length}`);
      console.log("[browse] Done!");
    } else {
      console.error("[browse] ERROR: Failed to extract content");
      console.error(JSON.stringify(extraction, null, 2));
      process.exit(1);
    }
    // 7. Gracefully close Chrome via CDP
    console.log("[browse] Closing Chrome...");
    try {
      await cdp.send("Browser.close");
    } catch {
      // Browser.close may drop the connection before responding — that's fine
    }
    cdp.close();

    // Wait a moment for Chrome to fully exit, freeing ports for Phase 3
    await sleep(2000);
    console.log("[browse] Chrome closed. Ready for next phase.");
  } catch (err) {
    cdp.close();
    throw err;
  }
}

main().catch((e) => {
  console.error("[browse] Fatal error:", e.message);
  process.exit(1);
});
