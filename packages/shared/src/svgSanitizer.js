const MAX_SVG_BYTES = 2 * 1024 * 1024;
const DEFAULT_SVG_DIMENSION = 256;
const MIN_SVG_DIMENSION = 1;
const MAX_SVG_DIMENSION = 8192;

const BLOCKED_CONTENT_TAGS = [
  'script',
  'foreignobject',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'audio',
  'video',
  'canvas',
  'form',
  'input',
  'textarea',
  'button',
  'select',
  'option',
  'handler',
  'listener',
  'noscript',
  'html',
  'body',
  'head',
];

const BLOCKED_EMPTY_OR_VOID_TAGS = [
  'meta',
  'link',
  'base',
];

const URI_ATTR_NAMES = new Set([
  'href',
  'xlink:href',
  'src',
  'data',
  'action',
  'formaction',
  'poster',
  'ping',
]);

function decodeNumericEntities(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&#x([0-9a-fA-F]+);?/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);?/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function isSafeSvgUri(rawValue) {
  if (typeof rawValue !== 'string') return false;
  const decoded = decodeNumericEntities(rawValue).replace(/[\u0000-\u0020\u007f]+/g, '');
  if (!decoded) return false;
  if (decoded.startsWith('#')) {
    return /^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(decoded);
  }
  return /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(decoded);
}

function scrubCssText(cssText) {
  if (typeof cssText !== 'string' || !cssText.trim()) return '';
  const decoded = decodeNumericEntities(cssText);
  let cleaned = decoded
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import\b[^;]*(;|$)/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/(?:-moz-binding|behavior)\s*:[^;]*(;|$)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, 'invalid:');

  cleaned = cleaned.replace(/url\s*\(\s*(['"]?)([\s\S]*?)\1\s*\)/gi, (_m, _q, inner) => {
    const trimmed = String(inner || '').trim();
    if (/^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(trimmed)) {
      return `url(${trimmed})`;
    }
    return 'none';
  });

  return cleaned.trim();
}

function stripBlockedTags(xml) {
  let current = xml;
  for (let pass = 0; pass < 6; pass += 1) {
    const prev = current;
    for (const tag of BLOCKED_CONTENT_TAGS) {
      const pairedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      const unclosedRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
      current = current.replace(pairedRe, '').replace(unclosedRe, '');
    }
    for (const tag of BLOCKED_EMPTY_OR_VOID_TAGS) {
      const voidRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
      const pairedVoidRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      current = current.replace(pairedVoidRe, '').replace(voidRe, '');
    }
    // Strip animation elements that mutate href, src, style, or event attributes
    current = current.replace(
      /<(?:set|animate|animateTransform|animateMotion|animateColor)\b[^>]*\battributeName\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*\/?>/gi,
      (full, d1, d2, d3) => {
        const attrName = decodeNumericEntities(d1 || d2 || d3 || '').trim().toLowerCase();
        if (!attrName || attrName.startsWith('on') || URI_ATTR_NAMES.has(attrName) || attrName === 'style') {
          return '';
        }
        return full;
      },
    );
    if (current === prev) break;
  }
  return current;
}

function sanitizeAttributeList(attrString, tagName) {
  if (!attrString || !attrString.trim()) return '';
  const attrs = [];
  const attrRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  let hasXmlns = false;

  while ((match = attrRe.exec(attrString)) !== null) {
    const rawName = match[1];
    const lowerName = rawName.toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';

    if (lowerName.startsWith('on') || lowerName === 'srcdoc' || lowerName === 'autofocus') {
      continue;
    }

    if (URI_ATTR_NAMES.has(lowerName)) {
      if (!isSafeSvgUri(rawVal)) {
        continue;
      }
      attrs.push(`${rawName}="${decodeNumericEntities(rawVal).replace(/"/g, '&quot;')}"`);
      continue;
    }

    if (lowerName === 'style') {
      const scrubbed = scrubCssText(rawVal);
      if (scrubbed) {
        attrs.push(`style="${scrubbed.replace(/"/g, '&quot;')}"`);
      }
      continue;
    }

    const decodedVal = decodeNumericEntities(rawVal);
    if (/(?:javascript|vbscript)\s*:/i.test(decodedVal)) {
      continue;
    }

    if (lowerName === 'xmlns') {
      hasXmlns = true;
      attrs.push('xmlns="http://www.w3.org/2000/svg"');
      continue;
    }

    if (match[2] === undefined && match[3] === undefined && match[4] === undefined) {
      attrs.push(rawName);
    } else {
      const escapedVal = rawVal.replace(/"/g, '&quot;');
      attrs.push(`${rawName}="${escapedVal}"`);
    }
  }

  if (tagName.toLowerCase() === 'svg' && !hasXmlns) {
    attrs.unshift('xmlns="http://www.w3.org/2000/svg"');
  }

  return attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
}

function sanitizeSvgTagsAndStyles(svgMarkup) {
  // First scrub inline <style> blocks
  let output = svgMarkup.replace(
    /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi,
    (_full, attrs, cssBody) => {
      const safeCss = scrubCssText(cssBody);
      if (!safeCss) return '';
      const cleanAttrs = sanitizeAttributeList(attrs, 'style');
      return `<style${cleanAttrs}>${safeCss}</style>`;
    },
  );

  // Sanitize attributes on all remaining opening/self-closing tags
  output = output.replace(
    /<([A-Za-z][A-Za-z0-9:_-]*)(\s+[^>]*?)?(\s*\/?)>/g,
    (full, tagName, rawAttrs = '', selfClose = '') => {
      const lowerTag = tagName.toLowerCase();
      if (BLOCKED_CONTENT_TAGS.includes(lowerTag) || BLOCKED_EMPTY_OR_VOID_TAGS.includes(lowerTag)) {
        return '';
      }
      const cleanAttrs = sanitizeAttributeList(rawAttrs, tagName);
      const ending = selfClose.includes('/') ? ' />' : '>';
      return `<${tagName}${cleanAttrs}${ending}`;
    },
  );

  return output;
}

function parseSvgNumericAttr(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith('%')) return null;
  const match = /^([0-9]+(?:\.[0-9]+)?)\s*(?:px|pt|pc|cm|mm|in)?$/i.exec(trimmed);
  if (!match) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function extractSvgDimensions(svgText) {
  if (typeof svgText !== 'string' || !svgText.trim()) {
    return { width: DEFAULT_SVG_DIMENSION, height: DEFAULT_SVG_DIMENSION };
  }
  const openTagMatch = /<svg\b([^>]*)>/i.exec(svgText);
  if (!openTagMatch) {
    return { width: DEFAULT_SVG_DIMENSION, height: DEFAULT_SVG_DIMENSION };
  }
  const attrs = openTagMatch[1] || '';
  const widthMatch = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  const heightMatch = /\bheight\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  const viewBoxMatch = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);

  let width = parseSvgNumericAttr(widthMatch?.[1] || widthMatch?.[2] || '');
  let height = parseSvgNumericAttr(heightMatch?.[1] || heightMatch?.[2] || '');

  let vbWidth = null;
  let vbHeight = null;
  if (viewBoxMatch) {
    const parts = String(viewBoxMatch[1] || viewBoxMatch[2] || '')
      .trim()
      .split(/[\s,]+/)
      .map((v) => Number.parseFloat(v));
    if (parts.length === 4 && Number.isFinite(parts[2]) && parts[2] > 0 && Number.isFinite(parts[3]) && parts[3] > 0) {
      vbWidth = parts[2];
      vbHeight = parts[3];
    }
  }

  if (!width && !height) {
    width = vbWidth || DEFAULT_SVG_DIMENSION;
    height = vbHeight || DEFAULT_SVG_DIMENSION;
  } else if (width && !height) {
    height = vbWidth && vbHeight ? (width * vbHeight) / vbWidth : width;
  } else if (!width && height) {
    width = vbWidth && vbHeight ? (height * vbWidth) / vbHeight : height;
  }

  return {
    width: Math.max(MIN_SVG_DIMENSION, Math.min(MAX_SVG_DIMENSION, Math.round(width))),
    height: Math.max(MIN_SVG_DIMENSION, Math.min(MAX_SVG_DIMENSION, Math.round(height))),
  };
}

export function isLikelySvgText(input) {
  if (typeof input !== 'string') return false;
  if (input.includes('\u0000')) return false;
  const trimmed = input.replace(/^\uFEFF/, '').trim();
  if (!trimmed || trimmed.length > MAX_SVG_BYTES) return false;
  if (/<!doctype\s+html\b|<html\b|<body\b|<head\b|<\?php|<%=/i.test(trimmed)) {
    return false;
  }
  // Must start with XML prolog, comment, doctype svg (with optional internal DTD subset), or <svg element
  return /^(?:<\?xml\b[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!doctype\s+svg\b(?:\s+[^\s[>]+)*(?:\s*\[[\s\S]*?\])?\s*>\s*)*<svg\b/i.test(trimmed);
}

export function sanitizeSvgContent(rawInput) {
  if (typeof rawInput !== 'string') {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'SVG content must be UTF-8 text.' };
  }
  if (rawInput.includes('\u0000')) {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'Invalid binary bytes inside SVG payload.' };
  }

  const strippedBom = rawInput.replace(/^\uFEFF/, '').trim();
  if (!strippedBom) {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'SVG payload is empty.' };
  }
  if (!isLikelySvgText(strippedBom)) {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'Payload is not a valid SVG document.' };
  }

  // Strip comments, XML declarations, DOCTYPE (including internal DTD subsets) / ENTITY definitions before extracting <svg>...</svg>
  let cleaned = strippedBom
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE\b(?:\s+[^\s[>]+)*(?:\s*\[[\s\S]*?\])?\s*>/gi, '')
    .replace(/<!(?:ENTITY|ELEMENT|ATTLIST|NOTATION)\b[^>]*>/gi, '')
    .trim();

  const startIdx = cleaned.search(/<svg\b/i);
  if (startIdx < 0) {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'Missing root <svg> element.' };
  }
  cleaned = cleaned.slice(startIdx);

  const closeMatches = [...cleaned.matchAll(/<\/svg\s*>/gi)];
  if (closeMatches.length > 0) {
    const lastClose = closeMatches[closeMatches.length - 1];
    cleaned = cleaned.slice(0, lastClose.index + lastClose[0].length);
  } else {
    const selfClose = /^<svg\b[^>]*\/>/i.exec(cleaned);
    if (!selfClose) {
      return { valid: false, svgText: '', width: 0, height: 0, reason: 'Malformed <svg> root element.' };
    }
    cleaned = selfClose[0];
  }

  cleaned = stripBlockedTags(cleaned);
  cleaned = sanitizeSvgTagsAndStyles(cleaned).trim();

  if (!/^<svg\b/i.test(cleaned)) {
    return { valid: false, svgText: '', width: 0, height: 0, reason: 'Sanitized SVG lacks a valid <svg> root.' };
  }

  const dims = extractSvgDimensions(cleaned);
  return {
    valid: true,
    svgText: cleaned,
    width: dims.width,
    height: dims.height,
  };
}
