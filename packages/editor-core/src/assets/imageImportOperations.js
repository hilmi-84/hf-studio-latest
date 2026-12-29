import { NODE_TYPES, generateId } from '../../../document-engine/src/index.js';
import { createImageFill } from '../../../graphics-engine/src/index.js';
import {
  extractSvgDimensions,
  isLikelySvgText,
  sanitizeSvgContent,
} from '../../../shared/src/index.js';
import { HISTORY_COMMAND_TYPES } from '../history/historyConstants.js';
import { createInsertSubtreeCommand } from '../history/historyCommand.js';
import { captureSubtreeSnapshot } from '../history/historySnapshots.js';

export const MAX_IMPORT_IMAGE_BYTES = 2 * 1024 * 1024;
export const SUPPORTED_IMPORT_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/svg+xml',
]);
export const ACCEPTED_CLIPBOARD_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'image/gif',
]);

export function normalizeDeclaredImageMime(rawMime) {
  const lower = String(rawMime || '').trim().toLowerCase().split(';')[0].trim();
  if (lower === 'image/jpg' || lower === 'image/pjpeg') return 'image/jpeg';
  return lower;
}

export function detectClientImageMimeFromBytes(bytes) {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length < 4) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // GIF: GIF87a or GIF89a
  if (bytes.length >= 6) {
    const gifSig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5]);
    if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
      return 'image/gif';
    }
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12
    && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF'
    && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP'
  ) {
    return 'image/webp';
  }

  // AVIF: ISOBMFF ftyp container with avif/avis major or compatible brand
  if (bytes.length >= 16 && String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) === 'ftyp') {
    const boxSize = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    if (boxSize >= 16 && boxSize <= bytes.length && boxSize <= 4096 && (boxSize - 16) % 4 === 0) {
      const major = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (major === 'avif' || major === 'avis') {
        return 'image/avif';
      }
      if (major === 'mif1' || major === 'msf1' || major === 'heic' || major === 'heix') {
        for (let off = 16; off + 4 <= boxSize; off += 4) {
          const compat = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
          if (compat === 'avif' || compat === 'avis') {
            return 'image/avif';
          }
        }
      }
    }
  }

  // SVG: UTF-8 text without null bytes matching <svg root signature
  let hasNull = false;
  for (let i = 0; i < Math.min(bytes.length, 4096); i += 1) {
    if (bytes[i] === 0) {
      hasNull = true;
      break;
    }
  }
  if (!hasNull) {
    const decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { fatal: false }) : null;
    const text = decoder
      ? decoder.decode(bytes)
      : Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    if (isLikelySvgText(text)) {
      return 'image/svg+xml';
    }
  }

  return null;
}

/**
 * Pure binary header reader returning natural { width, height } for PNG, JPEG, GIF, and WebP
 * (fallback when browser Image/createImageBitmap is unavailable or instant header inspection is needed).
 */
export function extractRasterDimensionsFromBytes(bytes, mimeType = '') {
  if (!bytes || typeof bytes.length !== 'number') return null;
  const mime = mimeType || detectClientImageMimeFromBytes(bytes);

  if (mime === 'image/png' && bytes.length >= 24) {
    const w = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const h = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  if (mime === 'image/gif' && bytes.length >= 10) {
    const w = bytes[6] | (bytes[7] << 8);
    const h = bytes[8] | (bytes[9] << 8);
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  if (mime === 'image/webp' && bytes.length >= 30) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (w > 0 && h > 0) return { width: w, height: h };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
      const w = 1 + (bits & 0x3fff);
      const h = 1 + ((bits >>> 14) & 0x3fff);
      if (w > 0 && h > 0) return { width: w, height: h };
    } else if (chunk === 'VP8 ' && bytes.length >= 30) {
      const w = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const h = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  }

  if (mime === 'image/avif' && bytes.length >= 32) {
    const readU32 = (off) => ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
    const scanBoxes = (start, end, depth = 0) => {
      if (depth > 4) return null;
      let pos = start;
      while (pos + 8 <= end) {
        const size = readU32(pos);
        if (size < 8 || pos + size > end) break;
        const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        if (type === 'ispe' && size >= 20) {
          const w = readU32(pos + 12);
          const h = readU32(pos + 16);
          if (w > 0 && h > 0 && w <= 32768 && h <= 32768) {
            return { width: w, height: h };
          }
        } else if (type === 'meta' && size >= 12) {
          const found = scanBoxes(pos + 12, pos + size, depth + 1);
          if (found) return found;
        } else if (type === 'iprp' || type === 'ipco') {
          const found = scanBoxes(pos + 8, pos + size, depth + 1);
          if (found) return found;
        }
        pos += size;
      }
      return null;
    };
    const dims = scanBoxes(0, bytes.length, 0);
    if (dims) return dims;
  }

  if (mime === 'image/jpeg' && bytes.length >= 4) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2) break;
      const isSof = (marker >= 0xc0 && marker <= 0xc3)
        || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb)
        || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && i + 8 < bytes.length) {
        const h = (bytes[i + 5] << 8) | bytes[i + 6];
        const w = (bytes[i + 7] << 8) | bytes[i + 8];
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      i += 2 + segLen;
    }
  }

  return null;
}

export function uint8ArrayToBase64(bytes) {
  if (!bytes || typeof bytes.length !== 'number') return '';
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

/**
 * Validate and prepare image bytes for safe upload & placement.
 * Rejects empty/oversized payloads, spoofed MIME types, unsupported formats, and unsafe SVG content.
 */
export function validateAndPrepareClientImageBytes({
  bytes,
  fileName = 'image',
  declaredMime = '',
  allowGif = true,
} = {}) {
  const byteView = bytes instanceof Uint8Array
    ? bytes
    : (bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : null);

  if (!byteView || byteView.length === 0) {
    return { valid: false, code: 'EMPTY_IMAGE', error: 'Image file is empty.' };
  }
  if (byteView.length > MAX_IMPORT_IMAGE_BYTES) {
    return {
      valid: false,
      code: 'IMAGE_TOO_LARGE',
      error: `Image "${fileName}" exceeds the 2 MB upload limit.`,
    };
  }

  const allowedSet = allowGif ? ACCEPTED_CLIPBOARD_IMAGE_MIMES : SUPPORTED_IMPORT_IMAGE_MIMES;
  const normalizedDeclared = normalizeDeclaredImageMime(declaredMime);
  const detectedMime = detectClientImageMimeFromBytes(byteView);

  if (!detectedMime || !allowedSet.has(detectedMime)) {
    return {
      valid: false,
      code: 'UNSUPPORTED_IMAGE_FORMAT',
      error: `Unsupported image format for "${fileName}". Use PNG, JPEG, WebP, or sanitized SVG.`,
    };
  }

  if (
    normalizedDeclared
    && normalizedDeclared !== 'application/octet-stream'
    && normalizedDeclared !== detectedMime
  ) {
    return {
      valid: false,
      code: 'IMAGE_MIME_MISMATCH',
      error: `File "${fileName}" content does not match its declared MIME type (${normalizedDeclared}).`,
    };
  }

  let finalBytes = byteView;
  let svgDimensions = null;
  if (detectedMime === 'image/svg+xml') {
    const decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8', { fatal: false }) : null;
    const rawSvg = decoder
      ? decoder.decode(byteView)
      : Array.from(byteView, (b) => String.fromCharCode(b)).join('');
    const sanitized = sanitizeSvgContent(rawSvg);
    if (!sanitized.valid || !sanitized.svgText) {
      return {
        valid: false,
        code: 'INVALID_SVG_CONTENT',
        error: sanitized.reason || `SVG "${fileName}" failed security validation.`,
      };
    }
    const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;
    finalBytes = encoder
      ? encoder.encode(sanitized.svgText)
      : Uint8Array.from(sanitized.svgText.split('').map((c) => c.charCodeAt(0) & 0xff));

    if (finalBytes.length > MAX_IMPORT_IMAGE_BYTES) {
      return {
        valid: false,
        code: 'IMAGE_TOO_LARGE',
        error: `SVG "${fileName}" exceeds the 2 MB upload limit.`,
      };
    }
    svgDimensions = { width: sanitized.width, height: sanitized.height };
  }

  const fallbackExt = detectedMime === 'image/jpeg'
    ? '.jpg'
    : (detectedMime === 'image/webp'
      ? '.webp'
      : (detectedMime === 'image/avif'
        ? '.avif'
        : (detectedMime === 'image/svg+xml'
          ? '.svg'
          : (detectedMime === 'image/gif' ? '.gif' : '.png'))));

  return {
    valid: true,
    mimeType: detectedMime,
    fileName: fileName && String(fileName).trim() ? String(fileName).trim() : `image${fallbackExt}`,
    bytes: finalBytes,
    base64: uint8ArrayToBase64(finalBytes),
    svgDimensions,
  };
}

export function deriveImageLayerName(fileName, fallback = 'Image') {
  if (typeof fileName !== 'string' || !fileName.trim()) {
    return fallback;
  }
  const base = fileName.replace(/\\/g, '/').split('/').pop() || '';
  const withoutExt = base.replace(/\.[A-Za-z0-9]{1,8}$/, '').trim();
  const clean = (withoutExt || base.trim() || fallback)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 100);
  return clean || fallback;
}

/**
 * Compute canvas placement boxes for 1 or N imported images so each preserves
 * its natural dimensions and aspect ratio cleanly centered around `targetPosition`.
 */
export function computeImportedImagePlacements(items, targetPosition = null) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];

  const anchorX = Number.isFinite(Number(targetPosition?.x)) ? Number(targetPosition.x) : 220;
  const anchorY = Number.isFinite(Number(targetPosition?.y)) ? Number(targetPosition.y) : 180;
  const GAP = 24;

  const sized = list.map((item) => {
    const w = Math.max(4, Math.round(Number(item?.width) || Number(item?.naturalWidth) || 256));
    const h = Math.max(4, Math.round(Number(item?.height) || Number(item?.naturalHeight) || 256));
    return { item, w, h };
  });

  if (sized.length === 1) {
    const { item, w, h } = sized[0];
    return [{
      item,
      width: w,
      height: h,
      x: Math.round((anchorX - w / 2) * 100) / 100,
      y: Math.round((anchorY - h / 2) * 100) / 100,
    }];
  }

  const cols = Math.min(4, sized.length);
  const rows = [];
  for (let i = 0; i < sized.length; i += cols) {
    const rowItems = sized.slice(i, i + cols);
    const rowWidth = rowItems.reduce((acc, entry, idx) => acc + entry.w + (idx > 0 ? GAP : 0), 0);
    const rowHeight = rowItems.reduce((acc, entry) => Math.max(acc, entry.h), 0);
    rows.push({ items: rowItems, rowWidth, rowHeight });
  }

  const totalWidth = rows.reduce((acc, row) => Math.max(acc, row.rowWidth), 0);
  const totalHeight = rows.reduce((acc, row, idx) => acc + row.rowHeight + (idx > 0 ? GAP : 0), 0);

  const placements = [];
  let cursorY = anchorY - totalHeight / 2;
  for (const row of rows) {
    let cursorX = anchorX - totalWidth / 2;
    for (const entry of row.items) {
      placements.push({
        item: entry.item,
        width: entry.w,
        height: entry.h,
        x: Math.round(cursorX * 100) / 100,
        y: Math.round(cursorY * 100) / 100,
      });
      cursorX += entry.w + GAP;
    }
    cursorY += row.rowHeight + GAP;
  }
  return placements;
}

/**
 * Create native RECTANGLE IMAGE-fill layers for imported assets inside DocumentEngine,
 * select all created layers, and record one atomic CREATE_NODE command in HistoryManager.
 */
export function placeImportedImageLayers({
  documentEngine,
  documentId = null,
  targetPageId = null,
  importedImages = [],
  targetPosition = null,
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !Array.isArray(importedImages) || importedImages.length === 0) {
    return { placed: false, count: 0, nodes: [], nodeIds: [] };
  }

  const resolvedDocId = documentId || selectionEngine?.getState?.()?.documentId;
  const doc = resolvedDocId ? documentEngine.getDocument(resolvedDocId) : null;
  const pageId = targetPageId || doc?.activePageId;
  if (!doc || !pageId || !documentEngine.getPage(pageId)) {
    return { placed: false, count: 0, nodes: [], nodeIds: [] };
  }

  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [];
  const placements = computeImportedImagePlacements(importedImages, targetPosition);
  const createdNodes = [];

  for (let i = 0; i < placements.length; i += 1) {
    const plan = placements[i];
    const asset = plan.item?.asset;
    if (!asset?.id) continue;

    const layerName = deriveImageLayerName(plan.item?.fileName || asset.fileName);
    const created = documentEngine.createNode(pageId, {
      id: generateId('node'),
      type: NODE_TYPES.RECTANGLE,
      name: layerName,
      parentId: null,
      index: i, // DEC-010 frontmost group order matching upload order
      visible: true,
      locked: false,
      opacity: 1,
      position: { x: plan.x, y: plan.y },
      size: { width: plan.width, height: plan.height },
      rotation: 0,
      fills: [
        createImageFill({
          assetId: asset.id,
          scaleMode: 'FILL',
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        }),
      ],
      strokes: [],
      effects: [],
      metadata: {
        isImageLayer: true,
        assetId: asset.id,
        originalFileName: asset.fileName || plan.item?.fileName || 'image',
        mimeType: asset.mimeType || plan.item?.mimeType || 'image/png',
        naturalWidth: plan.width,
        naturalHeight: plan.height,
      },
    });
    createdNodes.push(created);
  }

  if (createdNodes.length === 0) {
    return { placed: false, count: 0, nodes: [], nodeIds: [] };
  }

  const createdIds = createdNodes.map((n) => n.id);
  if (selectionEngine) {
    if (createdIds.length === 1 && typeof selectionEngine.select === 'function') {
      selectionEngine.select(createdIds[0]);
    } else if (typeof selectionEngine.selectMultiple === 'function') {
      selectionEngine.selectMultiple(createdIds);
    }
  }

  if (historyManager && !historyManager.isApplying?.()) {
    const subtrees = createdIds
      .map((id) => captureSubtreeSnapshot(documentEngine, id))
      .filter(Boolean);
    if (subtrees.length > 0) {
      const description = createdNodes.length === 1
        ? `Import image ${createdNodes[0].name}`
        : `Import ${createdNodes.length} images`;
      const cmd = createInsertSubtreeCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.CREATE_NODE,
        description,
        subtrees,
        selectionBefore,
        selectionAfter: selectionEngine?.getSelectedNodeIds?.() || createdIds,
      });
      historyManager.record(cmd, { coalesce: false });
    }
  }

  return {
    placed: true,
    count: createdNodes.length,
    nodes: createdNodes,
    nodeIds: createdIds,
  };
}

export { extractSvgDimensions, sanitizeSvgContent };
