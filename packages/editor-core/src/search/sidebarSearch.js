import { getAncestorIds } from '../layers/layerOperations.js';

export const SIDEBAR_SEARCH_FILTERS = Object.freeze([
  Object.freeze({ id: 'all', label: 'All', icon: 'ico-filter-all' }),
  Object.freeze({ id: 'text', label: 'Text', icon: 'ico-text' }),
  Object.freeze({ id: 'frame-group', label: 'Frame / Group', icon: 'ico-frame' }),
  Object.freeze({ id: 'component', label: 'Component', icon: 'ico-component' }),
  Object.freeze({ id: 'instance', label: 'Instance', icon: 'ico-instance' }),
  Object.freeze({ id: 'image', label: 'Image', icon: 'ico-image' }),
  Object.freeze({ id: 'shape', label: 'Shape', icon: 'ico-shape-filter' }),
  Object.freeze({ id: 'other', label: 'Other', icon: 'ico-other' }),
]);

const VALID_FILTER_IDS = new Set(SIDEBAR_SEARCH_FILTERS.map((f) => f.id));

const SHAPE_NODE_TYPES = new Set(['RECTANGLE', 'ELLIPSE', 'LINE', 'VECTOR']);
const IMAGE_FILL_CAPABLE_SHAPE_TYPES = new Set(['RECTANGLE', 'ELLIPSE', 'VECTOR']);

export function normalizeSidebarSearchFilter(filterId) {
  const normalized = typeof filterId === 'string' ? filterId.trim().toLowerCase() : 'all';
  return VALID_FILTER_IDS.has(normalized) ? normalized : 'all';
}

export function getSidebarSearchFilterMeta(filterId) {
  const normalized = normalizeSidebarSearchFilter(filterId);
  return SIDEBAR_SEARCH_FILTERS.find((f) => f.id === normalized) || SIDEBAR_SEARCH_FILTERS[0];
}

export function hasImageFill(node) {
  if (!node || !Array.isArray(node.fills)) return false;
  return node.fills.some((fill) => String(fill?.type || '').toUpperCase() === 'IMAGE');
}

function isSafeSearchString(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Exclude large inline data URIs from text matching
  if (/^data:image\//i.test(trimmed)) return false;
  return true;
}

export function extractImageSearchMeta(node, projectAssetsMap = null) {
  const tokens = [];
  const displayLabels = [];
  const seen = new Set();

  const pushToken = (val, asDisplay = false) => {
    if (!isSafeSearchString(val)) return;
    const trimmed = val.trim();
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tokens.push(trimmed);
      if (asDisplay) displayLabels.push(trimmed);
    }
  };

  if (Array.isArray(node?.fills)) {
    for (const fill of node.fills) {
      if (!fill || String(fill.type || '').toUpperCase() !== 'IMAGE') continue;
      if (isSafeSearchString(fill.fileName)) pushToken(fill.fileName, true);
      if (isSafeSearchString(fill.name)) pushToken(fill.name, true);
      if (isSafeSearchString(fill.alt)) pushToken(fill.alt, true);
      if (isSafeSearchString(fill.assetId)) {
        const asset = projectAssetsMap?.get?.(fill.assetId);
        if (asset) {
          if (isSafeSearchString(asset.fileName)) pushToken(asset.fileName, true);
          if (isSafeSearchString(asset.mimeType)) pushToken(asset.mimeType, false);
        }
        pushToken(fill.assetId, false);
      }
      if (isSafeSearchString(fill.scaleMode)) pushToken(fill.scaleMode, false);
    }
  }

  const meta = node?.metadata;
  if (meta && typeof meta === 'object') {
    pushToken(meta.imageName, true);
    pushToken(meta.fileName, true);
    pushToken(meta.alt, true);
    pushToken(meta.assetId, false);
    pushToken(meta.src, false);
    if (isSafeSearchString(meta.assetId) && projectAssetsMap?.get) {
      const asset = projectAssetsMap.get(meta.assetId);
      if (asset && isSafeSearchString(asset.fileName)) {
        pushToken(asset.fileName, true);
      }
    }
  }

  return {
    tokens,
    primaryLabel: displayLabels[0] || '',
  };
}

export function getShapeSearchInfo(node) {
  if (!node) return { label: 'Shape', icon: 'ico-rect', keywords: ['shape'] };
  const type = String(node.type || '').toUpperCase();
  const variant = String(node.metadata?.variant || '').toLowerCase();
  const endCap = String(node.metadata?.endCap || '').toUpperCase();
  const extraShapeKind = isSafeSearchString(node.metadata?.shapeType)
    ? node.metadata.shapeType.trim()
    : (isSafeSearchString(node.metadata?.shapeKind) ? node.metadata.shapeKind.trim() : '');

  const keywords = ['shape'];
  if (extraShapeKind) keywords.push(extraShapeKind);

  if (type === 'RECTANGLE') {
    keywords.push('rectangle', 'rect', 'box');
    return { label: extraShapeKind || 'Rectangle', icon: 'ico-rect', keywords };
  }
  if (type === 'ELLIPSE') {
    keywords.push('ellipse', 'circle', 'oval');
    return { label: extraShapeKind || 'Ellipse', icon: 'ico-ellipse', keywords };
  }
  if (type === 'LINE') {
    if (variant === 'arrow' || endCap === 'ARROW') {
      keywords.push('arrow', 'line');
      return { label: 'Arrow', icon: 'ico-arrow', keywords };
    }
    if (variant === 'curve') {
      keywords.push('curve', 'line', 'vector');
      return { label: 'Curve', icon: 'ico-vector', keywords };
    }
    keywords.push('line', 'stroke');
    return { label: 'Line', icon: 'ico-line', keywords };
  }
  if (type === 'VECTOR') {
    keywords.push('vector', 'path');
    const boolOp = isSafeSearchString(node.metadata?.booleanOperation)
      ? node.metadata.booleanOperation.trim().toLowerCase()
      : '';
    if (boolOp) keywords.push(boolOp);
    return { label: extraShapeKind || 'Vector', icon: 'ico-vector', keywords };
  }

  return { label: extraShapeKind || type || 'Shape', icon: 'ico-rect', keywords };
}

export function extractNodeTextContent(node) {
  if (!node) return '';
  if (typeof node.text?.characters === 'string') {
    return node.text.characters;
  }
  if (typeof node.metadata?.text === 'string' && node.type === 'TEXT') {
    return node.metadata.text;
  }
  return '';
}

function collectInstanceOverrideStrings(instanceNode) {
  const strings = [];
  const ovr = instanceNode?.overrides;
  if (!ovr || typeof ovr !== 'object') return strings;

  const inspectPatch = (patch) => {
    if (!patch || typeof patch !== 'object') return;
    if (isSafeSearchString(patch.name)) strings.push(patch.name.trim());
    if (typeof patch.text?.characters === 'string' && patch.text.characters.trim()) {
      strings.push(patch.text.characters.trim());
    }
  };

  inspectPatch(ovr.root);
  if (ovr.nodes && typeof ovr.nodes === 'object') {
    for (const patch of Object.values(ovr.nodes)) {
      inspectPatch(patch);
    }
  }
  return strings;
}

/**
 * Determine the canonical Search Category (`text` | `frame-group` | `component` | `instance` | `image` | `shape` | `other`)
 * and display icon/typeLabel for a Document Engine node.
 */
export function classifySearchNode(node) {
  const type = String(node?.type || '').toUpperCase();
  const isImageByMeta = String(node?.metadata?.kind || '').toLowerCase() === 'image';
  const nodeHasImageFill = hasImageFill(node);

  if (type === 'IMAGE' || isImageByMeta) {
    return {
      category: 'image',
      typeLabel: 'Image',
      icon: 'ico-image',
      hasImageFill: nodeHasImageFill,
    };
  }
  if (type === 'TEXT') {
    return {
      category: 'text',
      typeLabel: 'Text',
      icon: 'ico-text',
      hasImageFill: false,
    };
  }
  if (type === 'COMPONENT') {
    return {
      category: 'component',
      typeLabel: 'Component',
      icon: 'ico-component',
      hasImageFill: nodeHasImageFill,
    };
  }
  if (type === 'INSTANCE') {
    return {
      category: 'instance',
      typeLabel: 'Instance',
      icon: 'ico-instance',
      hasImageFill: nodeHasImageFill,
    };
  }
  if (type === 'FRAME' || type === 'GROUP') {
    return {
      category: 'frame-group',
      typeLabel: type === 'FRAME' ? 'Frame' : 'Group',
      icon: type === 'FRAME' ? 'ico-frame' : 'ico-group',
      hasImageFill: nodeHasImageFill,
    };
  }
  if (SHAPE_NODE_TYPES.has(type)) {
    if (IMAGE_FILL_CAPABLE_SHAPE_TYPES.has(type) && nodeHasImageFill) {
      return {
        category: 'image',
        typeLabel: 'Image',
        icon: 'ico-image',
        hasImageFill: true,
      };
    }
    const shapeInfo = getShapeSearchInfo(node);
    return {
      category: 'shape',
      typeLabel: shapeInfo.label,
      icon: shapeInfo.icon,
      hasImageFill: false,
      shapeKeywords: shapeInfo.keywords,
    };
  }

  return {
    category: 'other',
    typeLabel: type === 'SECTION' ? 'Section' : (type ? `${type[0]}${type.slice(1).toLowerCase()}` : 'Other'),
    icon: type === 'SECTION' ? 'ico-section' : 'ico-other',
    hasImageFill: nodeHasImageFill,
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileSearchMatcher(query, { matchCase = false, wholeWords = false } = {}) {
  const normalizedMatchCase = Boolean(matchCase);
  const normalizedWholeWords = Boolean(wholeWords);
  const queryLower = query.toLowerCase();
  let regex = null;

  if (query && normalizedWholeWords) {
    const escaped = escapeRegExp(query);
    const flags = normalizedMatchCase ? 'u' : 'iu';
    regex = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, flags);
  }

  return {
    query,
    queryLower,
    matchCase: normalizedMatchCase,
    wholeWords: normalizedWholeWords,
    regex,
  };
}

function findMatchIndex(text, matcher) {
  if (!text || !matcher || !matcher.query) return -1;
  const source = String(text);
  if (matcher.wholeWords && matcher.regex) {
    const match = matcher.regex.exec(source);
    return match ? match.index : -1;
  }
  if (matcher.matchCase) {
    return source.indexOf(matcher.query);
  }
  return source.toLowerCase().indexOf(matcher.queryLower);
}

function matchesText(text, matcher) {
  return findMatchIndex(text, matcher) !== -1;
}

function buildTextSnippet(rawText, matcher = null, maxLen = 72) {
  const singleLine = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!singleLine) return '';
  if (singleLine.length <= maxLen) return singleLine;
  const idx = matcher ? findMatchIndex(singleLine, matcher) : -1;
  if (idx <= 20) {
    return `${singleLine.slice(0, maxLen - 1)}…`;
  }
  const start = Math.max(0, idx - 20);
  const prefix = start > 0 ? '…' : '';
  const slice = singleLine.slice(start, start + maxLen - prefix.length - 1);
  const suffix = start + slice.length < singleLine.length ? '…' : '';
  return `${prefix}${slice}${suffix}`;
}

function scoreNameMatch(name, matcher) {
  const source = String(name || '');
  if (!source || !matcher?.query) return 0;

  const exactMatch = matcher.matchCase
    ? source === matcher.query
    : source.toLowerCase() === matcher.queryLower;
  if (exactMatch) return 4;

  const idx = findMatchIndex(source, matcher);
  if (idx === -1) return 0;
  return idx === 0 ? 3 : 2;
}

function matchesAnyToken(tokens, matcher) {
  for (const token of tokens) {
    if (matchesText(token, matcher)) {
      return token;
    }
  }
  return null;
}

function buildAssetLookupMap(projectAssets) {
  const map = new Map();
  if (!Array.isArray(projectAssets)) return map;
  for (const asset of projectAssets) {
    if (asset && typeof asset.id === 'string' && asset.id) {
      map.set(asset.id, asset);
    }
  }
  return map;
}

/**
 * Pure, read-only unified document search across ALL pages and nested layers in Document Engine.
 * Zero side effects: never mutates nodes, pages, selection, history, or autosave state.
 *
 * @param {{
 *   documentEngine: Record<string, any>,
 *   documentId: string,
 *   query?: string,
 *   filter?: string,
 *   matchCase?: boolean,
 *   wholeWords?: boolean,
 *   projectAssets?: Array<Record<string, any>>,
 *   limit?: number,
 * }} params
 */
export function searchDocumentContent({
  documentEngine,
  documentId,
  query = '',
  filter = 'all',
  matchCase = false,
  wholeWords = false,
  projectAssets = [],
  limit = 200,
} = {}) {
  const normalizedFilter = normalizeSidebarSearchFilter(filter);
  const normalizedMatchCase = Boolean(matchCase);
  const normalizedWholeWords = Boolean(wholeWords);
  const trimmedQuery = typeof query === 'string' ? query.trim() : '';

  if (!documentEngine || !documentId || !trimmedQuery) {
    return {
      query: trimmedQuery,
      filter: normalizedFilter,
      matchCase: normalizedMatchCase,
      wholeWords: normalizedWholeWords,
      totalCount: 0,
      results: [],
    };
  }

  const doc = documentEngine.getDocument?.(documentId);
  if (!doc || !Array.isArray(doc.pageIds)) {
    return {
      query: trimmedQuery,
      filter: normalizedFilter,
      matchCase: normalizedMatchCase,
      wholeWords: normalizedWholeWords,
      totalCount: 0,
      results: [],
    };
  }

  const matcher = compileSearchMatcher(trimmedQuery, {
    matchCase: normalizedMatchCase,
    wholeWords: normalizedWholeWords,
  });
  const assetMap = buildAssetLookupMap(projectAssets);
  const seenKeys = new Set();
  const candidates = [];
  let orderCounter = 0;

  for (const pageId of doc.pageIds) {
    const page = documentEngine.getPage?.(pageId);
    if (!page) continue;

    const flattened = typeof documentEngine.flattenNodeTree === 'function'
      ? documentEngine.flattenNodeTree(page.id)
      : [];

    // 1. Page matching (included in All)
    if (normalizedFilter === 'all') {
      const pageScore = scoreNameMatch(page.name, matcher);
      if (pageScore > 0 && !seenKeys.has(`page:${page.id}`)) {
        seenKeys.add(`page:${page.id}`);
        candidates.push({
          key: `page:${page.id}`,
          kind: 'page',
          id: page.id,
          pageId: page.id,
          nodeId: null,
          category: 'page',
          typeLabel: 'Page',
          icon: 'ico-page',
          name: page.name,
          pageName: page.name,
          isActivePage: doc.activePageId === page.id,
          ancestorIds: [],
          hierarchyPath: [],
          contextLabel: `${flattened.length} layer${flattened.length === 1 ? '' : 's'}`,
          matchedField: 'name',
          matchedSnippet: '',
          hidden: false,
          locked: false,
          _score: pageScore,
          _order: orderCounter++,
        });
      }
    }

    // 2. All nested & root layers on this page
    for (const entry of flattened) {
      const node = entry?.node;
      if (!node || !node.id || seenKeys.has(`node:${node.id}`)) continue;

      const classification = classifySearchNode(node);
      const matchesFilter = normalizedFilter === 'all'
        || classification.category === normalizedFilter
        || (normalizedFilter === 'image' && classification.hasImageFill);

      if (!matchesFilter) continue;

      const nameScore = scoreNameMatch(node.name, matcher);
      let matchScore = nameScore;
      let matchedField = nameScore > 0 ? 'name' : '';
      let matchedSnippet = '';
      let secondaryMeta = '';

      if (classification.category === 'text') {
        const textChars = extractNodeTextContent(node);
        if (textChars && matchesText(textChars, matcher)) {
          if (matchScore === 0) {
            matchScore = 1.5;
            matchedField = 'text';
          }
        }
        if (textChars && textChars.trim() !== node.name.trim()) {
          matchedSnippet = buildTextSnippet(textChars, matcher);
        }
      } else if (classification.category === 'component') {
        const desc = isSafeSearchString(node.componentMeta?.description)
          ? node.componentMeta.description.trim()
          : '';
        const compId = isSafeSearchString(node.componentId) ? node.componentId.trim() : '';
        if (matchScore === 0) {
          if (desc && matchesText(desc, matcher)) {
            matchScore = 1.4;
            matchedField = 'description';
            matchedSnippet = buildTextSnippet(desc, matcher);
          } else if (compId && matchesText(compId, matcher)) {
            matchScore = 1;
            matchedField = 'componentId';
          }
        }
        if (desc && !matchedSnippet) {
          secondaryMeta = buildTextSnippet(desc, null, 48);
        }
      } else if (classification.category === 'instance') {
        const main = node.componentId && typeof documentEngine.findMainComponentById === 'function'
          ? documentEngine.findMainComponentById(documentId, node.componentId)
          : null;
        const mainName = main?.name || '';
        const overrideStrings = collectInstanceOverrideStrings(node);
        if (matchScore === 0) {
          if (mainName && matchesText(mainName, matcher)) {
            matchScore = 1.5;
            matchedField = 'component';
          } else {
            const matchedOvr = matchesAnyToken(overrideStrings, matcher);
            if (matchedOvr) {
              matchScore = 1.3;
              matchedField = 'override';
              matchedSnippet = buildTextSnippet(matchedOvr, matcher);
            }
          }
        }
        if (mainName) {
          secondaryMeta = `From ${mainName}`;
        }
      } else if (classification.category === 'image' || (normalizedFilter === 'image' && classification.hasImageFill)) {
        const imgMeta = extractImageSearchMeta(node, assetMap);
        if (matchScore === 0) {
          const hit = matchesAnyToken(imgMeta.tokens, matcher)
            || (matchesText(classification.typeLabel, matcher) ? classification.typeLabel : null);
          if (hit) {
            matchScore = 1.4;
            matchedField = 'imageMeta';
          }
        }
        if (imgMeta.primaryLabel && imgMeta.primaryLabel.toLowerCase() !== node.name.toLowerCase()) {
          secondaryMeta = imgMeta.primaryLabel;
        }
      } else if (classification.category === 'shape') {
        const shapeInfo = getShapeSearchInfo(node);
        if (matchScore === 0) {
          const hit = matchesText(shapeInfo.label, matcher)
            ? shapeInfo.label
            : (!matcher.matchCase ? matchesAnyToken(shapeInfo.keywords, matcher) : null);
          if (hit) {
            matchScore = 1.2;
            matchedField = 'shapeKind';
          }
        }
      } else if (classification.category === 'other') {
        const metaText = isSafeSearchString(node.metadata?.text) ? node.metadata.text.trim() : '';
        const typeToken = String(node.type || '');
        if (matchScore === 0) {
          if (matchesText(classification.typeLabel, matcher) || (!matcher.matchCase && matchesText(typeToken, matcher))) {
            matchScore = 1.2;
            matchedField = 'nodeType';
          } else if (metaText && matchesText(metaText, matcher)) {
            matchScore = 1.1;
            matchedField = 'metadata';
            matchedSnippet = buildTextSnippet(metaText, matcher);
          }
        }
      }

      if (matchScore <= 0) continue;

      seenKeys.add(`node:${node.id}`);
      const ancestorIds = Array.isArray(entry.ancestors)
        ? [...entry.ancestors]
        : getAncestorIds(documentEngine, node.id).reverse();
      const hierarchyPath = ancestorIds
        .map((aid) => documentEngine.getNode?.(aid)?.name)
        .filter(Boolean);

      const contextSegments = [page.name, ...hierarchyPath];
      const contextLabel = contextSegments.join(' › ');

      candidates.push({
        key: `node:${node.id}`,
        kind: 'node',
        id: node.id,
        pageId: page.id,
        nodeId: node.id,
        nodeType: node.type,
        category: classification.category,
        typeLabel: classification.typeLabel,
        icon: classification.icon,
        name: node.name,
        pageName: page.name,
        isActivePage: doc.activePageId === page.id,
        ancestorIds,
        hierarchyPath,
        contextLabel,
        matchedField,
        matchedSnippet: matchedSnippet || secondaryMeta,
        hidden: node.visible === false,
        locked: node.locked === true,
        _score: matchScore,
        _order: orderCounter++,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score;
    return a._order - b._order;
  });

  const maxResults = Number.isInteger(limit) && limit > 0 ? limit : candidates.length;
  const results = candidates.slice(0, maxResults).map(({ _score, _order, ...item }) => item);

  return {
    query: trimmedQuery,
    filter: normalizedFilter,
    matchCase: normalizedMatchCase,
    wholeWords: normalizedWholeWords,
    totalCount: candidates.length,
    results,
  };
}
