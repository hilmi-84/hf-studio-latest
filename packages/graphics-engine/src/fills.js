import {
  DEFAULT_GRADIENT_STOPS,
  DEFAULT_LINEAR_END,
  DEFAULT_LINEAR_START,
  DEFAULT_RADIAL_CENTER,
  DEFAULT_RADIAL_RADIUS,
  FILL_TYPES,
  IMAGE_SCALE_MODES,
} from './constants.js';

const FILL_TYPE_SET = new Set(Object.values(FILL_TYPES));
const IMAGE_MODE_SET = new Set(Object.values(IMAGE_SCALE_MODES));
const SAFE_ASSET_ID_RE = /^[a-zA-Z0-9_-]{3,100}$/;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundNum(value, precision = 4) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** precision;
  const r = Math.round(value * factor) / factor;
  return Object.is(r, -0) ? 0 : r;
}

export function normalizeHex(raw, fallback = '#0D99FF') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned.split('').map((c) => c + c).join('').toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return fallback;
}

export function isValidAssetId(assetId) {
  if (typeof assetId !== 'string') return false;
  const trimmed = assetId.trim();
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
    return false;
  }
  return SAFE_ASSET_ID_RE.test(trimmed);
}

/**
 * Normalize and sort gradient color stops ascending by `position` in [0, 1].
 */
export function normalizeGradientStops(stops) {
  if (!Array.isArray(stops) || stops.length < 2) {
    return DEFAULT_GRADIENT_STOPS.map((s) => ({ ...s }));
  }
  const normalized = stops
    .filter((s) => s && typeof s === 'object')
    .map((s, idx) => ({
      position: roundNum(
        clamp(Number.isFinite(Number(s.position)) ? Number(s.position) : idx / Math.max(1, stops.length - 1), 0, 1),
      ),
      color: normalizeHex(s.color, '#0D99FF'),
      opacity: roundNum(clamp(Number.isFinite(Number(s.opacity)) ? Number(s.opacity) : 1, 0, 1)),
    }))
    .sort((a, b) => a.position - b.position);

  return normalized.length >= 2 ? normalized : DEFAULT_GRADIENT_STOPS.map((s) => ({ ...s }));
}

export function createLinearGradientFill({
  start = DEFAULT_LINEAR_START,
  end = DEFAULT_LINEAR_END,
  stops = DEFAULT_GRADIENT_STOPS,
  opacity = 1,
  visible = true,
} = {}) {
  return {
    type: FILL_TYPES.GRADIENT_LINEAR,
    visible: visible !== false,
    opacity: roundNum(clamp(Number.isFinite(Number(opacity)) ? Number(opacity) : 1, 0, 1)),
    start: {
      x: roundNum(Number.isFinite(Number(start?.x)) ? Number(start.x) : DEFAULT_LINEAR_START.x),
      y: roundNum(Number.isFinite(Number(start?.y)) ? Number(start.y) : DEFAULT_LINEAR_START.y),
    },
    end: {
      x: roundNum(Number.isFinite(Number(end?.x)) ? Number(end.x) : DEFAULT_LINEAR_END.x),
      y: roundNum(Number.isFinite(Number(end?.y)) ? Number(end.y) : DEFAULT_LINEAR_END.y),
    },
    stops: normalizeGradientStops(stops),
  };
}

export function createRadialGradientFill({
  center = DEFAULT_RADIAL_CENTER,
  radius = DEFAULT_RADIAL_RADIUS,
  stops = DEFAULT_GRADIENT_STOPS,
  opacity = 1,
  visible = true,
} = {}) {
  return {
    type: FILL_TYPES.GRADIENT_RADIAL,
    visible: visible !== false,
    opacity: roundNum(clamp(Number.isFinite(Number(opacity)) ? Number(opacity) : 1, 0, 1)),
    center: {
      x: roundNum(Number.isFinite(Number(center?.x)) ? Number(center.x) : DEFAULT_RADIAL_CENTER.x),
      y: roundNum(Number.isFinite(Number(center?.y)) ? Number(center.y) : DEFAULT_RADIAL_CENTER.y),
    },
    radius: roundNum(Math.max(0.01, Number.isFinite(Number(radius)) ? Number(radius) : DEFAULT_RADIAL_RADIUS)),
    stops: normalizeGradientStops(stops),
  };
}

export const DEFAULT_IMAGE_CROP = Object.freeze({ x: 0, y: 0, width: 1, height: 1 });
export const MIN_IMAGE_CROP_SIZE = 0.01;
const CROP_SUM_EPSILON = 0.0002;

/**
 * Normalize a normalized image crop rectangle safely within [0, 1] with x+width <= 1 and y+height <= 1.
 */
export function normalizeImageCrop(crop) {
  if (!crop || typeof crop !== 'object' || Array.isArray(crop)) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  const rawX = Number(crop.x);
  const rawY = Number(crop.y);
  const rawW = Number(crop.width);
  const rawH = Number(crop.height);

  let w = roundNum(clamp(Number.isFinite(rawW) ? rawW : 1, MIN_IMAGE_CROP_SIZE, 1));
  let h = roundNum(clamp(Number.isFinite(rawH) ? rawH : 1, MIN_IMAGE_CROP_SIZE, 1));
  let x = roundNum(clamp(Number.isFinite(rawX) ? rawX : 0, 0, Math.max(0, 1 - w)));
  let y = roundNum(clamp(Number.isFinite(rawY) ? rawY : 0, 0, Math.max(0, 1 - h)));

  if (x + w > 1) {
    w = roundNum(Math.max(MIN_IMAGE_CROP_SIZE, 1 - x));
  }
  if (y + h > 1) {
    h = roundNum(Math.max(MIN_IMAGE_CROP_SIZE, 1 - y));
  }
  if (x + w > 1) {
    x = roundNum(Math.max(0, 1 - w));
  }
  if (y + h > 1) {
    y = roundNum(Math.max(0, 1 - h));
  }
  return { x, y, width: w, height: h };
}

/**
 * Strictly validate normalized image crop metadata for both client and server persistence.
 */
export function validateImageCrop(crop) {
  const errors = [];
  if (!crop || typeof crop !== 'object' || Array.isArray(crop)) {
    return { valid: false, errors: ['IMAGE fill crop must be a plain object.'] };
  }
  if ('storagePath' in crop || 'filePath' in crop || 'diskPath' in crop) {
    errors.push('IMAGE fill crop must not contain raw filesystem path fields.');
  }
  for (const key of ['x', 'y', 'width', 'height']) {
    const val = crop[key];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      errors.push(`IMAGE fill crop.${key} must be a finite number.`);
    }
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  if (crop.x < 0 || crop.x >= 1) {
    errors.push('IMAGE fill crop.x must be in [0, 1).');
  }
  if (crop.y < 0 || crop.y >= 1) {
    errors.push('IMAGE fill crop.y must be in [0, 1).');
  }
  if (crop.width < MIN_IMAGE_CROP_SIZE || crop.width > 1) {
    errors.push(`IMAGE fill crop.width must be between ${MIN_IMAGE_CROP_SIZE} and 1.`);
  }
  if (crop.height < MIN_IMAGE_CROP_SIZE || crop.height > 1) {
    errors.push(`IMAGE fill crop.height must be between ${MIN_IMAGE_CROP_SIZE} and 1.`);
  }
  if (crop.x + crop.width > 1 + CROP_SUM_EPSILON) {
    errors.push('IMAGE fill crop.x + crop.width must not exceed 1.');
  }
  if (crop.y + crop.height > 1 + CROP_SUM_EPSILON) {
    errors.push('IMAGE fill crop.y + crop.height must not exceed 1.');
  }
  return { valid: errors.length === 0, errors };
}

export function createImageFill({
  assetId = null,
  scaleMode = IMAGE_SCALE_MODES.FILL,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
  crop = null,
  opacity = 1,
  visible = true,
} = {}) {
  const safeMode = IMAGE_MODE_SET.has(String(scaleMode || '').toUpperCase())
    ? String(scaleMode).toUpperCase()
    : IMAGE_SCALE_MODES.FILL;
  const safeAssetId = assetId && isValidAssetId(assetId) ? assetId.trim() : null;
  return {
    type: FILL_TYPES.IMAGE,
    visible: visible !== false,
    opacity: roundNum(clamp(Number.isFinite(Number(opacity)) ? Number(opacity) : 1, 0, 1)),
    assetId: safeAssetId,
    scaleMode: safeMode,
    scale: roundNum(clamp(Number.isFinite(Number(scale)) ? Number(scale) : 1, 0.1, 10)),
    offsetX: roundNum(clamp(Number.isFinite(Number(offsetX)) ? Number(offsetX) : 0, -5, 5)),
    offsetY: roundNum(clamp(Number.isFinite(Number(offsetY)) ? Number(offsetY) : 0, -5, 5)),
    crop: normalizeImageCrop(crop),
  };
}

/**
 * Validate a fill entry safely. Rejects raw filesystem paths (`storagePath`, `filePath`).
 */
export function validateFill(fill) {
  const errors = [];
  if (!fill || typeof fill !== 'object' || Array.isArray(fill)) {
    return { valid: false, errors: ['Fill entry must be a plain object.'] };
  }
  if ('storagePath' in fill || 'filePath' in fill || 'diskPath' in fill) {
    errors.push('Fill must not contain raw filesystem path fields.');
  }
  const type = typeof fill.type === 'string' ? fill.type.toUpperCase() : 'SOLID';
  if (!FILL_TYPE_SET.has(type)) {
    return { valid: true, errors }; // Allow unknown future fill types to stay non-destructive
  }
  if (fill.opacity !== undefined && (typeof fill.opacity !== 'number' || !Number.isFinite(fill.opacity) || fill.opacity < 0 || fill.opacity > 1)) {
    errors.push('Fill opacity must be a finite number between 0 and 1.');
  }
  if (type === FILL_TYPES.GRADIENT_LINEAR || type === FILL_TYPES.GRADIENT_RADIAL) {
    if (!Array.isArray(fill.stops) || fill.stops.length < 2) {
      errors.push(`${type} fill must contain at least 2 color stops.`);
    } else {
      for (let i = 0; i < fill.stops.length; i += 1) {
        const stop = fill.stops[i];
        if (!stop || typeof stop !== 'object') {
          errors.push(`Gradient stop ${i} must be an object.`);
          continue;
        }
        if (typeof stop.position !== 'number' || !Number.isFinite(stop.position) || stop.position < 0 || stop.position > 1) {
          errors.push(`Gradient stop ${i} position must be between 0 and 1.`);
        }
        if (typeof stop.color !== 'string' || !stop.color.trim()) {
          errors.push(`Gradient stop ${i} color must be a non-empty string.`);
        }
      }
    }
  }
  if (type === FILL_TYPES.IMAGE) {
    if (fill.assetId !== null && fill.assetId !== undefined && !isValidAssetId(fill.assetId)) {
      errors.push('IMAGE fill assetId must be a valid safe identifier.');
    }
    if (fill.scaleMode !== undefined && !IMAGE_MODE_SET.has(String(fill.scaleMode).toUpperCase())) {
      errors.push(`Invalid IMAGE fill scaleMode "${String(fill.scaleMode)}".`);
    }
    if (fill.scale !== undefined && (typeof fill.scale !== 'number' || !Number.isFinite(fill.scale) || fill.scale < 0.1 || fill.scale > 10)) {
      errors.push('IMAGE fill scale must be a finite number between 0.1 and 10.');
    }
    if (fill.offsetX !== undefined && (typeof fill.offsetX !== 'number' || !Number.isFinite(fill.offsetX) || fill.offsetX < -5 || fill.offsetX > 5)) {
      errors.push('IMAGE fill offsetX must be a finite number between -5 and 5.');
    }
    if (fill.offsetY !== undefined && (typeof fill.offsetY !== 'number' || !Number.isFinite(fill.offsetY) || fill.offsetY < -5 || fill.offsetY > 5)) {
      errors.push('IMAGE fill offsetY must be a finite number between -5 and 5.');
    }
    if (fill.crop !== undefined && fill.crop !== null) {
      const cropCheck = validateImageCrop(fill.crop);
      if (!cropCheck.valid) {
        errors.push(...cropCheck.errors);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

export function getLinearGradientAngleDeg(fill) {
  const s = fill?.start || DEFAULT_LINEAR_START;
  const e = fill?.end || DEFAULT_LINEAR_END;
  const deg = (Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI;
  return roundNum(deg, 1);
}

export function getLinearGradientEndpointsForAngle(angleDeg) {
  const rad = (Number(angleDeg || 0) * Math.PI) / 180;
  const dx = Math.cos(rad) * 0.5;
  const dy = Math.sin(rad) * 0.5;
  return {
    start: { x: roundNum(0.5 - dx), y: roundNum(0.5 - dy) },
    end: { x: roundNum(0.5 + dx), y: roundNum(0.5 + dy) },
  };
}

/**
 * Add a color stop to a gradient fill and return the normalized stop list.
 */
export function addGradientStop(stops, { position = 0.5, color = '#FFFFFF', opacity = 1 } = {}) {
  const next = [...normalizeGradientStops(stops), { position, color, opacity }];
  return normalizeGradientStops(next);
}

export function updateGradientStop(stops, index, patch = {}) {
  const base = normalizeGradientStops(stops);
  if (index < 0 || index >= base.length) return base;
  base[index] = {
    position: patch.position !== undefined ? patch.position : base[index].position,
    color: patch.color !== undefined ? patch.color : base[index].color,
    opacity: patch.opacity !== undefined ? patch.opacity : base[index].opacity,
  };
  return normalizeGradientStops(base);
}

export function removeGradientStop(stops, index) {
  const base = normalizeGradientStops(stops);
  if (base.length <= 2 || index < 0 || index >= base.length) return base;
  base.splice(index, 1);
  return normalizeGradientStops(base);
}

/**
 * Compute Canvas `drawImage` source & destination rectangles for an IMAGE fill mode.
 */
export function computeImageDrawRects(fill, nodeBounds, imageWidth, imageHeight) {
  const x = Number(nodeBounds?.x ?? 0);
  const y = Number(nodeBounds?.y ?? 0);
  const w = Math.max(0, Number(nodeBounds?.width ?? 0));
  const h = Math.max(0, Number(nodeBounds?.height ?? 0));
  const iw = Math.max(1, Number(imageWidth || 1));
  const ih = Math.max(1, Number(imageHeight || 1));
  const mode = IMAGE_MODE_SET.has(String(fill?.scaleMode || '').toUpperCase())
    ? String(fill.scaleMode).toUpperCase()
    : IMAGE_SCALE_MODES.FILL;
  const scale = clamp(Number.isFinite(Number(fill?.scale)) ? Number(fill.scale) : 1, 0.1, 10);
  const offsetX = clamp(Number.isFinite(Number(fill?.offsetX)) ? Number(fill.offsetX) : 0, -5, 5);
  const offsetY = clamp(Number.isFinite(Number(fill?.offsetY)) ? Number(fill.offsetY) : 0, -5, 5);

  if (w <= 0 || h <= 0) {
    return { mode, drawX: x, drawY: y, drawW: 0, drawH: 0, sx: 0, sy: 0, sw: iw, sh: ih };
  }

  if (mode === IMAGE_SCALE_MODES.FIT) {
    const ratio = Math.min(w / iw, h / ih) * scale;
    const drawW = iw * ratio;
    const drawH = ih * ratio;
    return {
      mode,
      sx: 0,
      sy: 0,
      sw: iw,
      sh: ih,
      drawX: x + (w - drawW) / 2 + offsetX * w,
      drawY: y + (h - drawH) / 2 + offsetY * h,
      drawW,
      drawH,
    };
  }

  if (mode === IMAGE_SCALE_MODES.CROP) {
    const crop = normalizeImageCrop(fill?.crop);
    const drawW = w * scale;
    const drawH = h * scale;
    return {
      mode,
      sx: crop.x * iw,
      sy: crop.y * ih,
      sw: crop.width * iw,
      sh: crop.height * ih,
      drawX: x + (w - drawW) / 2 + offsetX * w,
      drawY: y + (h - drawH) / 2 + offsetY * h,
      drawW,
      drawH,
    };
  }

  if (mode === IMAGE_SCALE_MODES.TILE) {
    const tileW = Math.max(8, iw * scale * 0.5);
    const tileH = Math.max(8, ih * scale * 0.5);
    return {
      mode,
      sx: 0,
      sy: 0,
      sw: iw,
      sh: ih,
      tileW,
      tileH,
      originX: x + offsetX * tileW,
      originY: y + offsetY * tileH,
      drawX: x,
      drawY: y,
      drawW: w,
      drawH: h,
    };
  }

  // Default: FILL (cover)
  const ratio = Math.max(w / iw, h / ih) * scale;
  const drawW = iw * ratio;
  const drawH = ih * ratio;
  return {
    mode: IMAGE_SCALE_MODES.FILL,
    sx: 0,
    sy: 0,
    sw: iw,
    sh: ih,
    drawX: x + (w - drawW) / 2 + offsetX * w,
    drawY: y + (h - drawH) / 2 + offsetY * h,
    drawW,
    drawH,
  };
}

/**
 * Extract all unique IMAGE asset IDs referenced across an array of node objects.
 */
export function collectReferencedAssetIds(nodes) {
  const ids = new Set();
  if (!Array.isArray(nodes)) return ids;
  for (const node of nodes) {
    if (!node || !Array.isArray(node.fills)) continue;
    for (const fill of node.fills) {
      if (
        fill
        && typeof fill === 'object'
        && String(fill.type || '').toUpperCase() === FILL_TYPES.IMAGE
        && isValidAssetId(fill.assetId)
      ) {
        ids.add(fill.assetId.trim());
      }
    }
  }
  return ids;
}
