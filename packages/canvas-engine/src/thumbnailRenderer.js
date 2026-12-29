import { traceRoundedRectPath } from './clipping.js';
import { SUPPORTED_NODE_TYPES } from './constants.js';
import { renderPageTree } from './pageRenderer.js';
import { expandTreeInstances } from './nodeRenderer.js';
import { resolveNodeFills, resolveNodeOpacity, resolveNodeStrokes } from './styleResolver.js';
import { clamp, degToRad } from './utils.js';

export const THUMBNAIL_WIDTH = 640;
export const THUMBNAIL_HEIGHT = 400;
export const THUMBNAIL_PADDING_PX = 28;
export const THUMBNAIL_DEFAULT_BACKGROUND = '#2C2C2C';
export const THUMBNAIL_MAX_BYTES = 512 * 1024;
export const THUMBNAIL_WEBP_QUALITY = 0.82;

const VALID_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function cloneDocumentSnapshot(snapshotOrJson) {
  if (typeof snapshotOrJson === 'string') {
    const trimmed = snapshotOrJson.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  if (!snapshotOrJson || typeof snapshotOrJson !== 'object') {
    return null;
  }
  try {
    return JSON.parse(JSON.stringify(snapshotOrJson));
  } catch {
    return null;
  }
}

export function resolveThumbnailBackground(page) {
  const raw = typeof page?.backgroundColor === 'string' ? page.backgroundColor.trim() : '';
  if (VALID_HEX_COLOR_RE.test(raw)) {
    return raw.toUpperCase();
  }
  return THUMBNAIL_DEFAULT_BACKGROUND;
}

function getStrokeExpansion(node) {
  const strokes = resolveNodeStrokes(node);
  let maxHalf = 0;
  for (const stroke of strokes) {
    const w = Number(stroke.width ?? 0);
    if (w <= 0) continue;
    if (stroke.align === 'OUTSIDE') {
      maxHalf = Math.max(maxHalf, w);
    } else if (stroke.align === 'CENTER') {
      maxHalf = Math.max(maxHalf, w / 2);
    }
  }
  return maxHalf;
}

function rotatePointAround(px, py, cx, cy, rad) {
  if (!rad) return { x: px, y: py };
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

function computeLinePoints(node) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Number(node.size?.width ?? 0);
  const h = Number(node.size?.height ?? 0);

  if (Array.isArray(node.metadata?.normalizedPoints) && node.metadata.normalizedPoints.length >= 2) {
    return node.metadata.normalizedPoints.map((pt) => ({
      x: x + Number(pt.x ?? 0) * w,
      y: y + Number(pt.y ?? 0) * h,
    }));
  }
  if (Array.isArray(node.metadata?.points) && node.metadata.points.length >= 2) {
    return node.metadata.points.map((pt) => ({
      x: x + Number(pt.x ?? 0),
      y: y + Number(pt.y ?? 0),
    }));
  }
  if (h === 0) {
    return [{ x, y }, { x: x + w, y }];
  }
  if (w === 0) {
    return [{ x, y }, { x, y: y + h }];
  }
  return [{ x, y }, { x: x + w, y: y + h }];
}

export function computeNodeGeometryBounds(node) {
  if (!node || node.visible === false) return null;
  if (resolveNodeOpacity(node) <= 0) return null;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const rawW = Number(node.size?.width ?? 0);
  const rawH = Number(node.size?.height ?? 0);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(rawW) || !Number.isFinite(rawH)) {
    return null;
  }

  const rotation = Number(node.rotation ?? 0);
  const rad = Number.isFinite(rotation) && rotation !== 0 ? degToRad(rotation) : 0;
  const cx = x + Math.max(0, rawW) / 2;
  const cy = y + Math.max(0, rawH) / 2;
  const strokePad = getStrokeExpansion(node);

  if (node.type === SUPPORTED_NODE_TYPES.LINE) {
    const pts = computeLinePoints(node);
    const pad = Math.max(2, strokePad || 1);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      const rp = rotatePointAround(pt.x, pt.y, cx, cy, rad);
      if (rp.x < minX) minX = rp.x;
      if (rp.y < minY) minY = rp.y;
      if (rp.x > maxX) maxX = rp.x;
      if (rp.y > maxY) maxY = rp.y;
    }
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }

  const w = node.type === SUPPORTED_NODE_TYPES.TEXT ? Math.max(16, rawW) : Math.max(0, rawW);
  const h = node.type === SUPPORTED_NODE_TYPES.TEXT ? Math.max(14, rawH) : Math.max(0, rawH);
  if (w === 0 && h === 0) return null;

  const minXRaw = x - strokePad;
  const minYRaw = y - strokePad;
  const maxXRaw = x + w + strokePad;
  const maxYRaw = y + h + strokePad;

  if (!rad) {
    return { minX: minXRaw, minY: minYRaw, maxX: maxXRaw, maxY: maxYRaw };
  }

  const corners = [
    rotatePointAround(minXRaw, minYRaw, cx, cy, rad),
    rotatePointAround(maxXRaw, minYRaw, cx, cy, rad),
    rotatePointAround(maxXRaw, maxYRaw, cx, cy, rad),
    rotatePointAround(minXRaw, maxYRaw, cx, cy, rad),
  ];

  return {
    minX: Math.min(...corners.map((c) => c.x)),
    minY: Math.min(...corners.map((c) => c.y)),
    maxX: Math.max(...corners.map((c) => c.x)),
    maxY: Math.max(...corners.map((c) => c.y)),
  };
}

export function computeTreeBounds(tree) {
  if (!Array.isArray(tree) || tree.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let nodeCount = 0;

  function includeBox(box) {
    if (!box) return;
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
    nodeCount += 1;
  }

  function visitBranch(branch) {
    const node = branch?.node;
    if (!node || node.visible === false || resolveNodeOpacity(node) <= 0) return;

    const isGroup = node.type === SUPPORTED_NODE_TYPES.GROUP;
    const hasOwnPaint = resolveNodeFills(node).length > 0 || resolveNodeStrokes(node).length > 0;
    const isClippedFrame = (
      node.type === SUPPORTED_NODE_TYPES.FRAME ||
      node.type === SUPPORTED_NODE_TYPES.COMPONENT ||
      node.type === SUPPORTED_NODE_TYPES.INSTANCE
    ) && Boolean(node.metadata?.clipContent);

    if (!isGroup || hasOwnPaint) {
      includeBox(computeNodeGeometryBounds(node));
    }

    if (isClippedFrame) {
      // Children are clipped inside the rotated frame bounds already included above.
      return;
    }

    const children = Array.isArray(branch.children) ? branch.children : [];
    for (const child of children) {
      visitBranch(child);
    }
  }

  for (const branch of tree) {
    visitBranch(branch);
  }

  if (nodeCount === 0 || !Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    nodeCount,
  };
}

export function computeThumbnailCamera(
  bounds,
  {
    width = THUMBNAIL_WIDTH,
    height = THUMBNAIL_HEIGHT,
    padding = THUMBNAIL_PADDING_PX,
    minZoom = 0.02,
    maxZoom = 4,
  } = {},
) {
  if (!bounds || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) {
    return { x: 0, y: 0, zoom: 1 };
  }

  const bw = Math.max(1, bounds.width);
  const bh = Math.max(1, bounds.height);
  const availW = Math.max(16, width - padding * 2);
  const availH = Math.max(16, height - padding * 2);
  const zoom = clamp(Math.min(availW / bw, availH / bh), minZoom, maxZoom);
  const centerX = bounds.minX + bw / 2;
  const centerY = bounds.minY + bh / 2;

  return {
    x: centerX - (width / 2) / zoom,
    y: centerY - (height / 2) / zoom,
    zoom,
  };
}

export function renderEmptyThumbnailScene(
  ctx,
  {
    width = THUMBNAIL_WIDTH,
    height = THUMBNAIL_HEIGHT,
    background = THUMBNAIL_DEFAULT_BACKGROUND,
  } = {},
) {
  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    const insetX = Math.round(width * 0.14);
    const insetY = Math.round(height * 0.16);
    const frameW = width - insetX * 2;
    const frameH = height - insetY * 2;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([6, 6]);
    }
    traceRoundedRectPath(ctx, insetX, insetY, frameW, frameH, 10);
    ctx.fill();
    ctx.stroke();

    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([]);
    }
    ctx.fillStyle = 'rgba(13, 153, 255, 0.28)';
    traceRoundedRectPath(ctx, insetX + 28, insetY + 28, 72, 10, 4);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    traceRoundedRectPath(ctx, insetX + 28, insetY + 52, frameW - 56, frameH - 80, 6);
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

export function renderSnapshotThumbnail(
  ctx,
  snapshotOrJson,
  {
    createEngine,
    width = THUMBNAIL_WIDTH,
    height = THUMBNAIL_HEIGHT,
    padding = THUMBNAIL_PADDING_PX,
    imageProvider = null,
    onError = null,
  } = {},
) {
  if (!ctx || typeof createEngine !== 'function') {
    throw new Error('renderSnapshotThumbnail requires a 2D context and createEngine factory.');
  }

  const clonedSnapshot = cloneDocumentSnapshot(snapshotOrJson);
  if (!clonedSnapshot) {
    renderEmptyThumbnailScene(ctx, { width, height });
    return {
      empty: true,
      renderedNodes: 0,
      errors: [],
      camera: { x: 0, y: 0, zoom: 1 },
      bounds: null,
      width,
      height,
      background: THUMBNAIL_DEFAULT_BACKGROUND,
    };
  }

  const isolatedEngine = createEngine();
  const { document: doc } = isolatedEngine.deserializeDocument(clonedSnapshot);
  const targetPageId = doc?.activePageId || doc?.pageIds?.[0] || null;
  const page = targetPageId ? isolatedEngine.getPage(targetPageId) : null;
  const background = resolveThumbnailBackground(page);

  ctx.save();
  try {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  } finally {
    ctx.restore();
  }

  const rawTree = page ? isolatedEngine.getNodeTree(page.id) : [];
  const tree = expandTreeInstances(rawTree, isolatedEngine);
  const bounds = computeTreeBounds(tree);
  if (!bounds) {
    renderEmptyThumbnailScene(ctx, { width, height, background });
    return {
      empty: true,
      renderedNodes: 0,
      errors: [],
      camera: { x: 0, y: 0, zoom: 1 },
      bounds: null,
      width,
      height,
      background,
    };
  }

  const camera = computeThumbnailCamera(bounds, { width, height, padding });
  const renderStats = renderPageTree(ctx, {
    page,
    tree,
    documentEngine: isolatedEngine,
    camera,
    viewport: { width, height, dpr: 1 },
    showFrameLabels: false,
    editingTextNodeId: null,
    imageProvider: typeof imageProvider === 'function' ? imageProvider : null,
    onError: typeof onError === 'function' ? onError : undefined,
    rethrowErrors: false,
  });

  return {
    empty: false,
    renderedNodes: renderStats.renderedNodes,
    errors: renderStats.errors,
    camera,
    bounds,
    width,
    height,
    background,
  };
}

export function createThumbnailScheduler({
  projectKey,
  getSnapshot,
  canRun = () => true,
  onUpload,
  generatePayload,
  debounceMs = 2400,
  minIntervalMs = 1500,
  initialCompletedRevision = 0,
  setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutImpl = (id) => clearTimeout(id),
} = {}) {
  const cleanProjectKey = typeof projectKey === 'string' ? projectKey.trim() : '';
  let disposed = false;
  let debounceTimer = null;
  let inFlight = false;
  let inFlightRevision = null;
  let inFlightController = null;
  let queuedRevision = null;
  let lastCompletedRevision = Number(initialCompletedRevision || 0);
  let lastUploadAttemptAt = 0;
  let activeGenerationToken = 0;

  function clearTimer() {
    if (debounceTimer !== null) {
      clearTimeoutImpl(debounceTimer);
      debounceTimer = null;
    }
  }

  function abortInFlight() {
    if (inFlightController) {
      try {
        inFlightController.abort();
      } catch {
        // Ignore abort errors
      }
      inFlightController = null;
    }
  }

  async function processRevision(targetRevision) {
    if (disposed || !cleanProjectKey || !canRun()) return false;
    const numericRev = Number(targetRevision);
    if (!Number.isInteger(numericRev) || numericRev < 1) return false;
    if (numericRev <= lastCompletedRevision) return false;

    if (inFlight) {
      if (inFlightRevision === null || numericRev > inFlightRevision) {
        if (queuedRevision === null || numericRev > queuedRevision) {
          queuedRevision = numericRev;
        }
      }
      return false;
    }

    inFlight = true;
    inFlightRevision = numericRev;
    const token = ++activeGenerationToken;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    inFlightController = controller;

    try {
      const snapshot = typeof getSnapshot === 'function' ? getSnapshot() : null;
      if (!snapshot || disposed || token !== activeGenerationToken || !canRun()) {
        return false;
      }

      const payload = typeof generatePayload === 'function' ? generatePayload(snapshot) : null;
      if (!payload || disposed || token !== activeGenerationToken || !canRun()) {
        return false;
      }

      // Bail cleanly before network upload if a newer revision already superseded this render
      if (queuedRevision !== null && queuedRevision > numericRev) {
        return false;
      }

      lastUploadAttemptAt = Date.now();
      const uploadResult = await onUpload({
        projectKey: cleanProjectKey,
        sourceRevision: numericRev,
        payload,
        signal: controller ? controller.signal : undefined,
      });

      if (disposed || token !== activeGenerationToken) {
        return false;
      }

      if (uploadResult && uploadResult.ok) {
        if (numericRev > lastCompletedRevision) {
          lastCompletedRevision = numericRev;
        }
        return true;
      }

      const serverThumbRev = Number(uploadResult?.latestThumbnailRevision ?? 0);
      if (Number.isInteger(serverThumbRev) && serverThumbRev > lastCompletedRevision) {
        lastCompletedRevision = serverThumbRev;
      }
      return false;
    } catch {
      return false;
    } finally {
      if (inFlightController === controller) {
        inFlightController = null;
      }
      inFlight = false;
      inFlightRevision = null;

      const nextRev = queuedRevision;
      queuedRevision = null;
      if (!disposed && nextRev !== null && nextRev > lastCompletedRevision && canRun()) {
        schedule(nextRev, { immediate: false });
      }
    }
  }

  function schedule(revision, { immediate = false } = {}) {
    if (disposed || !cleanProjectKey || !canRun()) return;
    const numericRev = Number(revision);
    if (!Number.isInteger(numericRev) || numericRev < 1) return;
    if (numericRev <= lastCompletedRevision) return;

    if (inFlight) {
      if (inFlightRevision !== null && numericRev <= inFlightRevision) {
        return;
      }
      if (queuedRevision === null || numericRev > queuedRevision) {
        queuedRevision = numericRev;
      }
      abortInFlight();
      return;
    }

    queuedRevision = numericRev;
    clearTimer();

    const now = Date.now();
    const elapsedSinceLast = now - lastUploadAttemptAt;
    const cooldownRemaining = lastUploadAttemptAt > 0 && elapsedSinceLast < minIntervalMs
      ? minIntervalMs - elapsedSinceLast
      : 0;
    const delayMs = immediate ? cooldownRemaining : Math.max(debounceMs, cooldownRemaining);

    debounceTimer = setTimeoutImpl(() => {
      debounceTimer = null;
      const revToRun = queuedRevision;
      queuedRevision = null;
      if (revToRun !== null) {
        void processRevision(revToRun);
      }
    }, delayMs);
  }

  function dispose() {
    disposed = true;
    activeGenerationToken += 1;
    queuedRevision = null;
    clearTimer();
    abortInFlight();
  }

  return {
    schedule,
    runNow: processRevision,
    dispose,
    isDisposed: () => disposed,
    isInFlight: () => inFlight,
    getLastCompletedRevision: () => lastCompletedRevision,
  };
}
