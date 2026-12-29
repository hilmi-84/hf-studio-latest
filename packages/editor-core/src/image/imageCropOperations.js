import {
  DEFAULT_IMAGE_CROP,
  FILL_TYPES,
  IMAGE_FILL_ELIGIBLE_NODE_TYPES,
  IMAGE_SCALE_MODES,
  MIN_IMAGE_CROP_SIZE,
  computeImageDrawRects,
  normalizeImageCrop,
  validateImageCrop,
} from '../../../graphics-engine/src/index.js';
import { HISTORY_COMMAND_TYPES, recordNodePatchIfChanged } from '../history/index.js';

export const CROP_HANDLE_IDS = Object.freeze(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);

export const CROP_ASPECT_PRESETS = Object.freeze([
  Object.freeze({ id: 'free', label: 'Freeform', ratio: null }),
  Object.freeze({ id: '1:1', label: '1:1', ratio: 1 }),
  Object.freeze({ id: '4:3', label: '4:3', ratio: 4 / 3 }),
  Object.freeze({ id: '3:2', label: '3:2', ratio: 3 / 2 }),
  Object.freeze({ id: '16:9', label: '16:9', ratio: 16 / 9 }),
]);

const ELIGIBLE_TYPE_SET = new Set(IMAGE_FILL_ELIGIBLE_NODE_TYPES || ['RECTANGLE', 'ELLIPSE', 'FRAME', 'COMPONENT', 'INSTANCE', 'VECTOR']);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundNum(value, precision = 4) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** precision;
  const r = Math.round(value * factor) / factor;
  return Object.is(r, -0) ? 0 : r;
}

function cloneValue(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Find the topmost visible IMAGE fill (or any IMAGE fill with an assetId) on a node.
 */
export function getPrimaryImageFill(node) {
  if (!node || !Array.isArray(node.fills)) return null;
  // Prefer the topmost visible image fill with an assetId
  for (let i = node.fills.length - 1; i >= 0; i -= 1) {
    const fill = node.fills[i];
    if (
      fill
      && typeof fill === 'object'
      && String(fill.type || '').toUpperCase() === FILL_TYPES.IMAGE
      && fill.visible !== false
      && typeof fill.assetId === 'string'
      && fill.assetId.trim() !== ''
    ) {
      return { fill, index: i };
    }
  }
  // Fallback to any visible image fill
  for (let i = node.fills.length - 1; i >= 0; i -= 1) {
    const fill = node.fills[i];
    if (
      fill
      && typeof fill === 'object'
      && String(fill.type || '').toUpperCase() === FILL_TYPES.IMAGE
      && fill.visible !== false
    ) {
      return { fill, index: i };
    }
  }
  return null;
}

/**
 * Check whether a Document Engine node is an eligible image layer for interactive Crop Mode.
 */
export function isCroppableImageNode(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.locked) return false;
  if (!ELIGIBLE_TYPE_SET.has(String(node.type || '').toUpperCase())) return false;
  const primary = getPrimaryImageFill(node);
  return Boolean(primary && typeof primary.fill.assetId === 'string' && primary.fill.assetId.trim() !== '');
}

/**
 * Derive an initial normalized crop rectangle matching the currently rendered view with zero visual jump.
 */
export function deriveInitialCropFromFill(fill, nodeBounds, imageWidth, imageHeight) {
  const mode = String(fill?.scaleMode || IMAGE_SCALE_MODES.FILL).toUpperCase();
  if (mode === IMAGE_SCALE_MODES.CROP) {
    return normalizeImageCrop(fill?.crop || DEFAULT_IMAGE_CROP);
  }
  const iw = Math.max(1, Number(imageWidth || 1));
  const ih = Math.max(1, Number(imageHeight || 1));
  const bw = Math.max(1, Number(nodeBounds?.width ?? 1));
  const bh = Math.max(1, Number(nodeBounds?.height ?? 1));

  if (mode === IMAGE_SCALE_MODES.FILL) {
    const rects = computeImageDrawRects(
      fill,
      { x: 0, y: 0, width: bw, height: bh },
      iw,
      ih,
    );
    const drawW = Math.max(1, rects.drawW);
    const drawH = Math.max(1, rects.drawH);
    const visLeft = clamp((0 - rects.drawX) / drawW, 0, 1);
    const visTop = clamp((0 - rects.drawY) / drawH, 0, 1);
    const visRight = clamp((bw - rects.drawX) / drawW, 0, 1);
    const visBottom = clamp((bh - rects.drawY) / drawH, 0, 1);
    const cropW = visRight - visLeft;
    const cropH = visBottom - visTop;
    if (cropW >= MIN_IMAGE_CROP_SIZE && cropH >= MIN_IMAGE_CROP_SIZE) {
      return normalizeImageCrop({
        x: visLeft,
        y: visTop,
        width: cropW,
        height: cropH,
      });
    }
  }

  return { x: 0, y: 0, width: 1, height: 1 };
}

/**
 * Compute normalized crop dimensions for a target display aspect ratio (width/height in image pixels),
 * centered on the existing crop rectangle and clamped strictly inside [0, 1].
 * Source image is never distorted.
 */
export function applyCropAspectRatio(crop, targetRatio, imageWidth, imageHeight) {
  const current = normalizeImageCrop(crop);
  if (targetRatio === null || targetRatio === undefined) {
    return current;
  }
  const ratio = Number(targetRatio);
  if (!Number.isFinite(ratio) || ratio <= 0) {
    return current;
  }

  const iw = Math.max(1, Number(imageWidth || 1));
  const ih = Math.max(1, Number(imageHeight || 1));

  // Desired normalized (cropW / cropH) so that (cropW * iw) / (cropH * ih) === ratio
  const normRatio = ratio * (ih / iw);
  const currentCx = current.x + current.width / 2;
  const currentCy = current.y + current.height / 2;

  // Keep as close as possible to the existing crop's area while staying within [0, 1]
  let newW = current.width;
  let newH = newW / normRatio;

  if (newH > 1) {
    newH = 1;
    newW = newH * normRatio;
  }
  if (newW > 1) {
    newW = 1;
    newH = newW / normRatio;
  }

  if (newW < MIN_IMAGE_CROP_SIZE) {
    newW = MIN_IMAGE_CROP_SIZE;
    newH = clamp(newW / normRatio, MIN_IMAGE_CROP_SIZE, 1);
  }
  if (newH < MIN_IMAGE_CROP_SIZE) {
    newH = MIN_IMAGE_CROP_SIZE;
    newW = clamp(newH * normRatio, MIN_IMAGE_CROP_SIZE, 1);
  }

  const x = clamp(currentCx - newW / 2, 0, Math.max(0, 1 - newW));
  const y = clamp(currentCy - newH / 2, 0, Math.max(0, 1 - newH));

  return normalizeImageCrop({
    x,
    y,
    width: newW,
    height: newH,
  });
}

/**
 * Compute a non-distorting node size that preserves the image's cropped aspect ratio,
 * centered inside/around the existing node center.
 */
export function computeUndistortedNodeSize(nodeSize, crop, imageWidth, imageHeight, { preserveAxis = 'fit' } = {}) {
  const bw = Math.max(4, Number(nodeSize?.width ?? 100));
  const bh = Math.max(4, Number(nodeSize?.height ?? 100));
  const iw = Math.max(1, Number(imageWidth || 1));
  const ih = Math.max(1, Number(imageHeight || 1));
  const norm = normalizeImageCrop(crop);
  const cropAspect = Math.max(0.05, (norm.width * iw) / Math.max(1, norm.height * ih));

  if (preserveAxis === 'width') {
    return {
      width: roundNum(bw, 2),
      height: roundNum(Math.max(4, bw / cropAspect), 2),
    };
  }
  if (preserveAxis === 'height') {
    return {
      width: roundNum(Math.max(4, bh * cropAspect), 2),
      height: roundNum(bh, 2),
    };
  }

  // Fit inside the larger dimension so the cropped layer feels well-proportioned on canvas
  const maxDim = Math.max(bw, bh);
  if (cropAspect >= 1) {
    return {
      width: roundNum(maxDim, 2),
      height: roundNum(Math.max(4, maxDim / cropAspect), 2),
    };
  }
  return {
    width: roundNum(Math.max(4, maxDim * cropAspect), 2),
    height: roundNum(maxDim, 2),
  };
}

/**
 * Compute the full uncropped image rectangle in the node's local coordinate system
 * (origin = node top-left `(0, 0)`, dimensions = `nodeSize`) given the current normalized crop.
 */
export function computeFullImageRectInNodeLocal(crop, nodeSize) {
  const norm = normalizeImageCrop(crop);
  const w = Math.max(1, Number(nodeSize?.width ?? 1));
  const h = Math.max(1, Number(nodeSize?.height ?? 1));
  const fullW = w / norm.width;
  const fullH = h / norm.height;
  return {
    x: -norm.x * fullW,
    y: -norm.y * fullH,
    width: fullW,
    height: fullH,
  };
}

/**
 * Resize a normalized crop rectangle from one of 8 handles (`nw, n, ne, e, se, s, sw, w`).
 * `deltaLocal` is in node-local canvas pixels relative to the drag-start crop.
 */
export function resizeCropHandle(
  startCrop,
  handleId,
  deltaLocal,
  nodeSize,
  {
    aspectRatio = null,
    imageWidth = 1,
    imageHeight = 1,
    minSize = MIN_IMAGE_CROP_SIZE,
  } = {},
) {
  const base = normalizeImageCrop(startCrop);
  const bw = Math.max(1, Number(nodeSize?.width ?? 1));
  const bh = Math.max(1, Number(nodeSize?.height ?? 1));
  const iw = Math.max(1, Number(imageWidth || 1));
  const ih = Math.max(1, Number(imageHeight || 1));
  const fullW = bw / base.width;
  const fullH = bh / base.height;

  const dxNorm = Number(deltaLocal?.x ?? 0) / fullW;
  const dyNorm = Number(deltaLocal?.y ?? 0) / fullH;

  let left = base.x;
  let right = base.x + base.width;
  let top = base.y;
  let bottom = base.y + base.height;

  const moveW = handleId.includes('w');
  const moveE = handleId.includes('e');
  const moveN = handleId.includes('n');
  const moveS = handleId.includes('s');

  if (moveW) left = clamp(base.x + dxNorm, 0, right - minSize);
  if (moveE) right = clamp(base.x + base.width + dxNorm, left + minSize, 1);
  if (moveN) top = clamp(base.y + dyNorm, 0, bottom - minSize);
  if (moveS) bottom = clamp(base.y + base.height + dyNorm, top + minSize, 1);

  if (aspectRatio !== null && aspectRatio !== undefined && Number.isFinite(Number(aspectRatio)) && Number(aspectRatio) > 0) {
    const normRatio = Number(aspectRatio) * (ih / iw);
    const widthChanged = moveW || moveE;
    const heightChanged = moveN || moveS;

    if (widthChanged && !heightChanged) {
      let w = right - left;
      let h = w / normRatio;
      const cy = (top + bottom) / 2;
      if (h > 1) {
        h = 1;
        w = h * normRatio;
      }
      if (w < minSize) {
        w = minSize;
        h = w / normRatio;
      }
      top = clamp(cy - h / 2, 0, Math.max(0, 1 - h));
      bottom = top + h;
      if (moveW) left = clamp(right - w, 0, right - minSize);
      else right = clamp(left + w, left + minSize, 1);
    } else if (heightChanged && !widthChanged) {
      let h = bottom - top;
      let w = h * normRatio;
      const cx = (left + right) / 2;
      if (w > 1) {
        w = 1;
        h = w / normRatio;
      }
      if (h < minSize) {
        h = minSize;
        w = h * normRatio;
      }
      left = clamp(cx - w / 2, 0, Math.max(0, 1 - w));
      right = left + w;
      if (moveN) top = clamp(bottom - h, 0, bottom - minSize);
      else bottom = clamp(top + h, top + minSize, 1);
    } else {
      // Corner handle: anchor opposite corner
      const anchorX = moveW ? base.x + base.width : base.x;
      const anchorY = moveN ? base.y + base.height : base.y;
      const maxW = moveW ? anchorX : 1 - anchorX;
      const maxH = moveN ? anchorY : 1 - anchorY;

      let w = Math.max(minSize, right - left);
      let h = w / normRatio;
      if (h > maxH) {
        h = maxH;
        w = h * normRatio;
      }
      if (w > maxW) {
        w = maxW;
        h = w / normRatio;
      }
      w = Math.max(minSize, w);
      h = Math.max(minSize, h);

      if (moveW) {
        right = anchorX;
        left = clamp(anchorX - w, 0, anchorX - minSize);
      } else {
        left = anchorX;
        right = clamp(anchorX + w, anchorX + minSize, 1);
      }
      if (moveN) {
        bottom = anchorY;
        top = clamp(anchorY - h, 0, anchorY - minSize);
      } else {
        top = anchorY;
        bottom = clamp(anchorY + h, anchorY + minSize, 1);
      }
    }
  }

  return normalizeImageCrop({
    x: left,
    y: top,
    width: Math.max(minSize, right - left),
    height: Math.max(minSize, bottom - top),
  });
}

/**
 * Pan the image beneath the fixed crop boundary.
 * Moving pointer right (+dx) pulls the image right, decreasing crop.x.
 */
export function panCropImage(startCrop, deltaLocal, nodeSize) {
  const base = normalizeImageCrop(startCrop);
  const bw = Math.max(1, Number(nodeSize?.width ?? 1));
  const bh = Math.max(1, Number(nodeSize?.height ?? 1));
  const fullW = bw / base.width;
  const fullH = bh / base.height;

  const dxNorm = Number(deltaLocal?.x ?? 0) / fullW;
  const dyNorm = Number(deltaLocal?.y ?? 0) / fullH;

  return normalizeImageCrop({
    x: clamp(base.x - dxNorm, 0, Math.max(0, 1 - base.width)),
    y: clamp(base.y - dyNorm, 0, Math.max(0, 1 - base.height)),
    width: base.width,
    height: base.height,
  });
}

/**
 * Build an updated fills array with validated non-destructive crop metadata.
 * Never mutates `fill.assetId` or the original uploaded image file.
 */
export function buildCroppedFills(fills, fillIndex, crop) {
  const list = Array.isArray(fills) ? cloneValue(fills) : [];
  if (fillIndex < 0 || fillIndex >= list.length) {
    throw new Error('Invalid IMAGE fill index for crop operation.');
  }
  const normalized = normalizeImageCrop(crop);
  const check = validateImageCrop(normalized);
  if (!check.valid) {
    throw new Error(`Invalid crop metadata: ${check.errors.join(' ')}`);
  }
  const target = list[fillIndex];
  if (!target || String(target.type || '').toUpperCase() !== FILL_TYPES.IMAGE) {
    throw new Error('Target fill is not an IMAGE fill.');
  }
  list[fillIndex] = {
    ...target,
    scaleMode: IMAGE_SCALE_MODES.CROP,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    crop: normalized,
  };
  return list;
}

/**
 * Commit a crop operation as ONE atomic Undo/Redo history entry.
 * Optionally updates node position/size to stay proportional and undistorted.
 */
export function commitImageCrop({
  documentEngine,
  historyManager = null,
  nodeId,
  fillIndex = null,
  crop,
  beforeFills = null,
  beforePosition = null,
  beforeSize = null,
  nextPosition = null,
  nextSize = null,
  label = 'Crop image',
} = {}) {
  if (!documentEngine || !nodeId) {
    throw new Error('commitImageCrop requires documentEngine and nodeId.');
  }
  const node = documentEngine.getNode(nodeId);
  if (!node) {
    throw new Error(`Node "${nodeId}" does not exist.`);
  }
  const resolvedIndex = Number.isInteger(fillIndex) ? fillIndex : getPrimaryImageFill(node)?.index;
  if (!Number.isInteger(resolvedIndex) || resolvedIndex < 0) {
    throw new Error(`Node "${nodeId}" has no IMAGE fill to crop.`);
  }

  const normalized = normalizeImageCrop(crop);
  const check = validateImageCrop(normalized);
  if (!check.valid) {
    throw new Error(`Invalid crop metadata: ${check.errors.join(' ')}`);
  }

  const prevFills = beforeFills ? cloneValue(beforeFills) : cloneValue(node.fills || []);
  const prevPos = beforePosition ? cloneValue(beforePosition) : cloneValue(node.position || { x: 0, y: 0 });
  const prevSz = beforeSize ? cloneValue(beforeSize) : cloneValue(node.size || { width: 100, height: 100 });

  const nextFills = buildCroppedFills(prevFills, resolvedIndex, normalized);
  const finalPos = nextPosition
    ? { x: roundNum(Number(nextPosition.x), 2), y: roundNum(Number(nextPosition.y), 2) }
    : prevPos;
  const finalSz = nextSize
    ? { width: roundNum(Math.max(4, Number(nextSize.width)), 2), height: roundNum(Math.max(4, Number(nextSize.height)), 2) }
    : prevSz;

  const patch = { fills: nextFills };
  const changedPos = finalPos.x !== prevPos.x || finalPos.y !== prevPos.y;
  const changedSz = finalSz.width !== prevSz.width || finalSz.height !== prevSz.height;
  if (changedPos) patch.position = finalPos;
  if (changedSz) patch.size = finalSz;

  const fields = ['fills'];
  if (changedPos) fields.push('position');
  if (changedSz) fields.push('size');

  const beforeEntry = { fills: prevFills };
  const afterEntry = { fills: nextFills };
  if (changedPos) {
    beforeEntry.position = prevPos;
    afterEntry.position = finalPos;
  }
  if (changedSz) {
    beforeEntry.size = prevSz;
    afterEntry.size = finalSz;
  }

  documentEngine.updateNode(nodeId, patch);

  let recorded = false;
  if (historyManager && typeof historyManager.record === 'function') {
    recorded = Boolean(recordNodePatchIfChanged({
      historyManager,
      documentEngine,
      type: HISTORY_COMMAND_TYPES.UPDATE_PROPERTY,
      description: label,
      before: { [nodeId]: beforeEntry },
      after: { [nodeId]: afterEntry },
      metadata: { actionType: 'IMAGE_CROP', fields },
    }));
  }

  return {
    ok: true,
    nodeId,
    fillIndex: resolvedIndex,
    crop: normalized,
    position: finalPos,
    size: finalSz,
    recorded,
  };
}
