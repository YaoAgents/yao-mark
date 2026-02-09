// @ts-nocheck
import { agent, log } from "@yao/runtime";
import {
  readCanvasFiles,
  generateCanvasId,
  getAuth,
  writeAssetsToSandbox,
  openVncPreview,
  detectAndLoadExisting,
  formatDuration,
} from "./utils";
import {
  saveJSAttachment,
  createCanvasRecord,
  updateCanvasRecord,
} from "./store";

/**
 * Mark - Visual Bookmark Assistant
 *
 * Transforms user input into beautiful visual bookmark cards.
 *
 * ## Execution Flow
 *
 * 1. Create Hook - Write assets to sandbox, detect create/edit mode
 * 2. Sandbox Execution - Claude generates canvas.js, tests in Chrome
 * 3. Next Hook - Read output, save to attachment + DB, navigate user
 */

// ==================== Create Hook ====================

export function Create(
  ctx: agent.Context,
  messages: agent.Message[]
): agent.Create {
  log.Info("Mark: Create hook started");

  // Store context for Next hook
  ctx.memory.context.Set("chat_id", ctx.chat_id);
  ctx.memory.context.Set("start_time", Date.now());

  // Save user's original input for DB record
  const lastMsg = messages[messages.length - 1];
  if (lastMsg?.content) {
    ctx.memory.context.Set("user_input", lastMsg.content);
  }

  // Prepare sandbox
  writeAssetsToSandbox(ctx);
  openVncPreview(ctx);

  // Detect edit vs. create mode
  const existing = detectAndLoadExisting(ctx);

  if (existing) {
    ctx.memory.context.Set("mode", "edit");
    ctx.memory.context.Set("canvas_id", existing.canvas_id);
    ctx.memory.context.Set("record_id", existing.id);
    return { messages, prompt_preset: "edit" };
  }

  ctx.memory.context.Set("mode", "create");
  return { messages };
}

// ==================== Next Hook ====================

export function Next(
  ctx: agent.Context,
  payload: agent.Payload
): agent.Next {
  log.Info("Mark: Next hook called");

  // Handle errors
  if (payload.error) {
    log.Error(`Sandbox execution error: ${payload.error}`);
    return { data: { status: "error", message: payload.error } };
  }

  if (!ctx.sandbox) {
    log.Warn("ctx.sandbox not available, skipping file processing");
    return null;
  }

  // Read canvas output from sandbox
  const canvasFiles = readCanvasFiles(ctx);
  if (!canvasFiles) {
    log.Warn("No canvas files found in sandbox");
    return null;
  }

  // Validate chat_id
  const chatId = ctx.memory.context.Get("chat_id") || ctx.chat_id;
  if (!chatId) {
    log.Error("chat_id not available");
    return { data: { status: "error", message: "chat_id not available" } };
  }

  // Save canvas.js as attachment
  const fileId = saveJSAttachment(canvasFiles.js, `canvas_${Date.now()}.js`);
  if (!fileId) {
    ctx.Send(`\n\n**Failed to save bookmark file**`);
    return { data: { status: "error", message: "Failed to save canvas file" } };
  }

  const { metadata } = canvasFiles;
  const auth = getAuth(ctx);
  const mode = ctx.memory.context.Get("mode") || "create";
  const userInput = ctx.memory.context.Get("user_input") || null;
  let canvasId: string;

  if (mode === "edit") {
    canvasId = ctx.memory.context.Get("canvas_id");
    const recordId = ctx.memory.context.Get("record_id");

    if (canvasId && recordId) {
      updateCanvasRecord(recordId, fileId, metadata, auth);
    } else {
      // Fallback: lost record context, create new
      log.Warn("Edit mode but missing record context, creating new record");
      canvasId = generateCanvasId();
      createCanvasRecord(canvasId, fileId, chatId, metadata, auth, userInput);
    }
  } else {
    canvasId = generateCanvasId();
    createCanvasRecord(canvasId, fileId, chatId, metadata, auth, userInput);
  }

  // Navigate user to bookmark gallery
  const listUrl = `/agents/yao.mark/index?canvas=${canvasId}`;
  ctx.Send({
    type: "action",
    props: {
      name: "navigate",
      payload: { route: listUrl },
    },
  });

  // Send success message with timing
  const startTime = ctx.memory.context.Get("start_time");
  const duration = startTime ? Date.now() - startTime : 0;
  const actionLabel = mode === "edit" ? "updated" : "ready";
  const successMsg = `\n\n**Bookmark "${metadata.title}" is ${actionLabel}!** (${formatDuration(duration)}) <a href="${listUrl}" target="_blank">View Bookmark</a>`;
  ctx.Send(successMsg);

  return {
    data: {
      status: "success",
      mode,
      canvas_id: canvasId,
      file_id: fileId,
      title: metadata.title,
      duration_ms: duration,
    },
  };
}
