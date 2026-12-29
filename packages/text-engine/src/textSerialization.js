import { normalizeTextData, normalizeTextFills } from './validation.js';

export function serializeTextNodeData(node) {
  const fills = normalizeTextFills(node?.fills, node?.text?.fills);
  const normalized = normalizeTextData(node?.text, {
    metadataText: node?.metadata?.text,
    fills,
  });

  const serialized = {
    ...normalized,
    fills: normalized.fills.map((fill) => ({ ...fill })),
  };
  if (Array.isArray(normalized.runs) && normalized.runs.length > 0) {
    serialized.runs = normalized.runs.map((run) => ({ ...run }));
  }
  return serialized;
}

export function deserializeTextNodeData(rawNodeOrText = {}) {
  const source = rawNodeOrText?.text && typeof rawNodeOrText.text === 'object'
    ? rawNodeOrText.text
    : rawNodeOrText;
  const fills = normalizeTextFills(rawNodeOrText?.fills, source?.fills);
  return normalizeTextData(source, {
    metadataText: rawNodeOrText?.metadata?.text,
    fills,
  });
}
