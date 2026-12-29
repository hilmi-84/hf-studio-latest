import { cloneValue, generateId } from '../../../document-engine/src/constants.js';
import {
  computeTextLayout,
  getNodeTextData,
  resolveFontStack,
  resolveTextFill,
} from '../../../text-engine/src/index.js';
import {
  FILL_TYPES,
  buildSiblingMaskRuns,
  isMaskNode,
} from '../../../graphics-engine/src/index.js';

export const EXPORT_FORMATS = Object.freeze({
  PNG: 'png',
  JPEG: 'jpeg',
  SVG: 'svg',
  PDF: 'pdf',
});

export const EXPORT_FORMAT_OPTIONS = Object.freeze([
  { id: EXPORT_FORMATS.PNG, label: 'PNG', mimeType: 'image/png', extension: 'png', supportsTransparency: true, supportsScale: true, supportsDimensions: true, supportsBackground: true },
  { id: EXPORT_FORMATS.JPEG, label: 'JPG', mimeType: 'image/jpeg', extension: 'jpg', supportsTransparency: false, supportsScale: true, supportsDimensions: true, supportsBackground: true },
  { id: EXPORT_FORMATS.SVG, label: 'SVG', mimeType: 'image/svg+xml', extension: 'svg', supportsTransparency: true, supportsScale: false, supportsDimensions: true, supportsBackground: true },
  { id: EXPORT_FORMATS.PDF, label: 'PDF', mimeType: 'application/pdf', extension: 'pdf', supportsTransparency: false, supportsScale: true, supportsDimensions: true, supportsBackground: true },
]);

export const EXPORT_SCALE_OPTIONS = Object.freeze([
  { value: 1, label: '1x' },
  { value: 2, label: '2x' },
  { value: 3, label: '3x' },
]);

export const MAX_EXPORT_SCALE = 4;
export const MIN_EXPORT_SCALE = 0.25;
export const MAX_EXPORT_DIMENSION_PX = 8192;
export const DEFAULT_EXPORT_BACKGROUND = '#FFFFFF';
export const DEFAULT_JPEG_QUALITY = 0.92;

const FORMAT_MAP = new Map(EXPORT_FORMAT_OPTIONS.map((f) => [f.id, f]));
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function getExportFormatMeta(format) {
  const key = String(format || 'png').trim().toLowerCase();
  const normalized = key === 'jpg' ? 'jpeg' : key;
  return FORMAT_MAP.get(normalized) || null;
}

export function normalizeExportFormat(format) {
  const meta = getExportFormatMeta(format);
  return meta ? meta.id : EXPORT_FORMATS.PNG;
}

export function clampExportScale(rawScale) {
  const num = Number(rawScale);
  if (!Number.isFinite(num)) return 1;
  return Math.max(MIN_EXPORT_SCALE, Math.min(MAX_EXPORT_SCALE, Math.round(num * 100) / 100));
}

export function normalizeExportColor(rawColor, fallback = DEFAULT_EXPORT_BACKGROUND) {
  if (typeof rawColor !== 'string') return fallback;
  const trimmed = rawColor.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return trimmed.slice(0, 7).toUpperCase();
}

export function normalizeExportSetting(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const format = normalizeExportFormat(src.format);
  const meta = getExportFormatMeta(format);
  const scale = clampExportScale(src.scale ?? 1);
  const customWidth = Number(src.customWidth);
  const customHeight = Number(src.customHeight);
  const qualityNum = Number(src.quality);

  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : generateId('exp'),
    format,
    scale,
    suffix: typeof src.suffix === 'string' ? src.suffix.trim().slice(0, 24) : (scale > 1 && meta.supportsScale ? `@${scale}x` : ''),
    customWidth: Number.isFinite(customWidth) && customWidth > 0 ? Math.min(MAX_EXPORT_DIMENSION_PX, Math.round(customWidth)) : null,
    customHeight: Number.isFinite(customHeight) && customHeight > 0 ? Math.min(MAX_EXPORT_DIMENSION_PX, Math.round(customHeight)) : null,
    transparent: meta.supportsTransparency ? Boolean(src.transparent !== false) : false,
    backgroundColor: normalizeExportColor(src.backgroundColor, DEFAULT_EXPORT_BACKGROUND),
    quality: Number.isFinite(qualityNum) && qualityNum >= 0.1 && qualityNum <= 1 ? qualityNum : DEFAULT_JPEG_QUALITY,
  };
}

export function getNodeExportSettings(node) {
  const raw = node?.metadata?.exports;
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => normalizeExportSetting(item));
}

export function setNodeExportSettings(engine, nodeId, settings) {
  const node = engine?.getNode?.(nodeId);
  if (!node) return { ok: false, error: 'Node not found.' };
  const normalized = (Array.isArray(settings) ? settings : []).map((s) => normalizeExportSetting(s));
  const nextMeta = cloneValue(node.metadata || {});
  if (normalized.length === 0) {
    delete nextMeta.exports;
  } else {
    nextMeta.exports = normalized;
  }
  engine.updateNode(node.id, { metadata: nextMeta });
  return { ok: true, exports: normalized };
}

export function getPageExportSettings(page) {
  const raw = page?.metadata?.exports;
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => normalizeExportSetting(item));
}

export function setPageExportSettings(engine, pageId, settings) {
  const page = engine?.getPage?.(pageId);
  if (!page) return { ok: false, error: 'Page not found.' };
  const normalized = (Array.isArray(settings) ? settings : []).map((s) => normalizeExportSetting(s));
  const nextMeta = cloneValue(page.metadata || {});
  if (normalized.length === 0) {
    delete nextMeta.exports;
  } else {
    nextMeta.exports = normalized;
  }
  engine.updatePage(page.id, { metadata: nextMeta });
  return { ok: true, exports: normalized };
}

/**
 * Sanitize an exported file name to be strictly safe on all OSes and HTTP headers.
 */
export function sanitizeExportFileName(baseName, { suffix = '', extension = 'png' } = {}) {
  const safeExt = String(extension || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const cleanedBase = String(baseName || 'export')
    .trim()
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80) || 'export';

  const cleanedSuffix = String(suffix || '')
    .trim()
    .replace(/[^a-zA-Z0-9@_.-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .slice(0, 24);

  return `${cleanedBase}${cleanedSuffix}.${safeExt}`;
}

/**
 * Compute axis-aligned bounding box of a single node or list of nodes.
 */
export function computeExportBoundsForNodes(nodes, { padding = 0 } = {}) {
  const list = (Array.isArray(nodes) ? nodes : []).filter(Boolean);
  if (list.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of list) {
    const x = Number(node.position?.x ?? 0);
    const y = Number(node.position?.y ?? 0);
    const w = Math.max(0, Number(node.size?.width ?? 0));
    const h = Math.max(0, Number(node.size?.height ?? 0));
    const rot = Number(node.rotation ?? 0);

    if (rot !== 0 && Number.isFinite(rot)) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rad = (rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const corners = [
        [x - cx, y - cy],
        [x + w - cx, y - cy],
        [x + w - cx, y + h - cy],
        [x - cx, y + h - cy],
      ];
      for (const [dx, dy] of corners) {
        const rx = cx + dx * cos - dy * sin;
        const ry = cy + dx * sin + dy * cos;
        minX = Math.min(minX, rx);
        minY = Math.min(minY, ry);
        maxX = Math.max(maxX, rx);
        maxY = Math.max(maxY, ry);
      }
    } else {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const pad = Math.max(0, Number(padding) || 0);
  const width = Math.max(1, maxX - minX + pad * 2);
  const height = Math.max(1, maxY - minY + pad * 2);
  return {
    x: minX - pad,
    y: minY - pad,
    width,
    height,
  };
}

export function resolveExportOutputDimensions(bounds, setting) {
  const baseW = Math.max(1, Number(bounds?.width || 1));
  const baseH = Math.max(1, Number(bounds?.height || 1));
  const scale = clampExportScale(setting?.scale ?? 1);

  let width = Math.round(baseW * scale);
  let height = Math.round(baseH * scale);

  const cw = Number(setting?.customWidth);
  const ch = Number(setting?.customHeight);
  if (Number.isFinite(cw) && cw > 0 && Number.isFinite(ch) && ch > 0) {
    width = Math.round(cw);
    height = Math.round(ch);
  } else if (Number.isFinite(cw) && cw > 0) {
    width = Math.round(cw);
    height = Math.round((cw / baseW) * baseH);
  } else if (Number.isFinite(ch) && ch > 0) {
    height = Math.round(ch);
    width = Math.round((ch / baseH) * baseW);
  }

  // Clamp proportionally if exceeding max pixel dimension
  if (width > MAX_EXPORT_DIMENSION_PX || height > MAX_EXPORT_DIMENSION_PX) {
    const ratio = Math.min(MAX_EXPORT_DIMENSION_PX / width, MAX_EXPORT_DIMENSION_PX / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
    scaleX: width / baseW,
    scaleY: height / baseH,
  };
}

/**
 * Resolve export target metadata & node branches for a selected node list or an entire page.
 */
export function resolveExportTarget(engine, { pageId = null, nodeIds = [] } = {}) {
  if (!engine) return null;
  const ids = Array.isArray(nodeIds) ? nodeIds.filter((id) => typeof id === 'string' && id.trim()) : [];

  if (ids.length > 0) {
    const idSet = new Set(ids);
    const rootSelected = [];
    for (const id of ids) {
      const node = engine.getNode(id);
      if (!node) continue;
      // Exclude descendants when their ancestor is also selected to prevent double-rendering
      let hasSelectedAncestor = false;
      let parentId = node.parentId;
      while (parentId) {
        if (idSet.has(parentId)) {
          hasSelectedAncestor = true;
          break;
        }
        parentId = engine.getNode(parentId)?.parentId ?? null;
      }
      if (!hasSelectedAncestor) {
        rootSelected.push(node);
      }
    }

    if (rootSelected.length === 0) return null;
    const targetPageId = rootSelected[0].pageId;
    const fullTree = engine.getNodeTree(targetPageId);
    const selectedSet = new Set(rootSelected.map((n) => n.id));
    const branches = [];

    function collect(branchList) {
      for (const b of branchList) {
        if (selectedSet.has(b.node.id)) {
          branches.push(b);
        } else if (Array.isArray(b.children) && b.children.length > 0) {
          collect(b.children);
        }
      }
    }
    collect(fullTree);

    const bounds = computeExportBoundsForNodes(rootSelected);
    if (!bounds) return null;

    return {
      kind: rootSelected.length === 1 ? 'node' : 'selection',
      name: rootSelected.length === 1 ? rootSelected[0].name : `${rootSelected.length}-layers`,
      pageId: targetPageId,
      nodeIds: rootSelected.map((n) => n.id),
      bounds,
      branches,
      pageBackgroundColor: engine.getPage(targetPageId)?.backgroundColor || '#3A3A3A',
    };
  }

  const page = pageId ? engine.getPage(pageId) : null;
  if (!page) return null;
  const branches = engine.getNodeTree(page.id);
  const rootNodes = branches.map((b) => b.node).filter(Boolean);
  const bounds = computeExportBoundsForNodes(rootNodes, { padding: 32 }) || {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  };
  return {
    kind: 'page',
    name: page.name || 'Page',
    pageId: page.id,
    nodeIds: [],
    bounds,
    branches,
    pageBackgroundColor: page.backgroundColor || '#3A3A3A',
  };
}

/* =========================================================
   Safe Pure SVG Exporter (Zero Scripts / Zero Unsafe URLs)
   ========================================================= */

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n * 100) / 100);
}

function buildSvgVectorPathD(vectorPath, offsetX = 0, offsetY = 0) {
  if (!vectorPath || !Array.isArray(vectorPath.contours)) return '';
  const parts = [];
  for (const contour of vectorPath.contours) {
    const anchors = Array.isArray(contour?.anchors) ? contour.anchors : [];
    if (anchors.length === 0) continue;
    const first = anchors[0];
    parts.push(`M ${fmtNum(first.x + offsetX)} ${fmtNum(first.y + offsetY)}`);
    for (let i = 1; i < anchors.length; i += 1) {
      const prev = anchors[i - 1];
      const curr = anchors[i];
      const hasHandle = prev.outHandle || curr.inHandle;
      if (hasHandle) {
        const c1x = prev.x + (prev.outHandle?.x ?? 0) + offsetX;
        const c1y = prev.y + (prev.outHandle?.y ?? 0) + offsetY;
        const c2x = curr.x + (curr.inHandle?.x ?? 0) + offsetX;
        const c2y = curr.y + (curr.inHandle?.y ?? 0) + offsetY;
        parts.push(`C ${fmtNum(c1x)} ${fmtNum(c1y)}, ${fmtNum(c2x)} ${fmtNum(c2y)}, ${fmtNum(curr.x + offsetX)} ${fmtNum(curr.y + offsetY)}`);
      } else {
        parts.push(`L ${fmtNum(curr.x + offsetX)} ${fmtNum(curr.y + offsetY)}`);
      }
    }
    if (contour.closed && anchors.length > 1) {
      const last = anchors[anchors.length - 1];
      const hasCloseHandle = last.outHandle || first.inHandle;
      if (hasCloseHandle) {
        const c1x = last.x + (last.outHandle?.x ?? 0) + offsetX;
        const c1y = last.y + (last.outHandle?.y ?? 0) + offsetY;
        const c2x = first.x + (first.inHandle?.x ?? 0) + offsetX;
        const c2y = first.y + (first.inHandle?.y ?? 0) + offsetY;
        parts.push(`C ${fmtNum(c1x)} ${fmtNum(c1y)}, ${fmtNum(c2x)} ${fmtNum(c2y)}, ${fmtNum(first.x + offsetX)} ${fmtNum(first.y + offsetY)}`);
      }
      parts.push('Z');
    }
  }
  return parts.join(' ');
}

function buildSvgFillPaint(fill, defs, nextDefId) {
  if (!fill || fill.visible === false) return null;
  if (fill.type === FILL_TYPES.GRADIENT_LINEAR) {
    const id = nextDefId('grad');
    const sx = fmtNum((fill.start?.x ?? 0) * 100);
    const sy = fmtNum((fill.start?.y ?? 0) * 100);
    const ex = fmtNum((fill.end?.x ?? 1) * 100);
    const ey = fmtNum((fill.end?.y ?? 1) * 100);
    const stops = (Array.isArray(fill.stops) ? fill.stops : []).map((s) => (
      `<stop offset="${fmtNum((s.position ?? 0) * 100)}%" stop-color="${escapeXml(normalizeExportColor(s.color, '#0D99FF'))}" stop-opacity="${fmtNum(s.opacity ?? 1)}" />`
    )).join('');
    defs.push(`<linearGradient id="${id}" x1="${sx}%" y1="${sy}%" x2="${ex}%" y2="${ey}%">${stops}</linearGradient>`);
    return { paint: `url(#${id})`, opacity: Number.isFinite(fill.opacity) ? fill.opacity : 1 };
  }
  if (fill.type === FILL_TYPES.GRADIENT_RADIAL) {
    const id = nextDefId('rgrad');
    const cx = fmtNum((fill.center?.x ?? 0.5) * 100);
    const cy = fmtNum((fill.center?.y ?? 0.5) * 100);
    const r = fmtNum((fill.radius ?? 0.5) * 100);
    const stops = (Array.isArray(fill.stops) ? fill.stops : []).map((s) => (
      `<stop offset="${fmtNum((s.position ?? 0) * 100)}%" stop-color="${escapeXml(normalizeExportColor(s.color, '#0D99FF'))}" stop-opacity="${fmtNum(s.opacity ?? 1)}" />`
    )).join('');
    defs.push(`<radialGradient id="${id}" cx="${cx}%" cy="${cy}%" r="${r}%">${stops}</radialGradient>`);
    return { paint: `url(#${id})`, opacity: Number.isFinite(fill.opacity) ? fill.opacity : 1 };
  }
  if (fill.type === FILL_TYPES.IMAGE) {
    return null;
  }
  if (typeof fill.color === 'string' && HEX_COLOR_RE.test(fill.color.trim())) {
    return {
      paint: normalizeExportColor(fill.color, '#000000'),
      opacity: Number.isFinite(fill.opacity) ? Math.max(0, Math.min(1, fill.opacity)) : 1,
    };
  }
  return null;
}

function getSvgStrokeAttrs(node) {
  const strokes = (Array.isArray(node.strokes) ? node.strokes : []).filter((s) => s && s.visible !== false);
  if (strokes.length === 0) return '';
  const stroke = strokes[0];
  const color = normalizeExportColor(stroke.color, '#000000');
  const width = Math.max(0, Number(stroke.width ?? 1));
  if (width <= 0) return '';
  const opacity = Number.isFinite(stroke.opacity) ? Math.max(0, Math.min(1, stroke.opacity)) : 1;
  const dash = Array.isArray(stroke.dashPattern) && stroke.dashPattern.length > 0
    ? ` stroke-dasharray="${stroke.dashPattern.map(fmtNum).join(' ')}"`
    : '';
  return ` stroke="${escapeXml(color)}" stroke-width="${fmtNum(width)}" stroke-opacity="${fmtNum(opacity)}"${dash}`;
}

function renderSvgNodeShape(node, defs, nextDefId) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const radius = Math.max(0, Math.min(Number(node.metadata?.cornerRadius ?? 0), Math.min(w, h) / 2));
  const visibleFills = (Array.isArray(node.fills) ? node.fills : []).filter((f) => f && f.visible !== false);
  const primaryFill = visibleFills.length > 0
    ? buildSvgFillPaint(visibleFills[visibleFills.length - 1], defs, nextDefId)
    : null;
  const fillAttrs = primaryFill
    ? `fill="${escapeXml(primaryFill.paint)}" fill-opacity="${fmtNum(primaryFill.opacity)}"`
    : 'fill="none"';
  const strokeAttrs = getSvgStrokeAttrs(node);

  if (node.type === 'ELLIPSE') {
    return `<ellipse cx="${fmtNum(x + w / 2)}" cy="${fmtNum(y + h / 2)}" rx="${fmtNum(w / 2)}" ry="${fmtNum(h / 2)}" ${fillAttrs}${strokeAttrs} />`;
  }

  if (node.type === 'LINE') {
    const endMarker = node.metadata?.lineEndCap === 'arrow' || node.metadata?.arrowEnd
      ? (() => {
          const mid = nextDefId('arrow');
          const color = normalizeExportColor(node.strokes?.[0]?.color, '#FFFFFF');
          defs.push(`<marker id="${mid}" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0,0 L0,6 L9,3 z" fill="${escapeXml(color)}" /></marker>`);
          return ` marker-end="url(#${mid})"`;
        })()
      : '';
    return `<line x1="${fmtNum(x)}" y1="${fmtNum(y + h / 2)}" x2="${fmtNum(x + w)}" y2="${fmtNum(y + h / 2)}" fill="none"${strokeAttrs || ' stroke="#FFFFFF" stroke-width="1"'}${endMarker} />`;
  }

  if (node.type === 'VECTOR' && node.vectorPath) {
    const d = buildSvgVectorPathD(node.vectorPath, x, y);
    if (!d) return '';
    const fillRule = node.vectorPath.fillRule === 'evenodd' ? ' fill-rule="evenodd"' : '';
    return `<path d="${escapeXml(d)}"${fillRule} ${fillAttrs}${strokeAttrs} />`;
  }

  if (node.type === 'TEXT') {
    const textData = getNodeTextData(node);
    const layout = computeTextLayout(node, { width: w, height: h });
    const fontFamily = resolveFontStack(textData.fontFamily).replace(/"/g, "'");
    const fontSize = Number(textData.fontSize || 16);
    const fontWeight = Number(textData.fontWeight || 400);
    const fontStyle = textData.fontStyle === 'italic' ? 'italic' : 'normal';
    const textFill = resolveTextFill(node);
    const color = normalizeExportColor(textFill?.color || '#FFFFFF', '#FFFFFF');
    const anchor = textData.textAlign === 'center'
      ? 'middle'
      : textData.textAlign === 'right'
        ? 'end'
        : 'start';
    const anchorX = anchor === 'middle' ? x + w / 2 : anchor === 'end' ? x + w : x;
    const letterSpacingAttr = Number(textData.letterSpacing)
      ? ` letter-spacing="${fmtNum(textData.letterSpacing)}"`
      : '';
    const decorationAttr = textData.textDecoration === 'underline'
      ? ' text-decoration="underline"'
      : textData.textDecoration === 'strikethrough'
        ? ' text-decoration="line-through"'
        : '';
    const lines = Array.isArray(layout.lines) ? layout.lines : [];
    const spans = lines.map((line) => {
      const ly = y + Number(line.baselineY ?? line.y ?? fontSize);
      return `<text x="${fmtNum(anchorX)}" y="${fmtNum(ly)}" font-family="${escapeXml(fontFamily)}" font-size="${fmtNum(fontSize)}" font-weight="${fmtNum(fontWeight)}" font-style="${escapeXml(fontStyle)}" text-anchor="${anchor}" fill="${escapeXml(color)}" fill-opacity="${fmtNum(textFill?.opacity ?? 1)}"${letterSpacingAttr}${decorationAttr}>${escapeXml(line.text ?? '')}</text>`;
    });
    return spans.join('');
  }

  if (node.type === 'GROUP') {
    return '';
  }

  const rxAttr = radius > 0 ? ` rx="${fmtNum(radius)}" ry="${fmtNum(radius)}"` : '';
  return `<rect x="${fmtNum(x)}" y="${fmtNum(y)}" width="${fmtNum(w)}" height="${fmtNum(h)}"${rxAttr} ${fillAttrs}${strokeAttrs} />`;
}

/**
 * Generate a strictly escaped, script-free SVG document from actual Document Engine nodes.
 */
export function generateSvgForExport(engine, target, setting = {}) {
  const normalized = normalizeExportSetting({ ...setting, format: EXPORT_FORMATS.SVG });
  const bounds = target?.bounds;
  if (!engine || !bounds) {
    throw new Error('Valid export target is required to generate SVG.');
  }

  const dims = resolveExportOutputDimensions(bounds, normalized);
  const defs = [];
  let defSeq = 0;
  const nextDefId = (prefix) => {
    defSeq += 1;
    return `hf-${prefix}-${defSeq}`;
  };

  function expandBranch(branch) {
    const node = branch?.node;
    if (!node) return branch;
    if (node.type === 'INSTANCE' && !node.isVirtual && typeof engine.resolveInstanceTree === 'function') {
      const resolved = engine.resolveInstanceTree(node.id);
      if (resolved) {
        return {
          ...branch,
          node: resolved.node,
          children: resolved.children || [],
        };
      }
    }
    return {
      ...branch,
      children: Array.isArray(branch.children) ? branch.children.map(expandBranch) : [],
    };
  }

  function renderSiblings(branches) {
    if (!Array.isArray(branches) || branches.length === 0) return '';
    const hasMask = branches.some((b) => isMaskNode(b?.node));
    if (!hasMask) {
      const out = [];
      for (let i = branches.length - 1; i >= 0; i -= 1) {
        out.push(renderBranch(branches[i]));
      }
      return out.join('');
    }
    const runs = buildSiblingMaskRuns(branches);
    const out = [];
    for (const run of runs) {
      const maskNode = run.maskBranch?.node;
      if (!maskNode) {
        for (const child of run.branches) {
          out.push(renderBranch(child));
        }
        continue;
      }
      if (maskNode.visible === false || Number(maskNode.opacity ?? 1) <= 0) continue;
      const clipId = nextDefId('mask');
      const mx = Number(maskNode.position?.x ?? 0);
      const my = Number(maskNode.position?.y ?? 0);
      const mw = Math.max(0, Number(maskNode.size?.width ?? 0));
      const mh = Math.max(0, Number(maskNode.size?.height ?? 0));
      const mr = Math.max(0, Math.min(Number(maskNode.metadata?.cornerRadius ?? 0), Math.min(mw, mh) / 2));
      const clipShape = maskNode.type === 'ELLIPSE'
        ? `<ellipse cx="${fmtNum(mx + mw / 2)}" cy="${fmtNum(my + mh / 2)}" rx="${fmtNum(mw / 2)}" ry="${fmtNum(mh / 2)}" />`
        : maskNode.type === 'VECTOR' && maskNode.vectorPath
          ? `<path d="${escapeXml(buildSvgVectorPathD(maskNode.vectorPath, mx, my))}" />`
          : `<rect x="${fmtNum(mx)}" y="${fmtNum(my)}" width="${fmtNum(mw)}" height="${fmtNum(mh)}"${mr > 0 ? ` rx="${fmtNum(mr)}" ry="${fmtNum(mr)}"` : ''} />`;
      defs.push(`<clipPath id="${clipId}">${clipShape}</clipPath>`);
      out.push(renderBranch(run.maskBranch));
      const inner = run.branches.map((b) => renderBranch(b)).join('');
      out.push(`<g clip-path="url(#${clipId})">${inner}</g>`);
    }
    return out.join('');
  }

  function renderBranch(rawBranch) {
    const branch = expandBranch(rawBranch);
    const node = branch?.node;
    if (!node || node.visible === false) return '';
    const opacity = Number.isFinite(node.opacity) ? Math.max(0, Math.min(1, node.opacity)) : 1;
    if (opacity <= 0) return '';

    const x = Number(node.position?.x ?? 0);
    const y = Number(node.position?.y ?? 0);
    const w = Math.max(0, Number(node.size?.width ?? 0));
    const h = Math.max(0, Number(node.size?.height ?? 0));
    const rot = Number(node.rotation ?? 0);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const transformAttr = rot !== 0 && Number.isFinite(rot)
      ? ` transform="rotate(${fmtNum(rot)} ${fmtNum(cx)} ${fmtNum(cy)})"`
      : '';
    const opacityAttr = opacity < 1 ? ` opacity="${fmtNum(opacity)}"` : '';

    const shapeMarkup = renderSvgNodeShape(node, defs, nextDefId);
    const children = Array.isArray(branch.children) ? branch.children : [];
    let childrenMarkup = children.length > 0 ? renderSiblings(children) : '';

    if (
      childrenMarkup
      && (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE')
      && Boolean(node.metadata?.clipContent)
    ) {
      const clipId = nextDefId('clip');
      const cr = Math.max(0, Math.min(Number(node.metadata?.cornerRadius ?? 0), Math.min(w, h) / 2));
      defs.push(`<clipPath id="${clipId}"><rect x="${fmtNum(x)}" y="${fmtNum(y)}" width="${fmtNum(w)}" height="${fmtNum(h)}"${cr > 0 ? ` rx="${fmtNum(cr)}" ry="${fmtNum(cr)}"` : ''} /></clipPath>`);
      childrenMarkup = `<g clip-path="url(#${clipId})">${childrenMarkup}</g>`;
    }

    return `<g data-node-id="${escapeXml(node.id)}"${opacityAttr}>${transformAttr ? `<g${transformAttr}>${shapeMarkup}</g>` : shapeMarkup}${childrenMarkup}</g>`;
  }

  const body = target.branches.map((branch) => renderBranch(branch)).join('');
  const bgMarkup = !normalized.transparent
    ? `<rect x="${fmtNum(bounds.x)}" y="${fmtNum(bounds.y)}" width="${fmtNum(bounds.width)}" height="${fmtNum(bounds.height)}" fill="${escapeXml(normalized.backgroundColor)}" />`
    : '';
  const defsMarkup = defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="${fmtNum(bounds.x)} ${fmtNum(bounds.y)} ${fmtNum(bounds.width)} ${fmtNum(bounds.height)}" role="img" aria-label="${escapeXml(target.name || 'Export')}">`,
    defsMarkup,
    bgMarkup,
    body,
    '</svg>',
  ].join('');
}

/* =========================================================
   Minimal Valid PDF 1.4 Generator (Zero External Deps)
   Embeds a JPEG image stream (DCTDecode) sized to target pt.
   ========================================================= */

function stringToBytes(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function concatUint8Arrays(chunks) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Create a minimal, standards-compliant PDF 1.4 document embedding raw JPEG bytes.
 * @param {{ jpegBytes: Uint8Array, pixelWidth: number, pixelHeight: number, pageWidthPt: number, pageHeightPt: number }} params
 * @returns {Uint8Array}
 */
export function buildPdfFromJpegBytes({
  jpegBytes,
  pixelWidth,
  pixelHeight,
  pageWidthPt,
  pageHeightPt,
}) {
  if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    throw new Error('Valid JPEG bytes are required to assemble PDF output.');
  }

  const pw = Math.max(1, Math.round(pageWidthPt * 100) / 100);
  const ph = Math.max(1, Math.round(pageHeightPt * 100) / 100);
  const iw = Math.max(1, Math.round(pixelWidth));
  const ih = Math.max(1, Math.round(pixelHeight));

  const contentStream = `q\n${pw} 0 0 ${ph} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = stringToBytes(contentStream);

  const chunks = [];
  const offsets = [0];
  let cursor = 0;

  const pushBytes = (arr) => {
    chunks.push(arr);
    cursor += arr.length;
  };
  const pushStr = (s) => pushBytes(stringToBytes(s));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Obj 1: Catalog
  offsets.push(cursor);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets.push(cursor);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // Obj 3: Page
  offsets.push(cursor);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] `
      + '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
  );

  // Obj 4: JPEG Image XObject
  offsets.push(cursor);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} `
      + `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // Obj 5: Content stream
  offsets.push(cursor);
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('endstream\nendobj\n');

  const xrefOffset = cursor;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatUint8Arrays(chunks);
}
