import { formatPropertyNumber, normalizeHexColor } from '../properties/propertyOperations.js';
import { formatColorForCss, formatGradientForCss, formatShadowForCss, resolveNodeForDev } from './devInspectorModel.js';

function slugifyTokenSuffix(raw, fallback = 'token') {
  const cleaned = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

function walkResolvedPageNodes(engine, pageId, visitor) {
  const page = typeof engine.getReadonlyPage === 'function'
    ? engine.getReadonlyPage(pageId)
    : engine.getPage(pageId);
  if (!page) return;

  const visitTreeNode = (nodeId, depth = 0) => {
    const resolved = resolveNodeForDev(engine, nodeId);
    if (!resolved?.node) return;
    const node = resolved.node;
    visitor(node, depth);

    if (node.type === 'INSTANCE' && resolved.resolvedTree?.children) {
      const visitVirtualBranch = (branch, branchDepth) => {
        if (!branch?.node) return;
        visitor(branch.node, branchDepth);
        for (const child of branch.children || []) {
          visitVirtualBranch(child, branchDepth + 1);
        }
      };
      for (const child of resolved.resolvedTree.children) {
        visitVirtualBranch(child, depth + 1);
      }
      return;
    }

    for (const cid of node.childIds || []) {
      visitTreeNode(cid, depth + 1);
    }
  };

  for (const rootId of page.rootNodeIds || []) {
    visitTreeNode(rootId, 0);
  }
}

/**
 * Extracts deduplicated design tokens purely from Document Engine model values.
 * Zero hardcoded sample values: an empty document yields empty token collections.
 *
 * @param {object} engine
 * @param {string} documentId
 * @param {{ pageId?: string | null, nodeIds?: string[] | null }} [options]
 */
export function extractDesignTokens(engine, documentId, options = {}) {
  const doc = documentId
    ? (typeof engine.getReadonlyDocument === 'function' ? engine.getReadonlyDocument(documentId) : engine.getDocument(documentId))
    : null;
  if (!doc) {
    return {
      colors: [],
      fontFamilies: [],
      fontSizes: [],
      fontWeights: [],
      radii: [],
      spacing: [],
      shadows: [],
      lookup: {
        colorByValue: new Map(),
        fontFamilyByValue: new Map(),
        fontSizeByValue: new Map(),
        fontWeightByValue: new Map(),
        radiusByValue: new Map(),
        shadowByValue: new Map(),
      },
      allTokens: [],
    };
  }

  const pageIds = options.pageId
    ? [options.pageId]
    : [...(doc.pageIds || [])];

  const buckets = {
    colors: new Map(),
    fontFamilies: new Map(),
    fontSizes: new Map(),
    fontWeights: new Map(),
    radii: new Map(),
    spacing: new Map(),
    shadows: new Map(),
  };
  const usedVarNames = new Set();

  function addToken(bucketMap, prefix, rawValue, hintName, normalizeKey = null) {
    if (rawValue === null || rawValue === undefined || rawValue === '') return;
    const value = String(rawValue);
    const key = normalizeKey ? normalizeKey(value) : value;
    if (bucketMap.has(key)) {
      const existing = bucketMap.get(key);
      existing.usageCount += 1;
      return;
    }
    const baseSlug = slugifyTokenSuffix(hintName, `${bucketMap.size + 1}`);
    let name = `--hf-${prefix}-${baseSlug}`;
    if (usedVarNames.has(name)) {
      let idx = 2;
      while (usedVarNames.has(`${name}-${idx}`)) idx += 1;
      name = `${name}-${idx}`;
    }
    usedVarNames.add(name);
    bucketMap.set(key, {
      name,
      category: prefix,
      value,
      key,
      usageCount: 1,
    });
  }

  function inspectNode(node) {
    if (!node || node.visible === false) return;
    const hint = node.name || node.type?.toLowerCase() || 'item';

    if (Array.isArray(node.fills)) {
      for (const fill of node.fills) {
        if (!fill || fill.visible === false) continue;
        if (fill.type === 'SOLID' || !fill.type) {
          const cssColor = formatColorForCss(fill.color, fill.opacity ?? 1);
          if (cssColor) {
            addToken(buckets.colors, 'color', cssColor, hint, (v) => v.toLowerCase());
          }
        } else if (fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL') {
          for (const stop of fill.stops || []) {
            const cssColor = formatColorForCss(stop.color, stop.opacity ?? 1);
            if (cssColor) {
              addToken(buckets.colors, 'color', cssColor, `${hint}-stop`, (v) => v.toLowerCase());
            }
          }
          const gradCss = formatGradientForCss(fill);
          if (gradCss) {
            addToken(buckets.colors, 'gradient', gradCss, hint, (v) => v.toLowerCase());
          }
        }
      }
    }

    if (Array.isArray(node.strokes)) {
      for (const stroke of node.strokes) {
        if (!stroke || stroke.visible === false || !stroke.color) continue;
        const cssColor = formatColorForCss(stroke.color, stroke.opacity ?? 1);
        if (cssColor) {
          addToken(buckets.colors, 'color', cssColor, `${hint}-border`, (v) => v.toLowerCase());
        }
      }
    }

    if (node.type === 'TEXT') {
      const t = node.text || node.metadata?.text || null;
      if (t) {
        if (typeof t.fontFamily === 'string' && t.fontFamily.trim()) {
          addToken(buckets.fontFamilies, 'font-family', t.fontFamily.trim(), t.fontFamily.trim(), (v) => v.toLowerCase());
        }
        if (Number.isFinite(Number(t.fontSize)) && Number(t.fontSize) > 0) {
          const px = `${formatPropertyNumber(Number(t.fontSize))}px`;
          addToken(buckets.fontSizes, 'font-size', px, hint);
        }
        if (t.fontWeight !== undefined && t.fontWeight !== null && String(t.fontWeight).trim()) {
          addToken(buckets.fontWeights, 'font-weight', String(t.fontWeight).trim(), `${hint}-weight`);
        }
      }
    }

    const supportsRadius = ['RECTANGLE', 'FRAME', 'SECTION', 'COMPONENT', 'INSTANCE'].includes(node.type);
    if (supportsRadius && Number.isFinite(Number(node.metadata?.cornerRadius)) && Number(node.metadata.cornerRadius) > 0) {
      const rad = `${formatPropertyNumber(Number(node.metadata.cornerRadius))}px`;
      addToken(buckets.radii, 'radius', rad, hint);
    }

    const rawGap = node.metadata?.layoutGap ?? node.metadata?.itemSpacing;
    if (Number.isFinite(Number(rawGap)) && Number(rawGap) > 0) {
      const sp = `${formatPropertyNumber(Number(rawGap))}px`;
      addToken(buckets.spacing, 'space', sp, `${hint}-gap`);
    }

    if (Array.isArray(node.effects)) {
      for (const eff of node.effects) {
        const shadowCss = formatShadowForCss(eff);
        if (shadowCss) {
          addToken(buckets.shadows, 'shadow', shadowCss, hint);
        }
      }
    }
  }

  if (Array.isArray(options.nodeIds) && options.nodeIds.length > 0) {
    const visitSubtree = (nodeId) => {
      const resolved = resolveNodeForDev(engine, nodeId);
      if (!resolved?.node) return;
      inspectNode(resolved.node);
      if (resolved.node.type === 'INSTANCE' && resolved.resolvedTree?.children) {
        const walkV = (branch) => {
          if (!branch?.node) return;
          inspectNode(branch.node);
          for (const ch of branch.children || []) walkV(ch);
        };
        for (const ch of resolved.resolvedTree.children) walkV(ch);
      } else {
        for (const cid of resolved.node.childIds || []) visitSubtree(cid);
      }
    };
    for (const id of options.nodeIds) visitSubtree(id);
  } else {
    for (const pid of pageIds) {
      const page = typeof engine.getReadonlyPage === 'function'
        ? engine.getReadonlyPage(pid)
        : engine.getPage(pid);
      if (page?.backgroundColor && Number(page.rootNodeIds?.length || 0) > 0) {
        const pageColor = normalizeHexColor(page.backgroundColor) || page.backgroundColor;
        addToken(buckets.colors, 'color', pageColor, `${page.name || 'page'}-canvas`, (v) => v.toLowerCase());
      }
      walkResolvedPageNodes(engine, pid, inspectNode);
    }
  }

  const colors = Array.from(buckets.colors.values());
  const fontFamilies = Array.from(buckets.fontFamilies.values());
  const fontSizes = Array.from(buckets.fontSizes.values());
  const fontWeights = Array.from(buckets.fontWeights.values());
  const radii = Array.from(buckets.radii.values());
  const spacing = Array.from(buckets.spacing.values());
  const shadows = Array.from(buckets.shadows.values());

  return {
    colors,
    fontFamilies,
    fontSizes,
    fontWeights,
    radii,
    spacing,
    shadows,
    allTokens: [...colors, ...fontFamilies, ...fontSizes, ...fontWeights, ...radii, ...spacing, ...shadows],
    lookup: {
      colorByValue: new Map(colors.map((t) => [t.key, t.name])),
      fontFamilyByValue: new Map(fontFamilies.map((t) => [t.key, t.name])),
      fontSizeByValue: new Map(fontSizes.map((t) => [t.key, t.name])),
      fontWeightByValue: new Map(fontWeights.map((t) => [t.key, t.name])),
      radiusByValue: new Map(radii.map((t) => [t.key, t.name])),
      spacingByValue: new Map(spacing.map((t) => [t.key, t.name])),
      shadowByValue: new Map(shadows.map((t) => [t.key, t.name])),
    },
  };
}

/**
 * Formats extracted tokens into deterministic CSS custom properties inside `:root { ... }`.
 *
 * @param {ReturnType<typeof extractDesignTokens>} tokens
 */
export function formatTokensCss(tokens) {
  const all = tokens?.allTokens || [];
  if (all.length === 0) {
    return ':root {\n  /* No reusable design tokens detected in current scope. */\n}\n';
  }
  const lines = [':root {'];
  for (const token of all) {
    const val = token.category === 'font-family'
      ? `"${String(token.value).replace(/"/g, '\\"')}", sans-serif`
      : token.value;
    lines.push(`  ${token.name}: ${val};`);
  }
  lines.push('}\n');
  return lines.join('\n');
}
