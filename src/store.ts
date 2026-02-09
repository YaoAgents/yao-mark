// @ts-nocheck
import { log, Process, FS } from "@yao/runtime";
import type { CanvasMetadata } from "./utils";

// ==================== Constants ====================

/** Default uploader name for attachment.Save */
const DEFAULT_UPLOADER = "__yao.attachment";

/** Model name for canvas records */
const CANVAS_MODEL = "models.agents.yao.mark.canvas";

// ==================== Types ====================

/** Canvas record from DB */
export interface CanvasRecord {
  id: number;
  canvas_id: string;
  title: string;
  description?: string;
  file_id: string;
  chat_id?: string;
  tags?: string;
  status: string;
}

/** Auth info extracted from context */
export interface AuthInfo {
  userID: string | null;
  teamID: string | null;
}

// ==================== Lookup ====================

/**
 * Find a canvas record by canvas_id
 */
export function findCanvasByCanvasId(canvasId: string): CanvasRecord | null {
  if (!canvasId) return null;

  try {
    const results = Process(`${CANVAS_MODEL}.Get`, {
      wheres: [{ column: "canvas_id", value: canvasId }],
      limit: 1,
    });

    if (results && results.length > 0) {
      return results[0] as CanvasRecord;
    }
    return null;
  } catch (e: any) {
    log.Error(`findCanvasByCanvasId failed: ${e.message}`);
    return null;
  }
}

/**
 * Find a canvas record by chat_id
 */
export function findCanvasByChatId(chatId: string): CanvasRecord | null {
  if (!chatId) return null;

  try {
    const results = Process(`${CANVAS_MODEL}.Get`, {
      wheres: [{ column: "chat_id", value: chatId }],
      orders: [{ column: "created_at", option: "desc" }],
      limit: 1,
    });

    if (results && results.length > 0) {
      return results[0] as CanvasRecord;
    }
    return null;
  } catch (e: any) {
    log.Error(`findCanvasByChatId failed: ${e.message}`);
    return null;
  }
}

/**
 * Extract canvas_id from a route string or referer URL
 * Looks for ?canvas=XXX or &canvas=XXX pattern
 */
export function extractCanvasIdFromUrl(url: string): string | null {
  if (!url) return null;
  const match = url.match(/[?&]canvas=([^&]+)/);
  return match ? match[1] : null;
}

// ==================== CRUD ====================

/**
 * Create a new canvas record in the database
 * @returns The new record ID, or null on failure
 */
export function createCanvasRecord(
  canvasId: string,
  fileId: string,
  chatId: string,
  metadata: CanvasMetadata,
  auth: AuthInfo,
  userInput?: string
): number | null {
  try {
    const id = Process(`${CANVAS_MODEL}.Create`, {
      canvas_id: canvasId,
      title: metadata.title,
      description: metadata.description,
      file_id: fileId,
      chat_id: chatId,
      tags: metadata.tags ? JSON.stringify(metadata.tags) : null,
      theme: metadata.theme || null,
      source_url: metadata.source_url || null,
      user_input: userInput || null,
      status: "published",
      __yao_created_by: auth.userID,
      __yao_updated_by: auth.userID,
      __yao_team_id: auth.teamID,
    });
    log.Info(`Canvas record created: id=${id}, canvas_id=${canvasId}`);
    return id;
  } catch (e: any) {
    log.Error(`Failed to create canvas record: ${e.message}`);
    return null;
  }
}

/**
 * Update an existing canvas record in the database
 */
export function updateCanvasRecord(
  recordId: number,
  fileId: string,
  metadata: CanvasMetadata,
  auth: AuthInfo
): boolean {
  try {
    Process(`${CANVAS_MODEL}.Update`, recordId, {
      title: metadata.title,
      description: metadata.description,
      file_id: fileId,
      tags: metadata.tags ? JSON.stringify(metadata.tags) : null,
      theme: metadata.theme || null,
      source_url: metadata.source_url || null,
      __yao_updated_by: auth.userID,
    });
    log.Info(`Canvas record updated: id=${recordId}`);
    return true;
  } catch (e: any) {
    log.Error(`Failed to update canvas record: ${e.message}`);
    return false;
  }
}

// ==================== Attachment Operations ====================

/**
 * Save canvas.js content as an attachment
 * @returns file_id if successful, null otherwise
 */
export function saveJSAttachment(
  content: string,
  filename: string
): string | null {
  if (!content || !filename) {
    log.Error("saveJSAttachment: content or filename is empty");
    return null;
  }

  try {
    const result = Process(
      "attachment.Save",
      DEFAULT_UPLOADER,
      content,
      filename,
      { share: "team" }
    ) as { file_id?: string; path?: string } | null;

    if (result?.file_id) {
      log.Info(`Attachment saved: file_id=${result.file_id}`);
      return result.file_id;
    }

    log.Error("attachment.Save returned no file_id");
    return null;
  } catch (e: any) {
    log.Error(`Failed to save attachment: ${e.message}`);
    return null;
  }
}

/**
 * Read attachment content by file_id
 * @returns File content string, or null if not available
 */
export function readAttachmentContent(fileId: string): string | null {
  if (!fileId) return null;

  try {
    const info = Process("attachment.Info", DEFAULT_UPLOADER, fileId) as {
      path?: string;
      bytes?: number;
    } | null;

    if (!info?.path) {
      log.Warn(`attachment.Info returned no path for file_id=${fileId}`);
      return null;
    }

    const dataFs = new FS("data");
    const content = dataFs.ReadFile(info.path);

    if (content && content.length > 0) {
      log.Info(`Attachment content read: ${content.length} bytes from ${info.path}`);
      return content;
    }

    log.Warn(`Attachment file is empty: ${info.path}`);
    return null;
  } catch (e: any) {
    log.Error(`readAttachmentContent failed for file_id=${fileId}: ${e.message}`);
    return null;
  }
}
