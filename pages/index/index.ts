/// <reference path="../../../../agent/template/__assets/js/yao-agent.d.ts" />
import { $Backend, Component } from "@yao/sui";

const self = this as Component;

// ==================== Types ====================

interface CanvasRecord {
  id: number;
  canvas_id: string;
  title: string;
  description?: string;
  file_id: string;
  chat_id?: string;
  tags?: string[];
  source_url?: string;
  user_input?: string;
  theme?: string;
  status: string;
  created_at: string;
}

// ==================== State ====================

let canvases: CanvasRecord[] = [];
let filteredCanvases: CanvasRecord[] = [];
let activeCanvasId: string | null = null;
let ownerID: string | null = null;

// Infinite canvas state (pan + zoom)
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 5;
const ZOOM_BTN_STEP = 0.25;
const CANVAS_W = 1920; // virtual canvas width
const CANVAS_H = 1080; // virtual canvas height

let panX = 0; // translate X (in viewport px)
let panY = 0; // translate Y (in viewport px)
let currentZoom = 1;
let isPanning = false;
let panStartX = 0;
let panStartY = 0;
let panOriginX = 0;
let panOriginY = 0;

// ==================== Template Shell ====================

/**
 * The HTML template shell for rendering canvas.js inside an iframe.
 * This matches the structure of assets/template.html.
 */
/** Build the complete HTML for the iframe srcdoc */
function buildCanvasHtml(jsCode: string): string {
  // Escape </script> sequences in the JS code to prevent HTML parser issues
  const safeJs = jsCode.replace(/<\/script>/gi, "<\\/script>");

  // Wrap the canvas JS to wait until the container has real dimensions.
  // srcdoc iframes may initially have 0-size containers, which causes
  // canvas drawing operations (e.g. createRadialGradient) to fail with
  // negative/NaN parameters. Poll until the container is ready.
  const wrappedJs = [
    "(function __markWait(){",
    "  var c=document.getElementById('canvas-container');",
    "  if(!c||c.clientWidth<1||c.clientHeight<1){",
    "    requestAnimationFrame(__markWait);return;",
    "  }",
    "  " + safeJs,
    "})();",
  ].join("\n");

  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    "  <title>Mark Canvas</title>",
    "  <style>",
    "    * { margin: 0; padding: 0; box-sizing: border-box; }",
    "    html, body { width: 100%; min-height: 100%; background: transparent; }",
    "    #canvas-container { width: 100%; min-height: 100vh; position: relative; }",
    "    canvas { display: block; }",
    "  </style>",
    "</head>",
    "<body>",
    '  <div id="canvas-container"></div>',
    "  <script>" + wrappedJs + "<" + "/script>",
    "</body>",
    "</html>",
  ].join("\n");
}

// ==================== Helpers ====================

/** Format date to short display */
function formatDate(dateStr: string): string {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  } else if (diffDays === 1) {
    return "Yesterday";
  } else if (diffDays < 7) {
    return `${diffDays}d ago`;
  } else {
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  }
}

// ==================== UI State ====================

function showLoading(show: boolean): void {
  const loadingEl = document.getElementById("loading-state");
  const listEl = document.getElementById("canvas-list");
  const emptyEl = document.getElementById("empty-state");

  if (loadingEl) loadingEl.style.display = show ? "flex" : "none";
  if (listEl) listEl.style.display = show ? "none" : "block";
  if (emptyEl && show) emptyEl.style.display = "none";
}

function showPreviewLoading(show: boolean): void {
  const loadingEl = document.getElementById("preview-loading");
  const placeholderEl = document.getElementById("preview-placeholder");
  const frameEl = document.getElementById("preview-frame") as HTMLIFrameElement;

  if (loadingEl) loadingEl.style.display = show ? "flex" : "none";
  if (placeholderEl) placeholderEl.style.display = "none";
  if (frameEl && show) frameEl.style.display = "none";
}

// ==================== Canvas List Rendering ====================

/** Create a single canvas list item */
function createCanvasItem(canvas: CanvasRecord): HTMLElement {
  const item = document.createElement("div");
  item.className = `canvas-item${canvas.canvas_id === activeCanvasId ? " active" : ""}`;
  item.dataset.id = canvas.canvas_id;

  // Content
  const content = document.createElement("div");
  content.className = "canvas-item-content";

  const title = document.createElement("div");
  title.className = "canvas-item-title";
  title.textContent = canvas.title || "Untitled";

  const desc = document.createElement("div");
  desc.className = "canvas-item-desc";
  desc.textContent = canvas.description || "";

  const time = document.createElement("div");
  time.className = "canvas-item-time";
  time.textContent = formatDate(canvas.created_at);

  content.appendChild(title);
  if (canvas.description) content.appendChild(desc);

  // Show source URL badge if from a webpage
  if (canvas.source_url) {
    const source = document.createElement("a");
    source.className = "canvas-item-source";
    try {
      const url = new URL(canvas.source_url);
      source.textContent = url.hostname.replace(/^www\./, "");
    } catch {
      source.textContent = "link";
    }
    source.href = canvas.source_url;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.title = canvas.source_url;
    source.onclick = (e) => e.stopPropagation();
    content.appendChild(source);
  }

  content.appendChild(time);

  // Actions
  const actions = document.createElement("div");
  actions.className = "canvas-item-actions";

  const deleteBtn = document.createElement("button");
  deleteBtn.className = "item-action-btn delete";
  deleteBtn.title = "Delete";
  deleteBtn.onclick = (e) => {
    e.stopPropagation();
    handleDelete(canvas.canvas_id);
  };
  deleteBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
  actions.appendChild(deleteBtn);

  // Click handler
  item.onclick = () => selectCanvas(canvas);

  item.appendChild(content);
  item.appendChild(actions);

  return item;
}

/** Render the canvas list */
function renderCanvasList(): void {
  const listEl = document.getElementById("canvas-list");
  const emptyEl = document.getElementById("empty-state");
  const countEl = document.getElementById("canvas-count");

  if (!listEl) return;

  // Clear existing items
  while (listEl.firstChild) {
    listEl.removeChild(listEl.firstChild);
  }

  // Update count
  if (countEl) {
    countEl.textContent = `${filteredCanvases.length} canvas${filteredCanvases.length !== 1 ? "es" : ""}`;
  }

  // Show empty state or list
  if (filteredCanvases.length === 0) {
    if (emptyEl) emptyEl.style.display = "flex";
    listEl.style.display = "none";
    return;
  }

  if (emptyEl) emptyEl.style.display = "none";
  listEl.style.display = "block";

  // Render items
  filteredCanvases.forEach((canvas) => {
    const item = createCanvasItem(canvas);
    listEl.appendChild(item);
  });
}

// ==================== Canvas Preview ====================

/** Load and render a canvas in the preview iframe */
async function selectCanvas(canvas: CanvasRecord): Promise<void> {
  activeCanvasId = canvas.canvas_id;

  // Update active state in list
  const items = document.querySelectorAll(".canvas-item");
  items.forEach((item) => {
    const el = item as HTMLElement;
    if (el.dataset.id === canvas.canvas_id) {
      el.classList.add("active");
    } else {
      el.classList.remove("active");
    }
  });

  // Show loading
  showPreviewLoading(true);

  try {
    // Fetch canvas.js content via attachment API
    const response = await fetch(
      `/v1/file/__yao.attachment/${canvas.file_id}/content`
    );
    if (!response.ok) {
      throw new Error(`Failed to fetch canvas: ${response.status}`);
    }

    const jsContent = await response.text();
    if (!jsContent) {
      throw new Error("Canvas content is empty");
    }

    // Build full HTML and render in iframe via srcdoc
    const fullHtml = buildCanvasHtml(jsContent);
    const frameEl = document.getElementById("preview-frame") as HTMLIFrameElement;
    const loadingEl = document.getElementById("preview-loading");

    if (frameEl) {
      // Make iframe visible FIRST so it has layout dimensions,
      // then set srcdoc so the canvas code sees correct container size
      frameEl.style.display = "block";
      if (loadingEl) loadingEl.style.display = "none";

      // Show zoom controls and info links
      showZoomControls(true);
      updateInfoLinks(canvas);

      // Fit canvas into viewport and set content
      requestAnimationFrame(() => {
        fitToView();
        frameEl.srcdoc = fullHtml;
      });
    } else {
      if (loadingEl) loadingEl.style.display = "none";
    }
  } catch (error) {
    console.error("Failed to load canvas:", error);
    showPreviewLoading(false);

    // Show placeholder with error
    const placeholderEl = document.getElementById("preview-placeholder");
    if (placeholderEl) {
      placeholderEl.style.display = "flex";
    }
  }
}

// ==================== Actions ====================

/** Delete a canvas */
async function handleDelete(canvasId: string): Promise<void> {
  if (!confirm("Delete this canvas?")) return;

  try {
    await $Backend().Call("DeleteCanvas", canvasId);

    // If we deleted the active canvas, clear preview
    if (canvasId === activeCanvasId) {
      activeCanvasId = null;
      const frameEl = document.getElementById("preview-frame") as HTMLIFrameElement;
      const placeholderEl = document.getElementById("preview-placeholder");
      if (frameEl) {
        frameEl.style.display = "none";
        frameEl.srcdoc = "";
      }
      if (placeholderEl) placeholderEl.style.display = "flex";
      showZoomControls(false);
      updateInfoLinks(null);
    }

    await loadCanvases();
  } catch (error) {
    console.error("Failed to delete canvas:", error);
  }
}

// ==================== Infinite Canvas: Pan + Zoom ====================

/** Apply current transform (pan + zoom) to the iframe */
function applyTransform(): void {
  const frameEl = document.getElementById("preview-frame") as HTMLIFrameElement;
  const levelEl = document.getElementById("zoom-level");
  if (!frameEl) return;

  frameEl.style.transform = `translate(${panX}px, ${panY}px) scale(${currentZoom})`;

  if (levelEl) {
    levelEl.textContent = `${Math.round(currentZoom * 100)}%`;
  }
}

/** Reset pan/zoom and fit canvas centered in the viewport */
function fitToView(): void {
  const viewport = document.getElementById("canvas-viewport");
  if (!viewport) return;

  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;

  // Calculate scale to fit the virtual canvas inside the viewport with some padding
  const padding = 40;
  const scaleX = (vw - padding) / CANVAS_W;
  const scaleY = (vh - padding) / CANVAS_H;
  currentZoom = Math.min(scaleX, scaleY, 1); // don't exceed 100%

  // Center the canvas
  const scaledW = CANVAS_W * currentZoom;
  const scaledH = CANVAS_H * currentZoom;
  panX = (vw - scaledW) / 2;
  panY = (vh - scaledH) / 2;

  applyTransform();
}

/** Show/hide zoom controls */
function showZoomControls(show: boolean): void {
  const controlsEl = document.getElementById("zoom-controls");
  if (controlsEl) {
    controlsEl.style.display = show ? "flex" : "none";
  }
}

/** Update the info links bar (source URL + user input) */
function updateInfoLinks(canvas: CanvasRecord | null): void {
  const container = document.getElementById("info-links");
  if (!container) return;

  // Clear previous
  container.innerHTML = "";

  if (!canvas) {
    container.style.display = "none";
    return;
  }

  const links: HTMLElement[] = [];

  // Source URL link (external website)
  if (canvas.source_url) {
    const a = document.createElement("a");
    a.className = "info-link";
    a.href = canvas.source_url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = canvas.source_url;
    // Globe icon
    a.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
    try {
      const url = new URL(canvas.source_url);
      a.innerHTML += `<span>${url.hostname.replace(/^www\./, "")}</span>`;
    } catch {
      a.innerHTML += `<span>Source</span>`;
    }
    links.push(a);
  }

  // User input — always clickable to show full original input
  if (canvas.user_input) {
    const input = canvas.user_input.trim();
    const el = document.createElement("span");
    el.className = "info-link info-input";
    el.title = input;
    // Message icon
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
    const truncated =
      input.length > 40 ? input.substring(0, 40) + "..." : input;
    el.innerHTML += `<span>${truncated}</span>`;

    el.style.cursor = "pointer";
    el.onclick = (e) => {
      e.stopPropagation();
      showInputPopup(input, el);
    };
    links.push(el);
  }

  if (links.length === 0) {
    container.style.display = "none";
    return;
  }

  container.style.display = "flex";
  links.forEach((link) => container.appendChild(link));
}

/** Show a modal with the full user input text */
function showInputPopup(text: string, _anchor: HTMLElement): void {
  // Remove any existing modal
  const existing = document.getElementById("input-modal-backdrop");
  if (existing) existing.remove();

  // Backdrop
  const backdrop = document.createElement("div");
  backdrop.id = "input-modal-backdrop";
  backdrop.className = "input-modal-backdrop";

  // Modal
  const modal = document.createElement("div");
  modal.className = "input-modal";

  // Header
  const header = document.createElement("div");
  header.className = "input-modal-header";

  const title = document.createElement("span");
  title.className = "input-modal-title";
  title.textContent = "Original Input";

  const closeBtn = document.createElement("button");
  closeBtn.className = "input-modal-close";
  closeBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  closeBtn.onclick = () => backdrop.remove();

  header.appendChild(title);
  header.appendChild(closeBtn);

  // Body
  const body = document.createElement("div");
  body.className = "input-modal-body";
  body.textContent = text;

  modal.appendChild(header);
  modal.appendChild(body);
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);

  // Click backdrop to close
  backdrop.onclick = (e) => {
    if (e.target === backdrop) backdrop.remove();
  };

  // Escape key to close
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      backdrop.remove();
      document.removeEventListener("keydown", onKey);
    }
  };
  document.addEventListener("keydown", onKey);
}

/** Zoom toward a specific point (mouse position in viewport coords) */
function zoomAtPoint(newZoom: number, clientX: number, clientY: number): void {
  const viewport = document.getElementById("canvas-viewport");
  if (!viewport) return;

  const rect = viewport.getBoundingClientRect();
  // Mouse position relative to the viewport
  const mx = clientX - rect.left;
  const my = clientY - rect.top;

  // The point on the canvas under the mouse (in canvas px)
  const canvasX = (mx - panX) / currentZoom;
  const canvasY = (my - panY) / currentZoom;

  // Apply new zoom
  const oldZoom = currentZoom;
  currentZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, newZoom));

  // Adjust pan so the same canvas point stays under the mouse
  panX = mx - canvasX * currentZoom;
  panY = my - canvasY * currentZoom;

  applyTransform();
}

/** Initialize pan & zoom event listeners on the overlay */
function initInfiniteCanvas(): void {
  const overlay = document.getElementById("viewport-overlay");
  if (!overlay) return;

  // --- Mouse wheel: zoom toward cursor ---
  overlay.addEventListener(
    "wheel",
    (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      zoomAtPoint(currentZoom * factor, e.clientX, e.clientY);
    },
    { passive: false }
  );

  // --- Mouse drag: pan (grab the canvas and move it) ---
  overlay.addEventListener("mousedown", (e: MouseEvent) => {
    if (e.button !== 0) return;

    isPanning = true;
    panStartX = e.clientX;
    panStartY = e.clientY;
    panOriginX = panX;
    panOriginY = panY;
    overlay.classList.add("is-panning");
    e.preventDefault();
  });

  window.addEventListener("mousemove", (e: MouseEvent) => {
    if (!isPanning) return;
    panX = panOriginX + (e.clientX - panStartX);
    panY = panOriginY + (e.clientY - panStartY);
    applyTransform();
  });

  window.addEventListener("mouseup", () => {
    if (!isPanning) return;
    isPanning = false;
    overlay.classList.remove("is-panning");
  });

  // --- Touch support: single-finger pan, pinch zoom ---
  let lastTouchDist = 0;

  overlay.addEventListener(
    "touchstart",
    (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isPanning = true;
        panStartX = e.touches[0].clientX;
        panStartY = e.touches[0].clientY;
        panOriginX = panX;
        panOriginY = panY;
        overlay.classList.add("is-panning");
      } else if (e.touches.length === 2) {
        isPanning = false;
        const dx = e.touches[1].clientX - e.touches[0].clientX;
        const dy = e.touches[1].clientY - e.touches[0].clientY;
        lastTouchDist = Math.hypot(dx, dy);
      }
      e.preventDefault();
    },
    { passive: false }
  );

  overlay.addEventListener(
    "touchmove",
    (e: TouchEvent) => {
      if (e.touches.length === 1 && isPanning) {
        panX = panOriginX + (e.touches[0].clientX - panStartX);
        panY = panOriginY + (e.touches[0].clientY - panStartY);
        applyTransform();
      } else if (e.touches.length === 2) {
        const dx = e.touches[1].clientX - e.touches[0].clientX;
        const dy = e.touches[1].clientY - e.touches[0].clientY;
        const dist = Math.hypot(dx, dy);
        const center = {
          x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
          y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        };

        if (lastTouchDist > 0) {
          const factor = dist / lastTouchDist;
          zoomAtPoint(currentZoom * factor, center.x, center.y);
        }
        lastTouchDist = dist;
      }
      e.preventDefault();
    },
    { passive: false }
  );

  overlay.addEventListener("touchend", () => {
    isPanning = false;
    lastTouchDist = 0;
    overlay.classList.remove("is-panning");
  });

  // --- Double-click: fit to view ---
  overlay.addEventListener("dblclick", (e: MouseEvent) => {
    e.preventDefault();
    fitToView();
  });
}

// Button handlers
self.ZoomIn = () => {
  const viewport = document.getElementById("canvas-viewport");
  if (!viewport) return;
  const rect = viewport.getBoundingClientRect();
  // Zoom toward center of viewport
  zoomAtPoint(
    currentZoom + ZOOM_BTN_STEP,
    rect.left + rect.width / 2,
    rect.top + rect.height / 2
  );
};

self.ZoomOut = () => {
  const viewport = document.getElementById("canvas-viewport");
  if (!viewport) return;
  const rect = viewport.getBoundingClientRect();
  zoomAtPoint(
    currentZoom - ZOOM_BTN_STEP,
    rect.left + rect.width / 2,
    rect.top + rect.height / 2
  );
};

self.ZoomReset = () => {
  currentZoom = 1;
  panX = 0;
  panY = 0;
  applyTransform();
};

self.ZoomFit = () => {
  fitToView();
};

// ==================== Panel Toggle ====================

let panelCollapsed = false;

/** Toggle the left panel visibility */
self.TogglePanel = () => {
  const panel = document.getElementById("list-panel");
  const expandBtn = document.getElementById("panel-expand-btn");

  panelCollapsed = !panelCollapsed;

  if (panel) {
    panel.classList.toggle("collapsed", panelCollapsed);
  }
  if (expandBtn) {
    expandBtn.style.display = panelCollapsed ? "flex" : "none";
  }
};

// ==================== Search ====================

/** Filter canvases by search query */
self.OnSearch = () => {
  const input = document.getElementById("search-input") as HTMLInputElement;
  const query = (input?.value || "").toLowerCase().trim();

  if (!query) {
    filteredCanvases = [...canvases];
  } else {
    filteredCanvases = canvases.filter(
      (c) =>
        (c.title || "").toLowerCase().includes(query) ||
        (c.description || "").toLowerCase().includes(query)
    );
  }

  renderCanvasList();
};

// ==================== Data Loading ====================

/** Load canvases from backend */
async function loadCanvases(): Promise<void> {
  showLoading(true);

  try {
    const response = await $Backend().Call("GetCanvases");
    if (response && Array.isArray(response)) {
      canvases = response;
      filteredCanvases = [...canvases];
    } else {
      canvases = [];
      filteredCanvases = [];
    }
  } catch (error) {
    console.error("Failed to load canvases:", error);
    canvases = [];
    filteredCanvases = [];
  }

  requestAnimationFrame(() => {
    renderCanvasList();
    showLoading(false);

    // Auto-select canvas from URL query parameter
    if (!activeCanvasId) {
      const urlParams = new URLSearchParams(window.location.search);
      const targetCanvasId = urlParams.get("canvas");
      if (targetCanvasId) {
        const targetCanvas = canvases.find(
          (c) => c.canvas_id === targetCanvasId
        );
        if (targetCanvas) {
          selectCanvas(targetCanvas);
        }
      }
    }
  });
}

// ==================== Initialization ====================

async function init(): Promise<void> {
  // Detect if embedded in iframe (agent template with nav bar)
  if (window.self !== window.top) {
    const page = document.getElementById("mark-gallery");
    if (page) page.classList.add("is-embedded");
  }

  // Initialize infinite canvas (pan + zoom)
  initInfiniteCanvas();

  // Check authentication
  const authResult = await window.YaoAgent.checkAuth();

  if (!authResult.authenticated || !authResult.user) {
    console.warn("Not authenticated, redirecting to 401 page");
    window.location.href = "/agents/401";
    return;
  }

  const user = authResult.user;
  ownerID = user["yao:team_id"] || user["yao:user_id"] || null;

  // Claim orphan canvases (fix legacy data without owner)
  try {
    const claimed = await $Backend().Call("ClaimOrphanCanvases");
    if (claimed && claimed > 0) {
      console.log(`Claimed ${claimed} orphan canvases`);
    }
  } catch (e) {
    console.warn("Failed to claim orphan canvases:", e);
  }

  await loadCanvases();
}

init();
