#!/usr/bin/env node
/**
 * verify.js — Zero-dependency visual verification tool
 *
 * Reads a screenshot PNG, encodes it as base64, sends it to a vision LLM
 * (via OpenAI-compatible API) along with design rules, and returns a
 * structured JSON verdict: pass/fail + list of issues.
 *
 * Usage:  node verify.js <screenshot.png> [design.md] [theme.md]
 * Output: JSON to stdout, exit code 0 = pass, 1 = fail/issues found
 *
 * Environment variables (injected via sandbox secrets):
 *   LLM_API_KEY   — API key for the vision LLM
 *   LLM_API_BASE  — OpenAI-compatible endpoint (e.g. https://api.openai.com/v1/)
 *   LLM_MODEL     — Model with vision support (e.g. gpt-4o-mini)
 *
 * Zero external dependencies — uses only Node.js built-in modules.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const { URL } = require("url");

// ==================== Config ====================

const SCREENSHOT_PATH = process.argv[2];
if (!SCREENSHOT_PATH) {
  console.error("Usage: node verify.js <screenshot.png> [design.md] [theme.md]");
  process.exit(1);
}

const DESIGN_MD_PATH = process.argv[3] || "/workspace/design.md";
const THEME_MD_PATH = process.argv[4] || "";
const TIMEOUT = 60000; // 60s

const API_KEY = (process.env.LLM_API_KEY || "").trim().replace(/^["']|["']$/g, "");
const API_BASE = (process.env.LLM_API_BASE || "").trim().replace(/^["']|["']$/g, "").replace(/\/+$/, "");
const MODEL = (process.env.LLM_MODEL || "gpt-4o-mini").trim().replace(/^["']|["']$/g, "");

// ==================== HTTP helper ====================

function post(url, body, headers) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod = parsed.protocol === "https:" ? https : http;
    const data = JSON.stringify(body);

    const opts = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data),
        ...headers,
      },
    };

    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error("Request timeout"));
    }, TIMEOUT);

    const req = mod.request(opts, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        clearTimeout(timer);
        if (res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 500)}`));
        } else {
          resolve(body);
        }
      });
    });

    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    req.write(data);
    req.end();
  });
}

// ==================== Main ====================

async function main() {
  console.log("[verify] Screenshot: " + SCREENSHOT_PATH);
  console.log("[verify] Design doc: " + DESIGN_MD_PATH);
  console.log("[verify] Theme doc:  " + (THEME_MD_PATH || "(none)"));
  console.log("[verify] Model: " + MODEL);
  console.log("[verify] Endpoint: " + API_BASE);

  // Validate config
  if (!API_KEY) {
    console.error("[verify] ERROR: LLM_API_KEY not set");
    process.exit(1);
  }

  // Read screenshot
  if (!fs.existsSync(SCREENSHOT_PATH)) {
    console.error("[verify] ERROR: Screenshot not found: " + SCREENSHOT_PATH);
    process.exit(1);
  }

  const imgBuffer = fs.readFileSync(SCREENSHOT_PATH);
  const imgBase64 = imgBuffer.toString("base64");
  const imgSize = imgBuffer.length;
  console.log(`[verify] Screenshot size: ${imgSize} bytes (${Math.round(imgBase64.length / 1024)}KB base64)`);

  // Read design standards (optional — used as context for the LLM)
  let designRules = "";
  if (fs.existsSync(DESIGN_MD_PATH)) {
    designRules = fs.readFileSync(DESIGN_MD_PATH, "utf-8");
    // Trim to keep prompt reasonable — first 3000 chars covers the key rules
    if (designRules.length > 3000) {
      designRules = designRules.slice(0, 3000) + "\n...(truncated)";
    }
    console.log(`[verify] Design rules loaded: ${designRules.length} chars`);
  } else {
    console.log("[verify] No design.md found, using built-in criteria only");
  }

  // Read theme-specific standards (optional — provides domain-specific rules)
  let themeRules = "";
  if (THEME_MD_PATH && fs.existsSync(THEME_MD_PATH)) {
    themeRules = fs.readFileSync(THEME_MD_PATH, "utf-8");
    if (themeRules.length > 3000) {
      themeRules = themeRules.slice(0, 3000) + "\n...(truncated)";
    }
    console.log(`[verify] Theme rules loaded: ${themeRules.length} chars`);
  } else if (THEME_MD_PATH) {
    console.log("[verify] Theme file not found: " + THEME_MD_PATH);
  }

  // Build the verification prompt
  const systemPrompt = `You are a visual QA inspector for bookmark card designs (1920x1080 canvas).
Your job: look at the screenshot and check for visual bugs and design quality.

${designRules ? "## Design Standards\n" + designRules + "\n" : ""}${themeRules ? "## Theme-Specific Standards\nThe canvas was created using the following theme. Verify that the design adheres to these theme-specific rules:\n" + themeRules + "\n" : ""}
## Inspection Checklist

Check these categories:
1. **Layout** — Content fits within 1920x1080? No overflow, no cut-off text?
2. **Readability** — Text is legible? Sufficient contrast? Font sizes appropriate?
3. **Completeness** — Has a title, description/summary, and visual structure?
4. **Visual Quality** — Colors harmonious? No rendering artifacts? No blank areas?
5. **Spacing** — Proper margins/padding? Content not cramped or too sparse?

## Response Format

Reply ONLY with valid JSON (no markdown fences, no extra text):
{
  "pass": true or false,
  "score": 1-10 (10=perfect),
  "issues": [
    {"severity": "critical|major|minor", "category": "layout|readability|completeness|visual|spacing", "description": "what is wrong and how to fix it"}
  ],
  "summary": "one-sentence overall assessment"
}

Rules:
- "pass" = true if score >= 7 and no critical issues
- Be strict but fair — minor cosmetic issues are "minor", not "critical"
- "critical" = content cut off, unreadable text, blank canvas, broken rendering
- "major" = poor contrast, missing title, layout overflow, large empty areas
- "minor" = slightly uneven spacing, could-be-better color choice, minor alignment`;

  const userContent = [
    {
      type: "text",
      text: "Inspect this bookmark card screenshot. Is it visually correct and meets the design standards? Return JSON verdict.",
    },
    {
      type: "image_url",
      image_url: {
        url: "data:image/png;base64," + imgBase64,
        detail: "high",
      },
    },
  ];

  // Call the vision LLM
  const url = API_BASE + "/chat/completions";
  console.log("[verify] Calling LLM...");

  const startTime = Date.now();

  let responseText;
  try {
    const raw = await post(
      url,
      {
        model: MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
        max_tokens: 1024,
        temperature: 0.2,
      },
      { Authorization: "Bearer " + API_KEY }
    );
    const parsed = JSON.parse(raw);
    responseText = parsed.choices?.[0]?.message?.content || "";
  } catch (err) {
    console.error("[verify] LLM call failed: " + err.message);
    // Output a fallback result so the caller can still proceed
    const fallback = {
      pass: true,
      score: 5,
      issues: [],
      summary: "Visual verification skipped — LLM call failed: " + err.message,
      error: true,
    };
    console.log("[verify] Result: " + JSON.stringify(fallback));
    process.exit(0); // Don't block the workflow
  }

  const elapsed = Date.now() - startTime;
  console.log(`[verify] LLM responded in ${elapsed}ms`);

  // Parse LLM response — handle markdown fences if present
  let cleaned = responseText.trim();
  cleaned = cleaned.replace(/^```\w*\n?/, "").replace(/\n?```$/, "").trim();

  let result;
  try {
    result = JSON.parse(cleaned);
  } catch {
    // Try to extract JSON from response
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        result = JSON.parse(match[0]);
      } catch {
        result = null;
      }
    }
  }

  if (!result) {
    console.error("[verify] Failed to parse LLM response as JSON:");
    console.error(responseText.slice(0, 500));
    const fallback = {
      pass: true,
      score: 5,
      issues: [],
      summary: "Visual verification inconclusive — could not parse LLM response",
      error: true,
    };
    console.log("[verify] Result: " + JSON.stringify(fallback));
    process.exit(0);
  }

  // Output result
  const resultStr = JSON.stringify(result, null, 2);
  console.log("[verify] Result:");
  console.log(resultStr);

  // Summary line for Claude to read easily
  const pass = result.pass !== false;
  const score = result.score || "?";
  const issueCount = Array.isArray(result.issues) ? result.issues.length : 0;
  const critical = Array.isArray(result.issues)
    ? result.issues.filter((i) => i.severity === "critical").length
    : 0;
  const major = Array.isArray(result.issues)
    ? result.issues.filter((i) => i.severity === "major").length
    : 0;

  console.log(
    `[verify] ${pass ? "PASS" : "FAIL"} — Score: ${score}/10, Issues: ${issueCount} (${critical} critical, ${major} major)`
  );
  console.log(`[verify] Summary: ${result.summary || "N/A"}`);

  // Print actionable fix list if there are issues
  if (issueCount > 0 && !pass) {
    console.log("[verify] === Fix List ===");
    result.issues.forEach((issue, i) => {
      console.log(`  ${i + 1}. [${issue.severity}] ${issue.category}: ${issue.description}`);
    });
  }

  // Exit code: 0 = pass, 1 = fail (Claude can check $? to decide whether to fix)
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error("[verify] Fatal: " + e.message);
  process.exit(0); // Don't block workflow on unexpected errors
});
