// @ts-nocheck
import { agent, log, FS, Process } from "@yao/runtime";
import {
  findCanvasByCanvasId,
  findCanvasByChatId,
  extractCanvasIdFromUrl,
  readAttachmentContent,
} from "./store";
import type { CanvasRecord } from "./store";

// ==================== Types ====================

/** Metadata parsed from metadata.json */
export interface CanvasMetadata {
  title: string;
  description: string;
  tags: string[];
  theme?: string;
  source_url?: string;
}

/** Result of reading canvas files from sandbox */
export interface CanvasFiles {
  js: string;
  metadata: CanvasMetadata;
}

// ==================== Sandbox File Operations ====================

/**
 * Check if a file exists in sandbox
 */
export function fileExists(ctx: agent.Context, filename: string): boolean {
  try {
    const content = ctx.sandbox.ReadFile(filename);
    return content !== null && content !== undefined;
  } catch {
    return false;
  }
}

/**
 * Read canvas.js from sandbox
 */
function readCanvasJS(ctx: agent.Context): string | null {
  try {
    const content = ctx.sandbox.ReadFile("canvas.js");
    if (content && content.trim().length > 0) {
      log.Info(`canvas.js read: ${content.length} bytes`);
      return content;
    }
    log.Warn("canvas.js is empty or not found");
    return null;
  } catch (e: any) {
    log.Error(`Failed to read canvas.js: ${e.message}`);
    return null;
  }
}

/**
 * Read and parse metadata.json from sandbox
 */
function readMetadata(ctx: agent.Context): CanvasMetadata {
  const defaults: CanvasMetadata = {
    title: "Untitled Canvas",
    description: "",
    tags: [],
  };

  try {
    const content = ctx.sandbox.ReadFile("metadata.json");
    if (!content || content.trim().length === 0) {
      log.Warn("metadata.json is empty or not found, using defaults");
      return defaults;
    }

    // Use json.Parse for auto-repair of LLM-generated broken JSON
    // (e.g. unescaped quotes in Chinese titles like "全盘汉化")
    const parsed = Process("json.Parse", content) as Record<string, any>;
    log.Info(`metadata.json parsed: title="${parsed.title || ""}"`);

    return {
      title: parsed.title || defaults.title,
      description: parsed.description || defaults.description,
      tags: Array.isArray(parsed.tags) ? parsed.tags : defaults.tags,
      theme: parsed.theme || undefined,
      source_url: parsed.source_url || undefined,
    };
  } catch (e: any) {
    log.Error(`Failed to read/parse metadata.json: ${e.message}`);
    return defaults;
  }
}

/**
 * Read all canvas files from sandbox
 * @returns CanvasFiles if canvas.js found, null otherwise
 */
export function readCanvasFiles(ctx: agent.Context): CanvasFiles | null {
  const js = readCanvasJS(ctx);
  if (!js) return null;

  const metadata = readMetadata(ctx);
  return { js, metadata };
}

// ==================== Sandbox Setup ====================

/** Asset files to write into sandbox workspace root */
const SANDBOX_ASSETS = ["template.html", "design.md", "browse.js", "screenshot.js", "verify.js", "CLAUDE.md"];

/** Theme files to write into sandbox workspace themes/ directory */
const THEME_FILES = [
  "tech", "science", "history", "art", "business",
  "nature", "health", "culture", "education", "lifestyle",
];

/** Assets base path */
const ASSETS_PATH = "assistants/yao/mark/assets";

/**
 * Write all asset files and theme files to sandbox workspace
 */
export function writeAssetsToSandbox(ctx: agent.Context): void {
  if (!ctx.sandbox) return;

  const appFs = new FS("app");

  // Write root assets
  for (const file of SANDBOX_ASSETS) {
    try {
      const content = appFs.ReadFile(`${ASSETS_PATH}/${file}`);
      if (content) {
        ctx.sandbox.WriteFile(file, content);
        log.Info(`${file} written to sandbox workspace`);
      }
    } catch (e) {
      log.Warn(`Failed to write ${file} to sandbox: ${e}`);
    }
  }

  // Write theme files into themes/ subdirectory
  for (const theme of THEME_FILES) {
    try {
      const content = appFs.ReadFile(`${ASSETS_PATH}/themes/${theme}.md`);
      if (content) {
        ctx.sandbox.WriteFile(`themes/${theme}.md`, content);
      }
    } catch (e) {
      log.Warn(`Failed to write theme ${theme}: ${e}`);
    }
  }
  log.Info(`${THEME_FILES.length} theme files written to sandbox workspace`);
}

/**
 * Open VNC preview panel for the sandbox
 */
export function openVncPreview(ctx: agent.Context): void {
  if (!ctx.sandbox?.sandbox_id) return;

  const sandboxId = ctx.sandbox.sandbox_id;
  log.Info(`VNC preview enabled, sandbox_id: ${sandboxId}`);
  ctx.Send({
    type: "action",
    props: {
      name: "navigate",
      payload: { route: `$dashboard/sandbox/${sandboxId}` },
    },
  });
}

/**
 * Detect if we should enter EDIT mode based on route/referer/chat_id.
 * If an existing canvas is found, loads its files into the sandbox.
 *
 * @returns The existing CanvasRecord if edit mode, null for create mode
 */
export function detectAndLoadExisting(ctx: agent.Context): CanvasRecord | null {
  // Priority 1: Check route/referer for ?canvas=XXX
  const routeCanvasId =
    extractCanvasIdFromUrl(ctx.route) ||
    extractCanvasIdFromUrl(ctx.referer);

  let existing: CanvasRecord | null = null;

  if (routeCanvasId) {
    log.Info(`Mark: canvas_id found in URL: ${routeCanvasId}`);
    existing = findCanvasByCanvasId(routeCanvasId);
  }

  // Priority 2: Check if this chat_id already has a canvas
  if (!existing && ctx.chat_id) {
    existing = findCanvasByChatId(ctx.chat_id);
    if (existing) {
      log.Info(`Mark: Existing canvas found by chat_id: ${existing.canvas_id}`);
    }
  }

  if (!existing || !ctx.sandbox) return null;

  log.Info(`Mark: Entering EDIT mode for canvas_id=${existing.canvas_id}`);

  // Load existing canvas.js into sandbox
  const jsContent = readAttachmentContent(existing.file_id);
  if (jsContent) {
    try {
      ctx.sandbox.WriteFile("canvas.js", jsContent);
      log.Info(`Existing canvas.js loaded into sandbox (${jsContent.length} bytes)`);
    } catch (e) {
      log.Warn(`Failed to write existing canvas.js to sandbox: ${e}`);
    }
  }

  // Load existing metadata.json into sandbox
  const metadata = {
    title: existing.title || "Untitled",
    description: existing.description || "",
    tags: existing.tags ? JSON.parse(existing.tags) : [],
  };
  try {
    ctx.sandbox.WriteFile("metadata.json", JSON.stringify(metadata, null, 2));
    log.Info("Existing metadata.json loaded into sandbox");
  } catch (e) {
    log.Warn(`Failed to write metadata.json to sandbox: ${e}`);
  }

  return existing;
}

// ==================== Utilities ====================

/**
 * Check if current locale is Chinese
 */
export function isChinese(ctx: agent.Context): boolean {
  const locale = ctx.locale || "en-us";
  return locale.toLowerCase().startsWith("zh");
}

/**
 * Generate a unique canvas ID
 */
export function generateCanvasId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `C-${timestamp}-${random}`.toUpperCase();
}

/**
 * Extract auth info from agent context
 */
export function getAuth(ctx: agent.Context): { userID: string | null; teamID: string | null } {
  const auth = ctx.authorized;
  return {
    userID: auth?.user_id || null,
    teamID: auth?.team_id || null,
  };
}

/**
 * Format a duration in milliseconds to a human-readable string
 * e.g. 45000 → "45s", 201000 → "3m 21s"
 */
export function formatDuration(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec >= 60) {
    return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  }
  return `${sec}s`;
}
