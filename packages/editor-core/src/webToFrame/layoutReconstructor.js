import {
  NODE_TYPES,
  createDocumentEngine,
  generateId,
} from '../../../document-engine/src/index.js';
import {
  collectDocumentMissingFonts,
  normalizeTextData,
  normalizeTextRuns,
  registerCustomFontFamilies,
} from '../../../text-engine/src/index.js';
import {
  HISTORY_COMMAND_TYPES,
  captureSubtreeSnapshot,
  createInsertSubtreeCommand,
} from '../history/index.js';
import {
  DIAGNOSTIC_CATEGORIES,
  UNSUPPORTED_INTERACTIVE_TAGS,
  WEB_TO_FRAME_LIMITS,
} from './constants.js';
import {
  extractCssBackgroundUrls,
  extractPrimaryBorder,
  mapCssFontFamily,
  normalizeCssFontWeight,
  parseCssBoxShadows,
  parseCssColor,
  parseCssGridTracks,
  parseCssLinearGradients,
  parseCssUniformBorderRadius,
  parsePx,
} from './colorAndStyle.js';

function roundCoord(v) {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function inferDiagnosticGroup(code, extra = {}) {
  if (extra?.group) return extra.group;
  const c = String(code || '').toUpperCase();
  if (extra?.fontFamily || c.includes('FONT')) return 'Fonts';
  if (c.includes('TRANSITION') || c.includes('ANIMATION')) return 'Motion';
  if (c.includes('IFRAME') || c.startsWith('TAG_')) return 'Embedded Content';
  if (c.includes('GRADIENT') || c.includes('FILTER') || c.includes('BLUR') || c.includes('RADIUS')) return 'Effects';
  if (c.includes('IMAGE') || c.includes('SVG') || c.includes('ASSET')) return 'Assets';
  if (c.includes('GRID') || c.includes('STICKY') || c.includes('FIXED') || c.includes('HEIGHT') || c.includes('DOM_') || c.includes('DEPTH') || c.includes('VIEWPORT')) return 'Layout';
  return 'Layout';
}

function buildDiagnosticEntry(category, code, message, extra = {}) {
  return {
    category,
    group: inferDiagnosticGroup(code, extra),
    code,
    message,
    ...extra,
  };
}

function buildElementLabel(el) {
  const tag = String(el?.tag || 'div').toLowerCase();
  if (el?.idAttr) return `${tag}#${String(el.idAttr).slice(0, 28)}`;
  if (typeof el?.className === 'string' && el.className.trim()) {
    const firstClass = el.className.trim().split(/\s+/)[0];
    if (firstClass) return `${tag}.${firstClass.slice(0, 28)}`;
  }
  if (tag === 'img' && el?.alt) return `img (${String(el.alt).slice(0, 24)})`;
  return tag;
}

function resolveLineHeightInfo(style) {
  const fontSize = Math.max(8, Math.min(240, parsePx(style?.fontSize, 16)));
  const rawLh = String(style?.lineHeight || '').trim().toLowerCase();
  if (!rawLh || rawLh === 'normal') {
    return {
      ratio: 1.25,
      lineHeightPx: Math.round(fontSize * 1.25 * 100) / 100,
      raw: rawLh || 'normal',
    };
  }
  if (rawLh.endsWith('px')) {
    const px = parsePx(rawLh, fontSize * 1.25);
    return {
      ratio: Math.max(0.5, Math.min(10, Math.round((px / fontSize) * 100) / 100)),
      lineHeightPx: Math.round(px * 100) / 100,
      raw: rawLh,
    };
  }
  const num = parseFloat(rawLh);
  if (Number.isFinite(num) && num > 0) {
    const ratio = Math.max(0.5, Math.min(10, Math.round(num * 100) / 100));
    return {
      ratio,
      lineHeightPx: Math.round(fontSize * ratio * 100) / 100,
      raw: rawLh,
    };
  }
  return {
    ratio: 1.25,
    lineHeightPx: Math.round(fontSize * 1.25 * 100) / 100,
    raw: 'normal',
  };
}

function resolveLineHeightRatio(style) {
  return resolveLineHeightInfo(style).ratio;
}

function buildFontInfoMetadata(style, mappedFont, fontWeight, fontStyle) {
  const lh = resolveLineHeightInfo(style);
  return {
    declaredFontFamily: mappedFont?.declaredFontFamily || String(style?.fontFamily || '').slice(0, 240),
    resolvedFontFamily: mappedFont?.resolvedFontFamily || String(style?.resolvedFontFamily || mappedFont?.fontFamily || 'Inter').slice(0, 120),
    appliedFontFamily: mappedFont?.fontFamily || 'Inter',
    fontWeight,
    fontStyle,
    lineHeightPx: lh.lineHeightPx,
    lineHeightRatio: lh.ratio,
    ...(style?.fontVariationSettings && style.fontVariationSettings !== 'normal'
      ? { fontVariationSettings: String(style.fontVariationSettings).slice(0, 120) }
      : {}),
    ...(mappedFont?.fallbackFontFamily ? { fallbackFontFamily: mappedFont.fallbackFontFamily } : {}),
    missing: Boolean(mappedFont?.missing),
  };
}

function resolveTextTransform(rawTransform) {
  const v = String(rawTransform || 'none').toLowerCase();
  if (v === 'uppercase' || v === 'lowercase' || v === 'capitalize') return v;
  return 'none';
}

function resolveTextDecoration(rawDecoration) {
  const v = String(rawDecoration || 'none').toLowerCase();
  if (v.includes('underline')) return 'underline';
  if (v.includes('line-through')) return 'strikethrough';
  return 'none';
}

function resolveTextAlign(rawAlign) {
  const v = String(rawAlign || 'left').toLowerCase();
  if (v === 'center' || v === 'right' || v === 'justify') return v;
  if (v === 'end') return 'right';
  return 'left';
}

function buildFillsFromElement(el, assetIdByUrl, diagnostics, assetStats) {
  const fills = [];
  const style = el.styles || {};
  const bg = parseCssColor(style.backgroundColor);
  if (bg && !bg.isTransparent) {
    fills.push({
      type: 'SOLID',
      visible: true,
      color: bg.color,
      opacity: bg.opacity,
    });
  }

  const bgImage = String(style.backgroundImage || '');
  if (bgImage && bgImage !== 'none') {
    const lowerBg = bgImage.toLowerCase();
    if (lowerBg.includes('gradient(')) {
      const gradResult = parseCssLinearGradients(bgImage, el.rect || null);
      for (const fill of gradResult.fills) {
        fills.push(fill);
      }
      if (gradResult.repeatingApproximated) {
        diagnostics.push(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'REPEATING_GRADIENT_CAPPED',
          `repeating-linear-gradient on "${buildElementLabel(el)}" expanded with bounded stops (max 64).`,
          { selector: buildElementLabel(el), group: 'Effects' },
        ));
      }
      if (gradResult.hasUnsupportedGradient && gradResult.fills.length === 0) {
        diagnostics.push(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'RADIAL_OR_CONIC_GRADIENT',
          `CSS radial/conic or unsupported gradient on "${buildElementLabel(el)}" is not reconstructed directly.`,
          { selector: buildElementLabel(el), group: 'Effects' },
        ));
      } else if (gradResult.hasUnsupportedGradient) {
        diagnostics.push(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'GRADIENT_APPROXIMATED',
          `Additional radial/conic gradient layer on "${buildElementLabel(el)}" omitted while linear gradient layers were preserved.`,
          { selector: buildElementLabel(el), group: 'Effects' },
        ));
      }
    }

    const urls = extractCssBackgroundUrls(bgImage);
    for (const bgUrl of urls) {
      const mapped = assetIdByUrl.get(bgUrl);
      if (mapped?.assetId) {
        const bgSize = String(style.backgroundSize || '').toLowerCase();
        fills.push({
          type: 'IMAGE',
          visible: true,
          opacity: 1,
          assetId: mapped.assetId,
          scaleMode: bgSize.includes('contain') ? 'FIT' : 'FILL',
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        });
        assetStats.imageNodes += 1;
      }
    }
  }

  return fills;
}

function buildLayoutMetadata(style, rect) {
  const display = String(style?.display || 'block').toLowerCase();
  const position = String(style?.position || 'static').toLowerCase();
  const meta = {
    sourceDisplay: display,
    sourcePosition: position,
    padding: {
      top: roundCoord(parsePx(style?.paddingTop, 0)),
      right: roundCoord(parsePx(style?.paddingRight, 0)),
      bottom: roundCoord(parsePx(style?.paddingBottom, 0)),
      left: roundCoord(parsePx(style?.paddingLeft, 0)),
    },
    gap: roundCoord(parsePx(style?.gap || style?.rowGap || style?.columnGap, 0)),
    rowGap: roundCoord(parsePx(style?.rowGap, 0)),
    columnGap: roundCoord(parsePx(style?.columnGap, 0)),
  };

  if (display.includes('flex')) {
    meta.layoutMode = String(style?.flexDirection || 'row').startsWith('column') ? 'VERTICAL' : 'HORIZONTAL';
    meta.primaryAxisAlign = String(style?.justifyContent || 'flex-start');
    meta.counterAxisAlign = String(style?.alignItems || 'stretch');
  } else if (display.includes('grid')) {
    const colTracks = parseCssGridTracks(style?.gridTemplateColumns);
    const rowTracks = parseCssGridTracks(style?.gridTemplateRows);
    meta.layoutMode = 'GRID';
    meta.gridTemplateColumns = String(style?.gridTemplateColumns || '').slice(0, 160);
    meta.gridTemplateRows = String(style?.gridTemplateRows || '').slice(0, 160);
    meta.gridColumnCount = colTracks.count;
    meta.gridRowCount = rowTracks.count;
    meta.gridAutoFlow = String(style?.gridAutoFlow || 'row').slice(0, 32);
    meta.justifyItems = String(style?.justifyItems || 'normal').slice(0, 32);
    meta.alignContent = String(style?.alignContent || 'normal').slice(0, 32);
  }

  const hasGridItemPlacement = (
    (style?.gridColumnStart && style.gridColumnStart !== 'auto')
    || (style?.gridColumnEnd && style.gridColumnEnd !== 'auto')
    || (style?.gridRowStart && style.gridRowStart !== 'auto')
    || (style?.gridRowEnd && style.gridRowEnd !== 'auto')
    || (style?.justifySelf && style.justifySelf !== 'auto' && style.justifySelf !== 'normal')
    || (style?.alignSelf && style.alignSelf !== 'auto' && style.alignSelf !== 'normal')
  );
  if (hasGridItemPlacement) {
    meta.gridItem = {
      gridColumnStart: String(style?.gridColumnStart || 'auto').slice(0, 24),
      gridColumnEnd: String(style?.gridColumnEnd || 'auto').slice(0, 24),
      gridRowStart: String(style?.gridRowStart || 'auto').slice(0, 24),
      gridRowEnd: String(style?.gridRowEnd || 'auto').slice(0, 24),
      justifySelf: String(style?.justifySelf || 'auto').slice(0, 24),
      alignSelf: String(style?.alignSelf || 'auto').slice(0, 24),
    };
  }

  if (position === 'sticky' || position === 'fixed') {
    meta.pinning = {
      mode: position,
      top: String(style?.top || 'auto').slice(0, 24),
      right: String(style?.right || 'auto').slice(0, 24),
      bottom: String(style?.bottom || 'auto').slice(0, 24),
      left: String(style?.left || 'auto').slice(0, 24),
      zIndex: String(style?.zIndex || 'auto').slice(0, 16),
      scrollBehavior: 'viewport-pin-metadata',
    };
  }

  if (style?.filter && style.filter !== 'none') {
    meta.sourceFilter = String(style.filter).slice(0, 120);
  }
  if (style?.backdropFilter && style.backdropFilter !== 'none') {
    meta.sourceBackdropFilter = String(style.backdropFilter).slice(0, 120);
  }

  if (style?.hasTransition || (style?.transitionDuration && style.transitionDuration !== '0s')) {
    meta.sourceTransition = {
      property: String(style?.transitionProperty || 'all').slice(0, 80),
      duration: String(style?.transitionDuration || '0s').slice(0, 40),
      timingFunction: String(style?.transitionTimingFunction || 'ease').slice(0, 60),
      delay: String(style?.transitionDelay || '0s').slice(0, 40),
    };
  }

  if (rect) {
    meta.bounds = {
      x: roundCoord(rect.x),
      y: roundCoord(rect.y),
      width: roundCoord(rect.width),
      height: roundCoord(rect.height),
    };
  }
  return meta;
}

function buildRichTextNodeData(richText, baseStyle, importedFontFamilies, stagedFonts = []) {
  const fullText = String(richText?.text || '');
  const baseColor = parseCssColor(baseStyle?.color) || { color: '#0F172A', opacity: 1, isTransparent: false };
  const baseFontSize = Math.max(8, Math.min(240, roundCoord(parsePx(baseStyle?.fontSize, 16))));
  const baseFontWeight = normalizeCssFontWeight(baseStyle?.fontWeight);
  const baseFontStyle = baseStyle?.fontStyle === 'italic' ? 'italic' : 'normal';
  const baseMappedFont = mapCssFontFamily(baseStyle?.fontFamily, importedFontFamilies, {
    preserveMissingFamily: true,
    resolvedFontFamily: baseStyle?.resolvedFontFamily,
    weight: baseFontWeight,
    style: baseFontStyle,
    stagedFonts,
  });
  const baseLetterSpacing = Math.max(-20, Math.min(100, roundCoord(parsePx(baseStyle?.letterSpacing, 0))));
  const baseTextDecoration = resolveTextDecoration(baseStyle?.textDecorationLine || baseStyle?.textDecoration);
  const baseLineHeight = resolveLineHeightRatio(baseStyle);

  const fontFallbacks = [];
  const seenFallbacks = new Set();
  const trackFallback = (mapped, weight, style) => {
    if ((mapped?.approximated || mapped?.missing) && mapped.original) {
      const key = `${mapped.original.toLowerCase()}|${weight}|${style}`;
      if (!seenFallbacks.has(key)) {
        seenFallbacks.add(key);
        fontFallbacks.push({ ...mapped, weight, style });
      }
    }
  };
  trackFallback(baseMappedFont, baseFontWeight, baseFontStyle);

  const rawRuns = [];
  let anyRunMissing = Boolean(baseMappedFont.missing);
  for (const seg of richText?.segments || []) {
    const start = Math.max(0, Math.min(fullText.length, Math.floor(Number(seg?.start) || 0)));
    const end = Math.max(start, Math.min(fullText.length, Math.floor(Number(seg?.end) || 0)));
    if (end <= start) continue;
    const st = seg?.styles || {};
    const segFontSize = Math.max(8, Math.min(240, roundCoord(parsePx(st.fontSize, baseFontSize))));
    const segWeight = normalizeCssFontWeight(st.fontWeight ?? baseFontWeight);
    const segStyle = st.fontStyle === 'italic' ? 'italic' : 'normal';
    const mapped = mapCssFontFamily(st.fontFamily || baseStyle?.fontFamily, importedFontFamilies, {
      preserveMissingFamily: true,
      resolvedFontFamily: st.resolvedFontFamily || baseStyle?.resolvedFontFamily,
      weight: segWeight,
      style: segStyle,
      stagedFonts,
    });
    if (mapped.missing) anyRunMissing = true;
    trackFallback(mapped, segWeight, segStyle);
    const segColor = parseCssColor(st.color) || baseColor;
    const segLetterSpacing = Math.max(-20, Math.min(100, roundCoord(parsePx(st.letterSpacing, baseLetterSpacing))));
    const segDecoration = resolveTextDecoration(st.textDecorationLine || st.textDecoration);

    const runProps = {};
    if (segColor.color !== baseColor.color) runProps.color = segColor.color;
    if (Math.abs((segColor.opacity ?? 1) - (baseColor.opacity ?? 1)) > 0.005) runProps.opacity = segColor.opacity;
    if (mapped.fontFamily !== baseMappedFont.fontFamily) {
      runProps.fontFamily = mapped.fontFamily;
      if (mapped.isCustomFont) runProps.isCustomFont = true;
    }
    if (segFontSize !== baseFontSize) runProps.fontSize = segFontSize;
    if (segWeight !== baseFontWeight) runProps.fontWeight = segWeight;
    if (segStyle !== baseFontStyle) runProps.fontStyle = segStyle;
    if (segLetterSpacing !== baseLetterSpacing) runProps.letterSpacing = segLetterSpacing;
    if (segDecoration !== baseTextDecoration) runProps.textDecoration = segDecoration;
    const segLineHeight = resolveLineHeightRatio(st);
    if (Math.abs(segLineHeight - baseLineHeight) > 0.02) runProps.lineHeight = segLineHeight;

    if (Object.keys(runProps).length > 0) {
      rawRuns.push({ start, end, ...runProps });
    }
  }

  const runs = normalizeTextRuns(rawRuns, fullText.length, { allowCustomFont: true });
  const textFill = !baseColor.isTransparent
    ? { type: 'SOLID', visible: true, color: baseColor.color, opacity: baseColor.opacity }
    : { type: 'SOLID', visible: true, color: '#0F172A', opacity: 1 };

  const textData = normalizeTextData({
    characters: fullText,
    fontFamily: baseMappedFont.fontFamily,
    ...(baseMappedFont.isCustomFont ? { isCustomFont: true } : {}),
    fontSize: baseFontSize,
    fontWeight: baseFontWeight,
    fontStyle: baseFontStyle,
    textAlign: resolveTextAlign(baseStyle?.textAlign),
    verticalAlign: 'top',
    lineHeight: baseLineHeight,
    letterSpacing: baseLetterSpacing,
    textDecoration: baseTextDecoration,
    textTransform: resolveTextTransform(baseStyle?.textTransform),
    autoResize: 'none',
    runs,
  }, { isCustomFont: Boolean(baseMappedFont.isCustomFont) });

  const fontInfo = buildFontInfoMetadata(baseStyle, baseMappedFont, baseFontWeight, baseFontStyle);
  if (anyRunMissing) fontInfo.missing = true;

  return { textData, textFill, fontFallbacks, hasRuns: runs.length > 0, fontInfo };
}

function sortPaintOrderIndices(elements) {
  return elements
    .map((el, idx) => ({
      el,
      idx,
      z: Number.isFinite(Number(el.zIndexNumeric)) ? Number(el.zIndexNumeric) : 0,
    }))
    .sort((a, b) => (a.z !== b.z ? a.z - b.z : a.idx - b.idx))
    .map((entry) => entry.el);
}

/**
 * Reconstruct one captured viewport into a native Document Engine page + nodes.
 */
function reconstructViewportIntoPage({
  engine,
  pageId,
  capture,
  assetIdByUrl,
  importedFontFamilies = [],
  stagedFonts = [],
  failedAssetUrls = new Set(),
  viewportOriginX = 0,
  viewportOriginY = 0,
  rootFrameName = null,
}) {
  const diagnostics = [];
  const stats = {
    nodeCount: 0,
    frameCount: 0,
    textCount: 0,
    richTextCount: 0,
    imageCount: 0,
    svgCount: 0,
    shapeCount: 0,
  };
  const assetStats = { imageNodes: 0 };

  const vpWidth = Math.max(200, roundCoord(capture?.viewport?.width || 1440));
  const rootHeight = Math.max(
    capture?.viewport?.height || 900,
    Math.min(WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT, roundCoord(capture?.documentHeight || capture?.viewport?.height || 900)),
  );

  const pageBg = parseCssColor(capture?.pageBackgroundColor);
  const rootFills = [
    {
      type: 'SOLID',
      visible: true,
      color: pageBg && !pageBg.isTransparent ? pageBg.color : '#FFFFFF',
      opacity: pageBg && !pageBg.isTransparent ? pageBg.opacity : 1,
    },
  ];

  const rootFrame = engine.createNode(pageId, {
    type: NODE_TYPES.FRAME,
    name: rootFrameName || `${capture?.viewport?.label || 'Web Capture'} — ${capture?.pageTitle || 'Page'}`,
    position: { x: roundCoord(viewportOriginX), y: roundCoord(viewportOriginY) },
    size: { width: vpWidth, height: roundCoord(rootHeight) },
    fills: rootFills,
    strokes: [],
    effects: [],
    metadata: {
      clipContent: true,
      webToFrame: {
        sourceUrl: capture?.finalUrl || '',
        viewportId: capture?.viewport?.id || 'desktop',
        viewportWidth: vpWidth,
        viewportHeight: capture?.viewport?.height || 900,
        capturedHeight: rootHeight,
        truncatedHeight: Boolean(capture?.truncatedHeight),
      },
    },
  });
  stats.nodeCount += 1;
  stats.frameCount += 1;

  if (capture?.truncatedHeight) {
    diagnostics.push(buildDiagnosticEntry(
      DIAGNOSTIC_CATEGORIES.APPROXIMATED,
      'PAGE_HEIGHT_CAPPED',
      `Page height (${capture.rawDocumentHeight}px) capped at ${WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT}px resource limit.`,
      { viewport: capture?.viewport?.id },
    ));
  }
  if (capture?.domTruncated) {
    diagnostics.push(buildDiagnosticEntry(
      DIAGNOSTIC_CATEGORIES.APPROXIMATED,
      'DOM_NODE_CAP_REACHED',
      `Captured DOM elements reached safety limit (${WEB_TO_FRAME_LIMITS.MAX_DOM_NODES}); trailing elements were omitted.`,
      { viewport: capture?.viewport?.id },
    ));
  }

  const rawNodes = Array.isArray(capture?.nodes) ? capture.nodes : [];
  const childrenByParentCaptureId = new Map();
  for (const el of rawNodes) {
    const pid = el.parentCaptureId || '__ROOT__';
    if (!childrenByParentCaptureId.has(pid)) {
      childrenByParentCaptureId.set(pid, []);
    }
    childrenByParentCaptureId.get(pid).push(el);
  }

  const seenDiagnosticKeys = new Set();
  const transitionedSelectors = [];
  const pushUniqueDiagnostic = (entry) => {
    const key = `${entry.category}:${entry.group || ''}:${entry.code}:${entry.selector || ''}:${entry.message}`;
    if (seenDiagnosticKeys.has(key)) return;
    seenDiagnosticKeys.add(key);
    diagnostics.push(entry);
  };

  function emitChildrenReverseDec010(captureParentId, hfParentId, depth) {
    if (depth > WEB_TO_FRAME_LIMITS.MAX_DOM_DEPTH) {
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        'MAX_DEPTH_REACHED',
        `DOM subtree deeper than ${WEB_TO_FRAME_LIMITS.MAX_DOM_DEPTH} levels was flattened/omitted.`,
        { group: 'Layout' },
      ));
      return;
    }

    const rawChildren = childrenByParentCaptureId.get(captureParentId) || [];
    const paintOrdered = sortPaintOrderIndices(rawChildren);

    // DEC-010: childIds[0] renders frontmost, childIds[last] renders backmost.
    // Reverse browser paint order when appending so frontmost sits at index 0.
    for (let i = paintOrdered.length - 1; i >= 0; i -= 1) {
      const el = paintOrdered[i];
      reconstructElement(el, hfParentId, depth);
    }
  }

  function sanitizeIframeSrc(rawSrc) {
    if (typeof rawSrc !== 'string' || !rawSrc.trim()) return '';
    try {
      const parsed = new URL(rawSrc.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      parsed.username = '';
      parsed.password = '';
      return parsed.href;
    } catch {
      return '';
    }
  }

  function reconstructElement(el, hfParentId, depth) {
    if (!el || stats.nodeCount >= WEB_TO_FRAME_LIMITS.MAX_DOM_NODES + 50) return;

    const tag = String(el.tag || 'DIV').toUpperCase();
    const label = buildElementLabel(el);

    if (tag === 'IFRAME') {
      const rect = el.rect || { x: 0, y: 0, width: 300, height: 150 };
      const width = Math.max(24, roundCoord(parsePx(rect.width, 300)));
      const height = Math.max(24, roundCoord(parsePx(rect.height, 150)));
      const x = roundCoord(viewportOriginX + parsePx(rect.x, 0));
      const y = roundCoord(viewportOriginY + parsePx(rect.y, 0));
      const safeSrc = sanitizeIframeSrc(el.iframe?.src || el.src || '');
      let hostLabel = '';
      if (safeSrc) {
        try {
          const parsed = new URL(safeSrc);
          hostLabel = `${parsed.origin}${parsed.pathname === '/' ? '' : parsed.pathname}`;
        } catch {
          hostLabel = '';
        }
      }
      const titleText = String(el.iframe?.title || '').trim();
      const displayLabel = titleText
        ? `Embedded Frame · ${titleText}`
        : (hostLabel ? `Embedded Frame · ${hostLabel}` : 'Embedded Frame (isolated)');
      engine.createNode(pageId, {
        type: NODE_TYPES.FRAME,
        name: displayLabel.slice(0, 80),
        parentId: hfParentId,
        position: { x, y },
        size: { width, height },
        fills: [{ type: 'SOLID', visible: true, color: '#1E293B', opacity: 0.9 }],
        strokes: [{ type: 'SOLID', visible: true, color: '#64748B', width: 1, opacity: 0.8, align: 'INSIDE' }],
        effects: [],
        metadata: {
          sourceTag: 'iframe',
          text: displayLabel.slice(0, 64),
          embeddedFrame: {
            src: safeSrc || null,
            title: titleText || null,
            sandbox: String(el.iframe?.sandbox || '').trim() || null,
            capturedNested: false,
          },
        },
      });
      stats.nodeCount += 1;
      stats.frameCount += 1;
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
        'IFRAME_PLACEHOLDER',
        `<iframe> "${label}" rendered as an isolated placeholder frame${hostLabel ? ` (${hostLabel})` : ''}; embedded scripts and cookies are never executed or inherited.`,
        { selector: label, group: 'Embedded Content' },
      ));
      return;
    }

    if (UNSUPPORTED_INTERACTIVE_TAGS.has(tag)) {
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
        `TAG_${tag}_SKIPPED`,
        `<${tag.toLowerCase()}> element skipped safely (active scripts, embeds, and media runtimes are not executed or imported).`,
        { selector: label, group: 'Embedded Content' },
      ));
      return;
    }

    const style = el.styles || {};
    if (style.position === 'fixed' || style.position === 'sticky') {
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        'POSITION_STICKY_FIXED',
        `Element "${label}" uses CSS position: ${style.position}; pinning metadata preserved (scroll behavior is static on canvas, no duplicate layer created).`,
        { selector: label, group: 'Layout' },
      ));
    }
    if (style.hasUnsupportedFilter) {
      const hasBlurBackdrop = typeof style.backdropFilter === 'string' && /blur\(\s*[0-9.]+px\s*\)/i.test(style.backdropFilter);
      const hasOtherFilter = Boolean(style.filter && style.filter !== 'none');
      if (hasBlurBackdrop) {
        pushUniqueDiagnostic(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'BACKDROP_BLUR_FALLBACK',
          `backdrop-filter "${style.backdropFilter}" on "${label}" uses native Canvas 2D clipped blur fallback (may differ when compositing is unavailable).`,
          { selector: label, group: 'Effects' },
        ));
      }
      if (hasOtherFilter || (!hasBlurBackdrop && style.backdropFilter && style.backdropFilter !== 'none')) {
        const filterDesc = [
          hasOtherFilter ? `filter: ${style.filter}` : null,
          !hasBlurBackdrop && style.backdropFilter && style.backdropFilter !== 'none' ? `backdrop-filter: ${style.backdropFilter}` : null,
        ].filter(Boolean).join('; ');
        pushUniqueDiagnostic(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'CSS_FILTER_SKIPPED',
          `CSS ${filterDesc || 'filter'} on "${label}" is preserved as metadata only.`,
          { selector: label, group: 'Effects' },
        ));
      }
    }
    if (style.hasUnsupportedAnimation) {
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.UNSUPPORTED,
        'CSS_ANIMATION_SKIPPED',
        `CSS animation on "${label}" captured in reduced-motion settled state.`,
        { selector: label, group: 'Motion' },
      ));
    } else if (style.hasTransition || (style.transitionDuration && style.transitionDuration !== '0s')) {
      transitionedSelectors.push(label);
    }
    if (String(style.display || '').toLowerCase().includes('grid')) {
      const colInfo = parseCssGridTracks(style.gridTemplateColumns);
      const rowInfo = parseCssGridTracks(style.gridTemplateRows);
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        'CSS_GRID_POSITIONED',
        `CSS Grid container "${label}" (${colInfo.count || 'auto'} cols × ${rowInfo.count || 'auto'} rows) preserved with track/item metadata and computed geometry.`,
        { selector: label, group: 'Layout' },
      ));
    }

    const rect = el.rect || { x: 0, y: 0, width: 0, height: 0 };
    const x = roundCoord(viewportOriginX + parsePx(rect.x, 0));
    const y = roundCoord(viewportOriginY + parsePx(rect.y, 0));
    const width = Math.max(0, roundCoord(parsePx(rect.width, 0)));
    const height = Math.max(0, roundCoord(parsePx(rect.height, 0)));
    const opacity = Math.max(0, Math.min(1, parsePx(style.opacity, 1)));

    // Handle <img> nodes
    if (tag === 'IMG') {
      if (width < 1 || height < 1) return;
      let mapped = assetIdByUrl.get(el.imageUrl || '') || null;
      if (!mapped && Array.isArray(el.imageCandidates)) {
        for (const cand of el.imageCandidates) {
          const hit = assetIdByUrl.get(cand);
          if (hit?.assetId) {
            mapped = hit;
            break;
          }
        }
      }
      const radiusInfo = parseCssUniformBorderRadius(style, width, height);
      const borderInfo = extractPrimaryBorder(style);
      const effects = parseCssBoxShadows(style.boxShadow);
      const fills = [];

      if (mapped?.assetId) {
        fills.push({
          type: 'IMAGE',
          visible: true,
          opacity: 1,
          assetId: mapped.assetId,
          scaleMode: String(style.objectFit || '').toLowerCase() === 'contain' ? 'FIT' : 'FILL',
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        });
        stats.imageCount += 1;
      } else {
        fills.push({ type: 'SOLID', visible: true, color: '#E2E8F0', opacity: 1 });
        // Avoid double-reporting assets already reported by assetExtractor
        const alreadyReported = Boolean(el.imageUrl && failedAssetUrls.has(el.imageUrl));
        if (!alreadyReported) {
          pushUniqueDiagnostic(buildDiagnosticEntry(
            DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
            'IMAGE_ASSET_UNAVAILABLE',
            `Image "${el.imageUrl || label}" could not be extracted; created neutral placeholder rectangle.`,
            { selector: label, assetUrl: el.imageUrl || null },
          ));
        }
      }

      engine.createNode(pageId, {
        type: NODE_TYPES.RECTANGLE,
        name: label,
        parentId: hfParentId,
        opacity,
        position: { x, y },
        size: { width: Math.max(1, width), height: Math.max(1, height) },
        fills,
        strokes: borderInfo
          ? [{ type: 'SOLID', color: borderInfo.color, width: borderInfo.width, opacity: borderInfo.opacity, align: 'INSIDE', visible: true }]
          : [],
        effects,
        metadata: {
          cornerRadius: radiusInfo.cornerRadius,
          sourceTag: 'img',
          assetUrl: el.imageUrl || null,
          ...(mapped?.mimeType ? { assetMimeType: mapped.mimeType } : {}),
        },
      });
      stats.nodeCount += 1;
      return;
    }

    // Handle inline <svg> nodes
    if (tag === 'SVG') {
      if (width < 1 || height < 1) return;
      const mapped = el.svgKey ? assetIdByUrl.get(el.svgKey) : null;
      const fills = mapped?.assetId
        ? [{
          type: 'IMAGE',
          visible: true,
          opacity: 1,
          assetId: mapped.assetId,
          scaleMode: 'FIT',
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        }]
        : [{ type: 'SOLID', visible: true, color: '#94A3B8', opacity: 0.4 }];

      if (mapped?.assetId) {
        stats.svgCount += 1;
      } else {
        pushUniqueDiagnostic(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.FAILED_EXTRACTION,
          'SVG_EXTRACTION_FAILED',
          `Inline SVG "${label}" failed sanitization or asset import; fallback placeholder created.`,
          { selector: label },
        ));
      }

      engine.createNode(pageId, {
        type: NODE_TYPES.RECTANGLE,
        name: label === 'svg' ? 'SVG Graphic' : label,
        parentId: hfParentId,
        opacity,
        position: { x, y },
        size: { width: Math.max(1, width), height: Math.max(1, height) },
        fills,
        strokes: [],
        effects: [],
        metadata: { sourceTag: 'svg' },
      });
      stats.nodeCount += 1;
      return;
    }

    // Handle horizontal rule <hr>
    if (tag === 'HR') {
      const borderInfo = extractPrimaryBorder(style);
      engine.createNode(pageId, {
        type: NODE_TYPES.LINE,
        name: 'Divider (hr)',
        parentId: hfParentId,
        opacity,
        position: { x, y },
        size: { width: Math.max(4, width), height: 0 },
        fills: [],
        strokes: [{
          type: 'SOLID',
          color: borderInfo?.color || '#CBD5E1',
          width: borderInfo?.width || 1,
          opacity: borderInfo?.opacity ?? 1,
          align: 'CENTER',
          visible: true,
        }],
        effects: [],
        metadata: { sourceTag: 'hr' },
      });
      stats.nodeCount += 1;
      stats.shapeCount += 1;
      return;
    }

    const childElements = childrenByParentCaptureId.get(el.captureId) || [];
    const textRuns = Array.isArray(el.textRuns) ? el.textRuns.filter((r) => r && r.text && r.text.trim()) : [];
    const fills = buildFillsFromElement(el, assetIdByUrl, diagnostics, assetStats);
    const borderInfo = extractPrimaryBorder(style);
    const effects = parseCssBoxShadows(style.boxShadow);
    const radiusInfo = parseCssUniformBorderRadius(style, width, height);

    if (radiusInfo.approximatedNonUniform) {
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        'NON_UNIFORM_BORDER_RADIUS',
        `Non-uniform border-radius on "${label}" averaged to uniform ${radiusInfo.cornerRadius}px cornerRadius.`,
        { selector: label },
      ));
    }

    const hasContainerDecoration = fills.length > 0 || Boolean(borderInfo) || effects.length > 0 || radiusInfo.cornerRadius > 0;

    // Handle native rich text collapsed inline container (multiple styles in ONE editable TEXT node)
    if (el.richText && typeof el.richText.text === 'string' && el.richText.text.trim()) {
      const built = buildRichTextNodeData(el.richText, style, importedFontFamilies, stagedFonts);
      for (const fb of built.fontFallbacks) {
        const descMsg = fb.missing
          ? `Font "${fb.original}" (${fb.weight || 400} ${fb.style || 'normal'}) unavailable locally (browser fallback: "${fb.fallbackFontFamily || fb.fontFamily}"); preserved font identity and locked editing until imported.`
          : `Font "${fb.original}" mapped to "${fb.fontFamily}" (custom font file unavailable).`;
        pushUniqueDiagnostic(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'FONT_FALLBACK',
          descMsg,
          {
            selector: label,
            fontFamily: fb.original,
            fontWeight: fb.weight || 400,
            fontStyle: fb.style || 'normal',
            missing: Boolean(fb.missing),
            fallbackFontFamily: fb.fallbackFontFamily || fb.fontFamily,
          },
        ));
      }
      const rtRect = el.richText.rect || rect;
      const tWidth = Math.max(8, roundCoord(parsePx(rtRect.width, width)));
      const tHeight = Math.max(12, roundCoord(parsePx(rtRect.height, height)));

      let targetParentId = hfParentId;
      if (hasContainerDecoration && width >= 1 && height >= 1) {
        const wrapper = engine.createNode(pageId, {
          type: NODE_TYPES.FRAME,
          name: label,
          parentId: hfParentId,
          opacity,
          position: { x, y },
          size: { width: Math.max(1, width), height: Math.max(1, height) },
          fills,
          strokes: borderInfo
            ? [{ type: 'SOLID', color: borderInfo.color, width: borderInfo.width, opacity: borderInfo.opacity, align: 'INSIDE', visible: true }]
            : [],
          effects,
          metadata: {
            ...(radiusInfo.cornerRadius > 0 ? { cornerRadius: radiusInfo.cornerRadius } : {}),
            layout: buildLayoutMetadata(style, rect),
            sourceTag: tag.toLowerCase(),
          },
        });
        stats.nodeCount += 1;
        stats.frameCount += 1;
        targetParentId = wrapper.id;
      }

      engine.createNode(pageId, {
        type: NODE_TYPES.TEXT,
        name: el.richText.text.trim().slice(0, 36) || label,
        parentId: targetParentId,
        opacity: hasContainerDecoration ? 1 : opacity,
        position: {
          x: roundCoord(viewportOriginX + parsePx(rtRect.x, rect.x)),
          y: roundCoord(viewportOriginY + parsePx(rtRect.y, rect.y)),
        },
        size: { width: tWidth, height: tHeight },
        fills: [built.textFill],
        strokes: [],
        effects: [],
        text: built.textData,
        metadata: {
          sourceTag: tag.toLowerCase(),
          text: el.richText.text.trim(),
          fontInfo: built.fontInfo,
          ...(built.hasRuns ? { richText: true } : {}),
        },
      });
      stats.nodeCount += 1;
      stats.textCount += 1;
      if (built.hasRuns) stats.richTextCount += 1;
      return;
    }

    const isLeafTextOnly = childElements.length === 0 && textRuns.length === 1 && !hasContainerDecoration;

    if (isLeafTextOnly) {
      const run = textRuns[0];
      const fontWeight = normalizeCssFontWeight(style.fontWeight);
      const fontStyle = style.fontStyle === 'italic' ? 'italic' : 'normal';
      const mappedFont = mapCssFontFamily(style.fontFamily, importedFontFamilies, {
        preserveMissingFamily: true,
        resolvedFontFamily: style.resolvedFontFamily,
        weight: fontWeight,
        style: fontStyle,
        stagedFonts,
      });
      if (mappedFont.approximated || mappedFont.missing) {
        const descMsg = mappedFont.missing
          ? `Font "${mappedFont.original}" (${fontWeight} ${fontStyle}) unavailable locally (browser fallback: "${mappedFont.fallbackFontFamily || 'sans-serif'}"); preserved font identity and locked editing until imported.`
          : `Font "${mappedFont.original}" mapped to "${mappedFont.fontFamily}" (custom font file unavailable).`;
        pushUniqueDiagnostic(buildDiagnosticEntry(
          DIAGNOSTIC_CATEGORIES.APPROXIMATED,
          'FONT_FALLBACK',
          descMsg,
          {
            selector: label,
            fontFamily: mappedFont.original,
            fontWeight,
            fontStyle,
            missing: Boolean(mappedFont.missing),
            fallbackFontFamily: mappedFont.fallbackFontFamily || mappedFont.fontFamily,
          },
        ));
      }
      const textColor = parseCssColor(style.color);
      const runRect = run.rect || rect;
      const tWidth = Math.max(8, roundCoord(parsePx(runRect.width, width)));
      const tHeight = Math.max(12, roundCoord(parsePx(runRect.height, height)));
      const fontSize = Math.max(8, Math.min(240, roundCoord(parsePx(style.fontSize, 16))));
      const letterSpacing = Math.max(-20, Math.min(100, roundCoord(parsePx(style.letterSpacing, 0))));
      const textFill = textColor && !textColor.isTransparent
        ? { type: 'SOLID', visible: true, color: textColor.color, opacity: textColor.opacity }
        : { type: 'SOLID', visible: true, color: '#0F172A', opacity: 1 };

      engine.createNode(pageId, {
        type: NODE_TYPES.TEXT,
        name: run.text.trim().slice(0, 36) || label,
        parentId: hfParentId,
        opacity,
        position: {
          x: roundCoord(viewportOriginX + parsePx(runRect.x, rect.x)),
          y: roundCoord(viewportOriginY + parsePx(runRect.y, rect.y)),
        },
        size: { width: tWidth, height: tHeight },
        fills: [textFill],
        strokes: [],
        effects: [],
        text: normalizeTextData({
          characters: run.text.trim(),
          fontFamily: mappedFont.fontFamily,
          ...(mappedFont.isCustomFont ? { isCustomFont: true } : {}),
          fontSize,
          fontWeight,
          fontStyle,
          textAlign: resolveTextAlign(style.textAlign),
          verticalAlign: 'top',
          lineHeight: resolveLineHeightRatio(style),
          letterSpacing,
          textDecoration: resolveTextDecoration(style.textDecorationLine || style.textDecoration),
          textTransform: resolveTextTransform(style.textTransform),
          autoResize: 'none',
        }, { isCustomFont: Boolean(mappedFont.isCustomFont) }),
        metadata: {
          sourceTag: tag.toLowerCase(),
          text: run.text.trim(),
          fontInfo: buildFontInfoMetadata(style, mappedFont, fontWeight, fontStyle),
        },
      });
      stats.nodeCount += 1;
      stats.textCount += 1;
      return;
    }

    // Leaf geometric shape (empty box / divider / circle badge / icon background)
    if (childElements.length === 0 && textRuns.length === 0) {
      if (width < 1 && height < 1) return;
      if (!hasContainerDecoration) return;

      if (borderInfo && borderInfo.isSingleHorizontalLine && fills.length === 0 && height <= 6) {
        engine.createNode(pageId, {
          type: NODE_TYPES.LINE,
          name: label,
          parentId: hfParentId,
          opacity,
          position: { x, y },
          size: { width: Math.max(4, width), height: 0 },
          fills: [],
          strokes: [{
            type: 'SOLID',
            color: borderInfo.color,
            width: borderInfo.width,
            opacity: borderInfo.opacity,
            align: 'CENTER',
            visible: true,
          }],
          effects,
          metadata: { sourceTag: tag.toLowerCase() },
        });
        stats.nodeCount += 1;
        stats.shapeCount += 1;
        return;
      }

      const nodeType = radiusInfo.isCircleCandidate ? NODE_TYPES.ELLIPSE : NODE_TYPES.RECTANGLE;
      engine.createNode(pageId, {
        type: nodeType,
        name: label,
        parentId: hfParentId,
        opacity,
        position: { x, y },
        size: { width: Math.max(1, width), height: Math.max(1, height) },
        fills,
        strokes: borderInfo
          ? [{ type: 'SOLID', color: borderInfo.color, width: borderInfo.width, opacity: borderInfo.opacity, align: 'INSIDE', visible: true }]
          : [],
        effects,
        metadata: {
          ...(nodeType === NODE_TYPES.RECTANGLE && radiusInfo.cornerRadius > 0
            ? { cornerRadius: radiusInfo.cornerRadius }
            : {}),
          layout: buildLayoutMetadata(style, rect),
          sourceTag: tag.toLowerCase(),
        },
      });
      stats.nodeCount += 1;
      stats.shapeCount += 1;
      return;
    }

    if (width < 1 || height < 1) return;

    // Container FRAME
    const clipContent = style.overflow === 'hidden'
      || style.overflowX === 'hidden'
      || style.overflowY === 'hidden'
      || style.overflow === 'clip';

    const frameNode = engine.createNode(pageId, {
      type: NODE_TYPES.FRAME,
      name: label,
      parentId: hfParentId,
      opacity,
      position: { x, y },
      size: { width: Math.max(1, width), height: Math.max(1, height) },
      fills,
      strokes: borderInfo
        ? [{ type: 'SOLID', color: borderInfo.color, width: borderInfo.width, opacity: borderInfo.opacity, align: 'INSIDE', visible: true }]
        : [],
      effects,
      metadata: {
        clipContent,
        ...(radiusInfo.cornerRadius > 0 ? { cornerRadius: radiusInfo.cornerRadius } : {}),
        layout: buildLayoutMetadata(style, rect),
        sourceTag: tag.toLowerCase(),
      },
    });
    stats.nodeCount += 1;
    stats.frameCount += 1;

    // Direct text runs + children interleaved in DOM paint order (reversed for DEC-010).
    // Child elements first (in reverse), and text runs placed above background / at top in DEC-010 index 0..k.
    const fontWeight = normalizeCssFontWeight(style.fontWeight);
    const fontStyle = style.fontStyle === 'italic' ? 'italic' : 'normal';
    const mappedFont = mapCssFontFamily(style.fontFamily, importedFontFamilies, {
      preserveMissingFamily: true,
      resolvedFontFamily: style.resolvedFontFamily,
      weight: fontWeight,
      style: fontStyle,
      stagedFonts,
    });
    if (textRuns.length > 0 && (mappedFont.approximated || mappedFont.missing)) {
      const descMsg = mappedFont.missing
        ? `Font "${mappedFont.original}" (${fontWeight} ${fontStyle}) unavailable locally (browser fallback: "${mappedFont.fallbackFontFamily || 'sans-serif'}"); preserved font identity and locked editing until imported.`
        : `Font "${mappedFont.original}" mapped to "${mappedFont.fontFamily}" (custom font file unavailable).`;
      pushUniqueDiagnostic(buildDiagnosticEntry(
        DIAGNOSTIC_CATEGORIES.APPROXIMATED,
        'FONT_FALLBACK',
        descMsg,
        {
          selector: label,
          fontFamily: mappedFont.original,
          fontWeight,
          fontStyle,
          missing: Boolean(mappedFont.missing),
          fallbackFontFamily: mappedFont.fallbackFontFamily || mappedFont.fontFamily,
        },
      ));
    }

    for (let rIdx = textRuns.length - 1; rIdx >= 0; rIdx -= 1) {
      const run = textRuns[rIdx];
      const textColor = parseCssColor(style.color);
      const runRect = run.rect || rect;
      const tWidth = Math.max(8, roundCoord(parsePx(runRect.width, width)));
      const tHeight = Math.max(12, roundCoord(parsePx(runRect.height, height)));
      const fontSize = Math.max(8, Math.min(240, roundCoord(parsePx(style.fontSize, 16))));
      const letterSpacing = Math.max(-20, Math.min(100, roundCoord(parsePx(style.letterSpacing, 0))));
      const textFill = textColor && !textColor.isTransparent
        ? { type: 'SOLID', visible: true, color: textColor.color, opacity: textColor.opacity }
        : { type: 'SOLID', visible: true, color: '#0F172A', opacity: 1 };

      engine.createNode(pageId, {
        type: NODE_TYPES.TEXT,
        name: run.text.trim().slice(0, 36) || `${label} text`,
        parentId: frameNode.id,
        opacity,
        position: {
          x: roundCoord(viewportOriginX + parsePx(runRect.x, rect.x)),
          y: roundCoord(viewportOriginY + parsePx(runRect.y, rect.y)),
        },
        size: { width: tWidth, height: tHeight },
        fills: [textFill],
        strokes: [],
        effects: [],
        text: normalizeTextData({
          characters: run.text.trim(),
          fontFamily: mappedFont.fontFamily,
          ...(mappedFont.isCustomFont ? { isCustomFont: true } : {}),
          fontSize,
          fontWeight,
          fontStyle,
          textAlign: resolveTextAlign(style.textAlign),
          verticalAlign: 'top',
          lineHeight: resolveLineHeightRatio(style),
          letterSpacing,
          textDecoration: resolveTextDecoration(style.textDecorationLine || style.textDecoration),
          textTransform: resolveTextTransform(style.textTransform),
          autoResize: 'none',
        }, { isCustomFont: Boolean(mappedFont.isCustomFont) }),
        metadata: {
          sourceTag: tag.toLowerCase(),
          text: run.text.trim(),
          fontInfo: buildFontInfoMetadata(style, mappedFont, fontWeight, fontStyle),
        },
      });
      stats.nodeCount += 1;
      stats.textCount += 1;
    }

    emitChildrenReverseDec010(el.captureId, frameNode.id, depth + 1);
  }

  emitChildrenReverseDec010('__ROOT__', rootFrame.id, 1);

  if (transitionedSelectors.length > 0) {
    const uniqueSamples = Array.from(new Set(transitionedSelectors));
    const sampleText = uniqueSamples.slice(0, 5).join(', ');
    const moreText = uniqueSamples.length > 5 ? ` (+${uniqueSamples.length - 5} more)` : '';
    pushUniqueDiagnostic(buildDiagnosticEntry(
      DIAGNOSTIC_CATEGORIES.APPROXIMATED,
      'CSS_TRANSITION_SUMMARY',
      `${transitionedSelectors.length} element(s) with CSS transitions captured in settled static state with metadata preserved: ${sampleText}${moreText}.`,
      {
        group: 'Motion',
        count: transitionedSelectors.length,
        selectors: uniqueSamples.slice(0, 10),
        viewport: capture?.viewport?.id,
      },
    ));
  }

  diagnostics.push(buildDiagnosticEntry(
    DIAGNOSTIC_CATEGORIES.RECONSTRUCTED,
    'VIEWPORT_RECONSTRUCTED',
    `${capture?.viewport?.label || 'Viewport'} reconstructed into ${stats.nodeCount} native HF Frame nodes (${stats.frameCount} frames, ${stats.textCount} text layers, ${stats.imageCount + assetStats.imageNodes} image fills, ${stats.svgCount} SVG graphics).`,
    { viewport: capture?.viewport?.id, group: 'Layout' },
  ));

  return {
    rootFrameId: rootFrame.id,
    stats,
    diagnostics,
  };
}

/**
 * Analyze structural & layout differences between Desktop and Mobile captures deterministically.
 */
export function analyzeResponsiveComparison(desktopCapture, mobileCapture) {
  if (!desktopCapture || !mobileCapture) {
    return {
      compared: false,
      summary: 'Single viewport captured; responsive comparison requires both Desktop and Mobile captures.',
      differences: [],
    };
  }

  const desktopNodes = Array.isArray(desktopCapture.nodes) ? desktopCapture.nodes : [];
  const mobileNodes = Array.isArray(mobileCapture.nodes) ? mobileCapture.nodes : [];

  const differences = [];
  if (mobileCapture.documentHeight > desktopCapture.documentHeight * 1.15) {
    differences.push({
      type: 'HEIGHT_EXPANSION',
      message: `Mobile content stacks vertically (${mobileCapture.documentHeight}px tall vs ${desktopCapture.documentHeight}px on Desktop).`,
    });
  }

  const desktopHiddenCount = desktopNodes.length - mobileNodes.length;
  if (Math.abs(desktopHiddenCount) >= 2) {
    differences.push({
      type: 'VISIBILITY_SHIFT',
      message: `${desktopNodes.length} visible DOM nodes on Desktop vs ${mobileNodes.length} visible DOM nodes on Mobile.`,
    });
  }

  const desktopFlexRows = desktopNodes.filter((n) => String(n.styles?.display || '').includes('flex') && String(n.styles?.flexDirection || 'row').startsWith('row')).length;
  const mobileFlexCols = mobileNodes.filter((n) => String(n.styles?.display || '').includes('flex') && String(n.styles?.flexDirection || '').startsWith('column')).length;
  if (desktopFlexRows > 0 && mobileFlexCols > 0) {
    differences.push({
      type: 'FLEX_REFLOW',
      message: `Flexbox direction shifts detected (${desktopFlexRows} horizontal flex rows on Desktop vs ${mobileFlexCols} vertical flex columns on Mobile).`,
    });
  }

  differences.push({
    type: 'LIMITATION_NOTE',
    message: 'Responsive states are reconstructed as explicit Desktop and Mobile frame structures rather than dynamic CSS media-query runtime rules.',
  });

  return {
    compared: true,
    desktopWidth: desktopCapture.viewport?.width || 1440,
    desktopHeight: desktopCapture.documentHeight || 900,
    desktopNodeCount: desktopNodes.length,
    mobileWidth: mobileCapture.viewport?.width || 390,
    mobileHeight: mobileCapture.documentHeight || 844,
    mobileNodeCount: mobileNodes.length,
    summary: `Desktop (${desktopCapture.viewport?.width || 1440}px, ${desktopNodes.length} DOM nodes) vs Mobile (${mobileCapture.viewport?.width || 390}px, ${mobileNodes.length} DOM nodes).`,
    differences,
  };
}

/**
 * Reconstruct Desktop and/or Mobile captures deterministically into a valid HF Frame Document.
 */
export function reconstructWebToFrameDocument({
  documentId = generateId('doc'),
  title = 'Web Import',
  sourceUrl = '',
  desktopCapture = null,
  mobileCapture = null,
  assetIdByUrl = new Map(),
  assetDiagnostics = [],
  importedFontFamilies = [],
  stagedFonts = [],
  failedAssetUrls = new Set(),
  assetStats = null,
} = {}) {
  if (Array.isArray(importedFontFamilies) && importedFontFamilies.length > 0) {
    registerCustomFontFamilies(importedFontFamilies);
  }

  const customFontsManifest = (Array.isArray(stagedFonts) ? stagedFonts : []).map((f) => ({
    assetId: f.tempAssetId || f.assetId,
    family: f.family,
    weight: f.weight || '400',
    style: f.style || 'normal',
    unicodeRange: f.unicodeRange || '',
    mimeType: f.mimeType || 'font/woff2',
    fileName: f.fileName || '',
  }));

  const engine = createDocumentEngine();
  engine.createDocument({
    id: documentId,
    name: String(title || 'Web Import').trim().slice(0, 120) || 'Web Import',
    metadata: {
      product: 'frame',
      ...(customFontsManifest.length > 0 ? { customFonts: customFontsManifest } : {}),
      webToFrame: {
        sourceUrl,
        reconstructedAt: Date.now(),
        zeroAi: true,
        importedFontFamilies: Array.from(new Set(importedFontFamilies || [])),
      },
    },
  });

  const allDiagnostics = [];
  const seenGlobalDiag = new Set();
  const pushGlobalDiag = (entry) => {
    if (!entry) return;
    const key = `${entry.category}:${entry.code}:${entry.assetUrl || ''}:${entry.fontFamily || ''}:${entry.selector || ''}`;
    if (seenGlobalDiag.has(key)) return;
    seenGlobalDiag.add(key);
    allDiagnostics.push(entry);
  };
  for (const d of assetDiagnostics) pushGlobalDiag(d);

  const pagesSummary = [];
  const totals = {
    nodeCount: 0,
    frameCount: 0,
    textCount: 0,
    richTextCount: 0,
    imageCount: 0,
    svgCount: 0,
    shapeCount: 0,
  };

  const captures = [
    desktopCapture ? { key: 'desktop', name: 'Desktop (1440px)', capture: desktopCapture } : null,
    mobileCapture ? { key: 'mobile', name: 'Mobile (390px)', capture: mobileCapture } : null,
  ].filter(Boolean);

  for (let i = 0; i < captures.length; i += 1) {
    const entry = captures[i];
    const page = engine.createPage(documentId, {
      id: generateId('page'),
      name: entry.name,
      backgroundColor: '#2A2C32',
      setActive: i === 0,
    });

    const pageRes = reconstructViewportIntoPage({
      engine,
      pageId: page.id,
      capture: entry.capture,
      assetIdByUrl,
      importedFontFamilies,
      stagedFonts,
      failedAssetUrls,
      viewportOriginX: 0,
      viewportOriginY: 0,
      rootFrameName: `${entry.name} — ${entry.capture.pageTitle || title || 'Web Page'}`,
    });

    pagesSummary.push({
      key: entry.key,
      pageId: page.id,
      name: entry.name,
      rootFrameId: pageRes.rootFrameId,
      stats: pageRes.stats,
    });
    for (const d of pageRes.diagnostics) pushGlobalDiag(d);

    totals.nodeCount += pageRes.stats.nodeCount;
    totals.frameCount += pageRes.stats.frameCount;
    totals.textCount += pageRes.stats.textCount;
    totals.richTextCount += pageRes.stats.richTextCount || 0;
    totals.imageCount += pageRes.stats.imageCount;
    totals.svgCount += pageRes.stats.svgCount;
    totals.shapeCount += pageRes.stats.shapeCount;
  }

  // Collect exact missing/unloaded font descriptors when stagedFonts are absent for requested custom fonts
  const missingFonts = collectDocumentMissingFonts(engine, { documentId }).filter((mf) => {
    if (customFontsManifest.length === 0 && Array.isArray(importedFontFamilies) && importedFontFamilies.some((f) => f && f.toLowerCase() === mf.family.toLowerCase())) {
      return false;
    }
    return true;
  });

  if (missingFonts.length > 0) {
    const existingDoc = engine.getDocument(documentId);
    engine.updateDocument(documentId, {
      metadata: {
        ...(existingDoc?.metadata || {}),
        missingFonts: missingFonts.map((m) => ({
          family: m.family,
          weight: m.weight,
          style: m.style,
          status: m.status,
          nodeCount: m.nodeIds.length,
        })),
      },
    });
  }

  const responsive = analyzeResponsiveComparison(desktopCapture, mobileCapture);
  const serializedSnapshot = JSON.parse(engine.serializeDocument(documentId));

  return {
    serializedSnapshot,
    pagesSummary,
    totals,
    diagnostics: allDiagnostics,
    responsive,
    assetStats,
    customFonts: customFontsManifest,
    missingFonts,
    layerTree: captures.length > 0
      ? engine.flattenNodeTree(serializedSnapshot.document.activePageId).map((item) => ({
        id: item.node.id,
        name: item.node.name,
        type: item.node.type,
        depth: item.depth,
        width: item.node.size.width,
        height: item.node.size.height,
      }))
      : [],
  };
}

/**
 * Insert reconstructed root subtrees from a Web to Frame snapshot into an existing page
 * using a single atomic Undo/Redo transaction (`current-page` mode).
 */
export function placeWebToFrameNodes({
  documentEngine,
  documentId,
  targetPageId,
  importedPagesNodes = [],
  anchorPosition = { x: 0, y: 0 },
  historyManager = null,
  selectionEngine = null,
} = {}) {
  if (!documentEngine || !documentId || !targetPageId) {
    return { placed: false, nodeIds: [] };
  }

  const pageNodes = Array.isArray(importedPagesNodes) ? importedPagesNodes : [];
  if (pageNodes.length === 0) {
    return { placed: false, nodeIds: [] };
  }

  const selectionBefore = selectionEngine?.getSelectedNodeIds?.() || [];

  // Re-ID imported nodes and place side-by-side at anchorPosition
  let cursorX = Number.isFinite(Number(anchorPosition?.x)) ? Number(anchorPosition.x) : 0;
  const baseY = Number.isFinite(Number(anchorPosition?.y)) ? Number(anchorPosition.y) : 0;
  const createdRootIds = [];
  const allCreatedNodes = [];

  for (const pageEntry of pageNodes) {
    const rawNodes = Array.isArray(pageEntry?.nodes) ? pageEntry.nodes : [];
    const byId = new Map(rawNodes.map((n) => [n.id, n]));
    const roots = rawNodes.filter((n) => !n.parentId || !byId.has(n.parentId));
    if (roots.length === 0) continue;

    // Determine bounding minX/minY of this page subtree
    let minX = Infinity;
    let minY = Infinity;
    let maxRight = -Infinity;
    for (const r of roots) {
      minX = Math.min(minX, r.position.x);
      minY = Math.min(minY, r.position.y);
      maxRight = Math.max(maxRight, r.position.x + r.size.width);
    }
    const dx = cursorX - minX;
    const dy = baseY - minY;
    cursorX += Math.max(300, maxRight - minX) + 80;

    const idMap = new Map();
    for (const n of rawNodes) {
      idMap.set(n.id, generateId('node'));
    }

    // Create roots and descendants recursively preserving childIds DEC-010 order
    const createSubtree = (oldNodeId, newParentId, indexHint = undefined) => {
      const src = byId.get(oldNodeId);
      if (!src) return;
      const newId = idMap.get(oldNodeId);
      const created = documentEngine.createNode(targetPageId, {
        id: newId,
        type: src.type,
        name: src.name,
        parentId: newParentId,
        ...(indexHint !== undefined ? { index: indexHint } : {}),
        visible: src.visible,
        locked: src.locked,
        opacity: src.opacity,
        position: {
          x: roundCoord(src.position.x + dx),
          y: roundCoord(src.position.y + dy),
        },
        size: { ...src.size },
        rotation: src.rotation,
        fills: src.fills,
        strokes: src.strokes,
        effects: src.effects,
        metadata: src.metadata,
        ...(src.text ? { text: src.text } : {}),
        ...(src.vectorPath ? { vectorPath: src.vectorPath } : {}),
      });
      allCreatedNodes.push(created);
      for (const childId of src.childIds || []) {
        createSubtree(childId, newId);
      }
    };

    for (let rIdx = 0; rIdx < roots.length; rIdx += 1) {
      const r = roots[rIdx];
      createSubtree(r.id, null, rIdx);
      createdRootIds.push(idMap.get(r.id));
    }
  }

  if (createdRootIds.length === 0) {
    return { placed: false, nodeIds: [] };
  }

  if (selectionEngine) {
    if (createdRootIds.length === 1 && typeof selectionEngine.select === 'function') {
      selectionEngine.select(createdRootIds[0]);
    } else if (typeof selectionEngine.selectMultiple === 'function') {
      selectionEngine.selectMultiple(createdRootIds);
    }
  }

  if (historyManager && !historyManager.isApplying?.()) {
    const subtrees = createdRootIds
      .map((id) => captureSubtreeSnapshot(documentEngine, id))
      .filter(Boolean);
    if (subtrees.length > 0) {
      const cmd = createInsertSubtreeCommand({
        documentEngine,
        type: HISTORY_COMMAND_TYPES.CREATE_NODE,
        description: 'Web to Frame import',
        subtrees,
        selectionBefore,
        selectionAfter: selectionEngine?.getSelectedNodeIds?.() || createdRootIds,
      });
      historyManager.record(cmd, { coalesce: false });
    }
  }

  return {
    placed: true,
    nodeIds: createdRootIds,
    totalNodes: allCreatedNodes.length,
  };
}
