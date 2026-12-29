import { MIN_TEXT_BOX_SIZE } from './constants.js';
import {
  applyTextTransform,
  buildCssFontString,
  getEffectiveLineHeightPx,
} from './textFormatting.js';
import {
  createFallbackTextMeasurer,
  createTextMeasurementCache,
  getFontLoadRevision,
} from './textMetrics.js';
import { normalizeTextData } from './validation.js';
import { splitTextSliceIntoStyledSegments } from './textRuns.js';

const DEFAULT_MEASURER = createFallbackTextMeasurer();
const DEFAULT_CACHE = createTextMeasurementCache(500);

function roundMetric(n) {
  return Math.round(n * 1000) / 1000;
}

function buildCacheKey(textData, boxWidth, boxHeight, measurerId, fontRevision) {
  const widthKey = textData.autoResize === 'width' ? 'auto' : Math.round(boxWidth * 100) / 100;
  const heightKey = textData.autoResize === 'none' ? Math.round(boxHeight * 100) / 100 : 'auto';
  const runsKey = Array.isArray(textData.runs) && textData.runs.length > 0
    ? JSON.stringify(textData.runs)
    : '';
  return [
    measurerId || 'default',
    fontRevision || 'static',
    textData.characters,
    textData.fontFamily,
    textData.fontSize,
    textData.fontWeight,
    textData.fontStyle,
    textData.textAlign,
    textData.verticalAlign,
    textData.lineHeight,
    textData.letterSpacing,
    textData.paragraphSpacing,
    textData.textTransform,
    textData.autoResize,
    widthKey,
    heightKey,
    runsKey,
  ].join('\u0001');
}

function breakWordToFit(word, maxWidth, measurer, textData) {
  const chars = Array.from(word);
  if (chars.length <= 1) return [word];

  const pieces = [];
  let current = '';
  for (const ch of chars) {
    const candidate = current + ch;
    if (current && measurer.measureTextWidth(candidate, textData) > maxWidth) {
      pieces.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces.length > 0 ? pieces : [''];
}

function measureSliceWithRuns(sliceText, absStart, measurer, textData) {
  if (!sliceText) return 0;
  if (!Array.isArray(textData.runs) || textData.runs.length === 0) {
    return measurer.measureTextWidth(sliceText, textData);
  }
  const segs = splitTextSliceIntoStyledSegments(textData, sliceText, absStart);
  let total = 0;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const segFont = buildCssFontString(seg.style);
    total += measurer.measureTextWidth(seg.text, {
      ...seg.style,
      fontString: segFont,
    });
    if (i < segs.length - 1 && seg.style.letterSpacing) {
      total += seg.style.letterSpacing;
    }
  }
  return Math.max(0, total);
}

function wrapParagraph(paragraph, maxWidth, measurer, textData, paragraphOffset = 0) {
  if (!paragraph.length) {
    return [{ text: '', width: 0, words: [''], absStart: paragraphOffset, isLastLineOfParagraph: true }];
  }

  const hasRuns = Array.isArray(textData.runs) && textData.runs.length > 0;
  const measureSlice = (str, relStart) => (hasRuns
    ? measureSliceWithRuns(str, paragraphOffset + relStart, measurer, textData)
    : measurer.measureTextWidth(str, textData));

  const tokens = paragraph.split(/(\s+)/);
  const lines = [];
  let currentLine = '';
  let currentLineRelStart = 0;
  let tokenRelPos = 0;

  const pushLine = (lineStr, lineRelStart, isLast = false) => {
    const trimmedRight = lineStr.replace(/\s+$/, '');
    const text = trimmedRight;
    const width = measureSlice(text, lineRelStart);
    const words = text.length > 0 ? text.split(/\s+/).filter(Boolean) : [];
    lines.push({
      text,
      width,
      words,
      absStart: paragraphOffset + lineRelStart,
      isLastLineOfParagraph: isLast,
    });
  };

  for (const token of tokens) {
    if (!token) continue;
    const isWhitespace = /^\s+$/.test(token);

    if (isWhitespace) {
      if (currentLine.length > 0) {
        currentLine += token;
      } else {
        currentLineRelStart = tokenRelPos + token.length;
      }
      tokenRelPos += token.length;
      continue;
    }

    const candidate = currentLine + token;
    const candidateTrimmed = candidate.replace(/\s+$/, '');
    const candidateWidth = measureSlice(candidateTrimmed, currentLineRelStart);

    if (currentLine.trim().length > 0 && candidateWidth > maxWidth) {
      pushLine(currentLine, currentLineRelStart, false);
      currentLine = '';
      currentLineRelStart = tokenRelPos;
    }

    if (currentLine.trim().length === 0 && measureSlice(token, tokenRelPos) > maxWidth) {
      const broken = breakWordToFit(token, maxWidth, measurer, textData);
      let piecePos = tokenRelPos;
      for (let i = 0; i < broken.length - 1; i += 1) {
        pushLine(broken[i], piecePos, false);
        piecePos += broken[i].length;
      }
      currentLine = broken[broken.length - 1];
      currentLineRelStart = piecePos;
    } else {
      if (!currentLine) currentLineRelStart = tokenRelPos;
      currentLine += token;
    }
    tokenRelPos += token.length;
  }

  pushLine(currentLine, currentLineRelStart, true);
  return lines;
}

export function clearTextLayoutCache() {
  DEFAULT_CACHE.clear();
}

export function computeTextLayout(
  nodeOrText,
  bounds = {},
  {
    measurer = DEFAULT_MEASURER,
    cache = DEFAULT_CACHE,
    useCache = true,
  } = {},
) {
  const isNode = Boolean(nodeOrText && typeof nodeOrText === 'object' && ('size' in nodeOrText || 'text' in nodeOrText));
  const textData = isNode
    ? normalizeTextData(nodeOrText.text, {
        metadataText: nodeOrText.metadata?.text,
        fills: nodeOrText.fills,
      })
    : normalizeTextData(nodeOrText);

  const rawWidth = Number(bounds.width ?? nodeOrText?.size?.width ?? 120);
  const rawHeight = Number(bounds.height ?? nodeOrText?.size?.height ?? 24);
  const constraintWidth = Math.max(MIN_TEXT_BOX_SIZE, Number.isFinite(rawWidth) ? rawWidth : 120);
  const constraintHeight = Math.max(MIN_TEXT_BOX_SIZE, Number.isFinite(rawHeight) ? rawHeight : 24);

  const fontRevision = typeof measurer.getRevision === 'function'
    ? measurer.getRevision()
    : getFontLoadRevision();
  const cacheKey = useCache && cache
    ? buildCacheKey(textData, constraintWidth, constraintHeight, measurer.id, fontRevision)
    : null;
  if (cacheKey) {
    const cached = cache.get(cacheKey);
    if (cached) return cached;
  }

  const transformed = applyTextTransform(textData.characters, textData.textTransform);
  const paragraphs = transformed.split('\n');
  const lineHeightPx = getEffectiveLineHeightPx(textData);
  const fontString = buildCssFontString(textData);

  const hasRuns = Array.isArray(textData.runs) && textData.runs.length > 0;
  const rawLines = [];
  let maxLineWidth = 0;
  let paragraphOffset = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const paragraph = paragraphs[pIdx];
    const isLastParagraph = pIdx === paragraphs.length - 1;

    if (textData.autoResize === 'width') {
      const width = hasRuns
        ? measureSliceWithRuns(paragraph, paragraphOffset, measurer, textData)
        : measurer.measureTextWidth(paragraph, textData);
      if (width > maxLineWidth) maxLineWidth = width;
      const words = paragraph.trim().length > 0 ? paragraph.trim().split(/\s+/) : [];
      rawLines.push({
        text: paragraph,
        width,
        words,
        absStart: paragraphOffset,
        paragraphIndex: pIdx,
        isLastLineOfParagraph: true,
        isLastParagraph,
      });
    } else {
      const wrapped = wrapParagraph(paragraph, constraintWidth, measurer, textData, paragraphOffset);
      for (const line of wrapped) {
        if (line.width > maxLineWidth) maxLineWidth = line.width;
        rawLines.push({
          ...line,
          paragraphIndex: pIdx,
          isLastParagraph,
        });
      }
    }
    paragraphOffset += paragraph.length + 1;
  }

  const boxWidth = textData.autoResize === 'width'
    ? Math.max(MIN_TEXT_BOX_SIZE, Math.ceil(Math.max(maxLineWidth, textData.characters ? 0 : textData.fontSize * 0.6)))
    : constraintWidth;

  let cursorY = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i];
    let effLineHeight = lineHeightPx;
    let effFontSize = textData.fontSize;
    let segments = null;
    if (hasRuns && line.text) {
      const rawSegs = splitTextSliceIntoStyledSegments(textData, line.text, line.absStart || 0);
      segments = rawSegs.map((seg) => {
        const sFont = buildCssFontString(seg.style);
        const sLh = getEffectiveLineHeightPx(seg.style);
        if (sLh > effLineHeight) effLineHeight = sLh;
        if (seg.style.fontSize > effFontSize) effFontSize = seg.style.fontSize;
        return {
          text: seg.text,
          start: seg.start,
          end: seg.end,
          style: seg.style,
          fontString: sFont,
          width: measurer.measureTextWidth(seg.text, { ...seg.style, fontString: sFont }),
        };
      });
    }
    line.y = cursorY;
    line.lineHeightPx = effLineHeight;
    line.maxFontSize = effFontSize;
    line.segments = segments;
    cursorY += effLineHeight;
    if (line.isLastLineOfParagraph && i < rawLines.length - 1 && textData.paragraphSpacing > 0) {
      cursorY += textData.paragraphSpacing;
    }
  }

  const contentHeight = Math.max(lineHeightPx, cursorY);
  const boxHeight = textData.autoResize === 'none'
    ? constraintHeight
    : Math.max(MIN_TEXT_BOX_SIZE, Math.ceil(contentHeight));

  let verticalOffset = 0;
  if (textData.autoResize === 'none') {
    if (textData.verticalAlign === 'center') {
      verticalOffset = (boxHeight - contentHeight) / 2;
    } else if (textData.verticalAlign === 'bottom') {
      verticalOffset = boxHeight - contentHeight;
    }
  }

  const ascentRatio = 0.8;
  const lines = rawLines.map((line) => {
    let x = 0;
    let extraWordGap = 0;
    let drawWidth = line.width;

    if (textData.textAlign === 'center') {
      x = (boxWidth - line.width) / 2;
    } else if (textData.textAlign === 'right') {
      x = boxWidth - line.width;
    } else if (
      textData.textAlign === 'justify'
      && !line.isLastLineOfParagraph
      && line.words.length > 1
      && boxWidth > line.width
    ) {
      extraWordGap = (boxWidth - line.width) / (line.words.length - 1);
      drawWidth = boxWidth;
    }

    const lLh = line.lineHeightPx || lineHeightPx;
    const lFs = line.maxFontSize || textData.fontSize;
    const baselineOffsetInLine = (lLh - lFs) / 2 + lFs * ascentRatio;
    const underlineOffsetInLine = baselineOffsetInLine + Math.max(1.5, lFs * 0.11);
    const strikethroughOffsetInLine = baselineOffsetInLine - lFs * 0.3;
    const topY = verticalOffset + line.y;

    let laidOutSegments = null;
    if (Array.isArray(line.segments) && line.segments.length > 0) {
      let segX = x;
      laidOutSegments = line.segments.map((seg, sIdx) => {
        const currentX = segX;
        const segW = roundMetric(seg.width);
        segX += seg.width + (sIdx < line.segments.length - 1 && seg.style.letterSpacing ? seg.style.letterSpacing : 0);
        return {
          text: seg.text,
          start: seg.start,
          end: seg.end,
          x: roundMetric(currentX),
          width: segW,
          fontString: seg.fontString,
          style: seg.style,
        };
      });
    }

    return {
      text: line.text,
      words: line.words,
      width: roundMetric(line.width),
      drawWidth: roundMetric(drawWidth),
      x: roundMetric(x),
      y: roundMetric(topY),
      baselineY: roundMetric(topY + baselineOffsetInLine),
      underlineY: roundMetric(topY + underlineOffsetInLine),
      strikethroughY: roundMetric(topY + strikethroughOffsetInLine),
      extraWordGap: roundMetric(extraWordGap),
      isLastLineOfParagraph: line.isLastLineOfParagraph,
      paragraphIndex: line.paragraphIndex,
      ...(laidOutSegments ? { segments: laidOutSegments } : {}),
    };
  });

  const layout = {
    width: roundMetric(boxWidth),
    height: roundMetric(boxHeight),
    contentWidth: roundMetric(maxLineWidth),
    contentHeight: roundMetric(contentHeight),
    lineHeightPx: roundMetric(lineHeightPx),
    fontSize: textData.fontSize,
    fontString,
    letterSpacing: textData.letterSpacing,
    textAlign: textData.textAlign,
    verticalAlign: textData.verticalAlign,
    textDecoration: textData.textDecoration,
    autoResize: textData.autoResize,
    verticalOffset: roundMetric(verticalOffset),
    lines,
  };

  if (cacheKey) {
    cache.set(cacheKey, layout);
  }

  return layout;
}
