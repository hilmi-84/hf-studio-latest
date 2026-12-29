import {
  DEFAULT_TEXT_CHARACTERS,
  DEFAULT_TEXT_FILL_COLOR,
  DEFAULT_TEXT_FILL_OPACITY,
  MAX_TEXT_LAYER_NAME_LENGTH,
} from './constants.js';
import { normalizeTextData, normalizeTextFills } from './validation.js';

export function deriveTextLayerName(characters, fallback = DEFAULT_TEXT_CHARACTERS) {
  const collapsed = String(characters ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return fallback;
  if (collapsed.length <= MAX_TEXT_LAYER_NAME_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, MAX_TEXT_LAYER_NAME_LENGTH - 1).trimEnd()}…`;
}

export function getNodeTextData(node) {
  if (!node || typeof node !== 'object') {
    return normalizeTextData({});
  }
  return normalizeTextData(node.text, {
    metadataText: node.metadata?.text,
    fills: node.fills,
  });
}

export function createDefaultTextData(overrides = {}) {
  return normalizeTextData(overrides, {
    fills: overrides.fills || [{
      type: 'SOLID',
      color: DEFAULT_TEXT_FILL_COLOR,
      visible: true,
      opacity: DEFAULT_TEXT_FILL_OPACITY,
    }],
  });
}

export function buildTextNodeInput({
  name,
  position = { x: 0, y: 0 },
  size = { width: 120, height: 24 },
  rotation = 0,
  opacity = 1,
  visible = true,
  locked = false,
  parentId = null,
  index,
  text = {},
  fills,
  metadata = {},
} = {}) {
  const normalizedFills = normalizeTextFills(fills, text.fills);
  const normalizedText = normalizeTextData(
    { ...text, fills: normalizedFills },
    { metadataText: metadata.text, fills: normalizedFills },
  );
  const hasCustomName = typeof name === 'string' && name.trim().length > 0 && metadata.customName === true;
  const resolvedName = typeof name === 'string' && name.trim().length > 0
    ? name.trim()
    : deriveTextLayerName(normalizedText.characters, DEFAULT_TEXT_CHARACTERS);

  const input = {
    type: 'TEXT',
    name: resolvedName,
    position: {
      x: Number.isFinite(Number(position.x)) ? Number(position.x) : 0,
      y: Number.isFinite(Number(position.y)) ? Number(position.y) : 0,
    },
    size: {
      width: Math.max(4, Number.isFinite(Number(size.width)) ? Number(size.width) : 120),
      height: Math.max(4, Number.isFinite(Number(size.height)) ? Number(size.height) : 24),
    },
    rotation: Number.isFinite(Number(rotation)) ? Number(rotation) : 0,
    opacity: Number.isFinite(Number(opacity)) ? Math.min(1, Math.max(0, Number(opacity))) : 1,
    visible: visible !== false,
    locked: Boolean(locked),
    parentId: parentId ?? null,
    fills: normalizedFills,
    strokes: [],
    effects: [],
    text: normalizedText,
    metadata: {
      cornerRadius: 0,
      clipContent: false,
      blendMode: 'Normal',
      ...metadata,
      text: normalizedText.characters,
      ...(hasCustomName ? { customName: true } : {}),
    },
  };

  if (typeof index === 'number') {
    input.index = index;
  }

  return input;
}
