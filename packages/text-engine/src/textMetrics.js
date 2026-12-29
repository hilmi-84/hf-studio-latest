import { FONT_FAMILY_CHAR_FACTORS } from './constants.js';
import { buildCssFontString } from './textFormatting.js';
import { normalizeFontFamily } from './validation.js';

function getCharWidthFactor(ch, baseFactor) {
  if (ch === ' ') return baseFactor * 0.56;
  if ('iIl|!.,:;\'"`'.includes(ch)) return baseFactor * 0.45;
  if ('mwMW@'.includes(ch)) return baseFactor * 1.38;
  if (ch >= 'A' && ch <= 'Z') return baseFactor * 1.14;
  return baseFactor;
}

const canvasMeasurerCache = new WeakMap();
const observedFontSets = new WeakSet();
let fontLoadGeneration = 0;

export function getFontLoadRevision() {
  const fonts = typeof globalThis.document !== 'undefined' ? globalThis.document?.fonts : null;
  if (!fonts) return 'static';
  if (typeof fonts.addEventListener === 'function' && !observedFontSets.has(fonts)) {
    observedFontSets.add(fonts);
    try {
      fonts.addEventListener('loadingdone', () => {
        fontLoadGeneration += 1;
      });
    } catch {
      // ignore read-only / mock FontFaceSet
    }
  }
  const status = typeof fonts.status === 'string' ? fonts.status : 'unknown';
  const size = typeof fonts.size === 'number' ? fonts.size : 0;
  return `${fontLoadGeneration}:${status}:${size}`;
}

export function createFallbackTextMeasurer() {
  return {
    id: 'fallback-deterministic',
    getRevision() {
      return getFontLoadRevision();
    },
    measureTextWidth(text, textStyle = {}) {
      const str = String(text ?? '');
      if (!str.length) return 0;

      const fontFamily = normalizeFontFamily(textStyle.fontFamily);
      const baseFactor = FONT_FAMILY_CHAR_FACTORS[fontFamily] ?? 0.54;
      const fontSize = Number.isFinite(Number(textStyle.fontSize)) ? Number(textStyle.fontSize) : 16;
      const weight = Number.isFinite(Number(textStyle.fontWeight)) ? Number(textStyle.fontWeight) : 400;
      const weightScale = 1 + Math.max(-0.04, Math.min(0.1, ((weight - 400) / 500) * 0.08));
      const letterSpacing = Number.isFinite(Number(textStyle.letterSpacing))
        ? Number(textStyle.letterSpacing)
        : 0;

      let width = 0;
      const chars = Array.from(str);
      for (let i = 0; i < chars.length; i += 1) {
        const ch = chars[i];
        width += fontSize * getCharWidthFactor(ch, baseFactor) * weightScale;
        if (i < chars.length - 1) {
          width += letterSpacing;
        }
      }
      return Math.max(0, width);
    },
  };
}

export function createCanvasTextMeasurer(ctx, id = 'canvas-2d') {
  if (!ctx || typeof ctx.measureText !== 'function') {
    return createFallbackTextMeasurer();
  }

  let byId = canvasMeasurerCache.get(ctx);
  if (byId && byId.has(id)) {
    return byId.get(id);
  }

  const charWidthsByFont = new Map();

  function getCharBucket(fontString, fontRev) {
    const bucketKey = `${fontString}\u0001${fontRev}`;
    let bucket = charWidthsByFont.get(bucketKey);
    if (!bucket) {
      if (charWidthsByFont.size >= 160) {
        const oldest = charWidthsByFont.keys().next().value;
        if (oldest !== undefined) charWidthsByFont.delete(oldest);
      }
      bucket = new Map();
      charWidthsByFont.set(bucketKey, bucket);
    }
    return bucket;
  }

  function measureSingleChar(ch, fontString, fontRev) {
    const bucket = getCharBucket(fontString, fontRev);
    const cached = bucket.get(ch);
    if (cached !== undefined) return cached;
    if (ctx.font !== fontString) {
      ctx.font = fontString;
    }
    const w = Math.max(0, Number(ctx.measureText(ch)?.width) || 0);
    if (bucket.size >= 512) {
      bucket.clear();
    }
    bucket.set(ch, w);
    return w;
  }

  function measureTextWidth(text, textStyle = {}) {
    const str = String(text ?? '');
    if (!str.length) return 0;

    const fontString = typeof textStyle.fontString === 'string' && textStyle.fontString
      ? textStyle.fontString
      : buildCssFontString(textStyle);
    const prevFont = ctx.font;
    const fontRev = getFontLoadRevision();
    const letterSpacing = Number.isFinite(Number(textStyle.letterSpacing))
      ? Number(textStyle.letterSpacing)
      : 0;

    let width = 0;
    if (letterSpacing === 0) {
      if (ctx.font !== fontString) {
        ctx.font = fontString;
      }
      width = Number(ctx.measureText(str)?.width) || 0;
    } else {
      const chars = Array.from(str);
      for (let i = 0; i < chars.length; i += 1) {
        width += measureSingleChar(chars[i], fontString, fontRev);
        if (i < chars.length - 1) {
          width += letterSpacing;
        }
      }
    }

    if (prevFont !== undefined && ctx.font !== prevFont) {
      ctx.font = prevFont;
    }
    return Math.max(0, width);
  }

  const measurer = {
    id,
    getRevision() {
      return getFontLoadRevision();
    },
    measureCharWidth(ch, fontString) {
      const prevFont = ctx.font;
      const w = measureSingleChar(ch, fontString, getFontLoadRevision());
      if (prevFont !== undefined && ctx.font !== prevFont) {
        ctx.font = prevFont;
      }
      return w;
    },
    measureTextWidth,
  };

  if (!byId) {
    byId = new Map();
    canvasMeasurerCache.set(ctx, byId);
  }
  byId.set(id, measurer);
  return measurer;
}

export function createTextMeasurementCache(maxEntries = 500) {
  const store = new Map();

  return {
    get(key) {
      if (!store.has(key)) return undefined;
      const value = store.get(key);
      store.delete(key);
      store.set(key, value);
      return value;
    },
    set(key, value) {
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const firstKey = store.keys().next().value;
        if (firstKey !== undefined) store.delete(firstKey);
      }
      store.set(key, value);
      return value;
    },
    clear() {
      store.clear();
    },
    get size() {
      return store.size;
    },
  };
}
