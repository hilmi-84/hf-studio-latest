import {
  DEFAULT_TEXT_CHARACTERS,
  DEFAULT_TEXT_FILL_COLOR,
  DEFAULT_TEXT_FILL_OPACITY,
  MIN_TEXT_BOX_SIZE,
} from './constants.js';
import { computeTextLayout } from './textLayout.js';
import {
  buildTextNodeInput,
  deriveTextLayerName,
  getNodeTextData,
} from './textModel.js';
import { normalizeTextData, normalizeTextFills } from './validation.js';
import { adjustTextRunsForEdit, applyStyleToTextRange } from './textRuns.js';

export function computeAutoResizedSize(nodeOrText, currentSize = {}, measurerOptions = {}) {
  const textData = getNodeTextData(nodeOrText);
  const width = Math.max(MIN_TEXT_BOX_SIZE, Number(currentSize.width ?? nodeOrText?.size?.width ?? 120));
  const height = Math.max(MIN_TEXT_BOX_SIZE, Number(currentSize.height ?? nodeOrText?.size?.height ?? 24));

  if (textData.autoResize === 'none') {
    return { width, height };
  }

  const layout = computeTextLayout(
    { text: textData, size: { width, height } },
    { width, height },
    measurerOptions,
  );

  if (textData.autoResize === 'width') {
    return {
      width: Math.max(MIN_TEXT_BOX_SIZE, layout.width),
      height: Math.max(MIN_TEXT_BOX_SIZE, layout.height),
    };
  }

  return {
    width,
    height: Math.max(MIN_TEXT_BOX_SIZE, layout.height),
  };
}

export function createClickTextNode(
  documentEngine,
  pageId,
  docPoint,
  {
    characters = DEFAULT_TEXT_CHARACTERS,
    textOverrides = {},
    fills,
    name,
    parentId = null,
    index = 0,
    measurer,
  } = {},
) {
  const x = Number.isFinite(Number(docPoint?.x)) ? Number(docPoint.x) : 0;
  const y = Number.isFinite(Number(docPoint?.y)) ? Number(docPoint.y) : 0;
  const normalizedFills = normalizeTextFills(fills, [{
    type: 'SOLID',
    color: DEFAULT_TEXT_FILL_COLOR,
    visible: true,
    opacity: DEFAULT_TEXT_FILL_OPACITY,
  }]);

  const textData = normalizeTextData({
    characters,
    autoResize: 'width',
    ...textOverrides,
    fills: normalizedFills,
  });
  const computedSize = computeAutoResizedSize({ text: textData }, { width: 48, height: 24 }, { measurer });

  const input = buildTextNodeInput({
    name: name || deriveTextLayerName(textData.characters, DEFAULT_TEXT_CHARACTERS),
    position: { x, y },
    size: computedSize,
    parentId,
    index,
    fills: normalizedFills,
    text: textData,
  });

  return documentEngine.createNode(pageId, input);
}

export function createDragTextNode(
  documentEngine,
  pageId,
  bounds,
  {
    characters = DEFAULT_TEXT_CHARACTERS,
    textOverrides = {},
    fills,
    name,
    parentId = null,
    index = 0,
    measurer,
  } = {},
) {
  const x = Number.isFinite(Number(bounds?.x)) ? Number(bounds.x) : 0;
  const y = Number.isFinite(Number(bounds?.y)) ? Number(bounds.y) : 0;
  const explicitWidth = Math.max(MIN_TEXT_BOX_SIZE, Number.isFinite(Number(bounds?.width)) ? Number(bounds.width) : 160);
  const explicitHeight = Math.max(MIN_TEXT_BOX_SIZE, Number.isFinite(Number(bounds?.height)) ? Number(bounds.height) : 24);
  const normalizedFills = normalizeTextFills(fills, [{
    type: 'SOLID',
    color: DEFAULT_TEXT_FILL_COLOR,
    visible: true,
    opacity: DEFAULT_TEXT_FILL_OPACITY,
  }]);

  const textData = normalizeTextData({
    characters,
    autoResize: 'height',
    ...textOverrides,
    fills: normalizedFills,
  });

  const computedSize = computeAutoResizedSize(
    { text: textData },
    { width: explicitWidth, height: explicitHeight },
    { measurer },
  );

  const input = buildTextNodeInput({
    name: name || deriveTextLayerName(textData.characters, DEFAULT_TEXT_CHARACTERS),
    position: { x, y },
    size: {
      width: explicitWidth,
      height: Math.max(computedSize.height, textData.autoResize === 'none' ? explicitHeight : computedSize.height),
    },
    parentId,
    index,
    fills: normalizedFills,
    text: textData,
  });

  return documentEngine.createNode(pageId, input);
}

export function updateTextCharacters(
  documentEngine,
  nodeId,
  characters,
  {
    measurer,
    syncLayerName = true,
  } = {},
) {
  const node = documentEngine.getNode(nodeId);
  if (!node || node.type !== 'TEXT') return null;

  const currentText = getNodeTextData(node);
  const nextCharacters = String(characters ?? '').replace(/\r\n?/g, '\n');
  const adjustedRuns = Array.isArray(currentText.runs) && currentText.runs.length > 0
    ? adjustTextRunsForEdit(currentText.runs, currentText.characters, nextCharacters)
    : [];
  const nextText = normalizeTextData({
    ...currentText,
    characters: nextCharacters,
    ...(adjustedRuns.length > 0 ? { runs: adjustedRuns } : { runs: undefined }),
  });
  const nextSize = computeAutoResizedSize(
    { ...node, text: nextText },
    node.size,
    { measurer },
  );

  const patch = {
    text: nextText,
    size: nextSize,
    metadata: {
      ...(node.metadata || {}),
      text: nextText.characters,
    },
  };

  if (syncLayerName && !node.metadata?.customName) {
    patch.name = deriveTextLayerName(nextText.characters, DEFAULT_TEXT_CHARACTERS);
  }

  return documentEngine.updateNode(nodeId, patch);
}

export function updateTextStyle(
  documentEngine,
  nodeId,
  stylePatch = {},
  {
    measurer,
  } = {},
) {
  const node = documentEngine.getNode(nodeId);
  if (!node || node.type !== 'TEXT') return null;

  const currentText = getNodeTextData(node);
  const nextFills = Array.isArray(stylePatch.fills)
    ? normalizeTextFills(stylePatch.fills)
    : node.fills;

  const nextText = normalizeTextData(
    {
      ...currentText,
      ...stylePatch,
      fills: nextFills,
    },
    { fills: nextFills },
  );

  const nextSize = computeAutoResizedSize(
    { ...node, text: nextText, fills: nextFills },
    node.size,
    { measurer },
  );

  return documentEngine.updateNode(nodeId, {
    text: nextText,
    fills: nextFills,
    size: nextSize,
    metadata: {
      ...(node.metadata || {}),
      text: nextText.characters,
    },
  });
}

/**
 * Apply typography or color overrides exclusively to `[start, end)` inside a TEXT node
 * without flattening or mutating styles on any other range.
 */
export function updateTextRangeStyle(
  documentEngine,
  nodeId,
  start,
  end,
  stylePatch = {},
  { measurer } = {},
) {
  const node = documentEngine.getNode(nodeId);
  if (!node || node.type !== 'TEXT') return null;

  const currentText = getNodeTextData(node);
  const nextRuns = applyStyleToTextRange(currentText, start, end, stylePatch);
  const nextText = normalizeTextData(
    {
      ...currentText,
      ...(nextRuns.length > 0 ? { runs: nextRuns } : { runs: undefined }),
    },
    { fills: node.fills },
  );
  const nextSize = computeAutoResizedSize(
    { ...node, text: nextText, fills: node.fills },
    node.size,
    { measurer },
  );

  return documentEngine.updateNode(nodeId, {
    text: nextText,
    size: nextSize,
    metadata: {
      ...(node.metadata || {}),
      text: nextText.characters,
    },
  });
}
