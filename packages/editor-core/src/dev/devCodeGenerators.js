import { formatPropertyNumber } from '../properties/propertyOperations.js';
import {
  formatColorForCss,
  formatGradientForCss,
  formatShadowForCss,
  resolveNodeForDev,
} from './devInspectorModel.js';
import { extractDesignTokens } from './devTokens.js';

const ALLOWED_SAFE_SCHEMES = new Set(['http:', 'https:']);

export function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeHtmlAttr(raw) {
  return escapeHtml(raw).replace(/[\r\n\t\u0000]/g, ' ');
}

export function escapeCssString(raw) {
  return String(raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\u0000-\u001f\u007f]/g, '');
}

export function escapeCssIdent(raw) {
  const str = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!str) return 'layer';
  if (/^[0-9-]/.test(str)) return `hf-${str}`;
  return str;
}

/**
 * Validates URLs emitted in generated HTML/EJS href/src attributes.
 * Blocks `javascript:`, `vbscript:`, `data:`, and control-character tricks.
 */
export function sanitizeHandoffUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//')) || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_SAFE_SCHEMES.has(parsed.protocol.toLowerCase())) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function resolveTargetRoots(engine, documentId, { pageId = null, nodeIds = [] } = {}) {
  const doc = documentId
    ? (typeof engine.getReadonlyDocument === 'function' ? engine.getReadonlyDocument(documentId) : engine.getDocument(documentId))
    : null;
  const effectivePageId = pageId || doc?.activePageId || doc?.pageIds?.[0] || null;
  const page = effectivePageId
    ? (typeof engine.getReadonlyPage === 'function' ? engine.getReadonlyPage(effectivePageId) : engine.getPage(effectivePageId))
    : null;

  const cleanIds = Array.isArray(nodeIds) ? nodeIds.filter(Boolean) : [];
  const rootIds = cleanIds.length > 0 ? cleanIds : [...(page?.rootNodeIds || [])];
  return { doc, page, rootIds };
}

function buildResolvedTree(engine, nodeOrBranch, depth = 0, parentBox = null) {
  if (!nodeOrBranch) return null;

  let node;
  let resolvedInstanceTree = null;
  if (nodeOrBranch.isVirtual) {
    node = nodeOrBranch.node;
  } else {
    const res = resolveNodeForDev(engine, nodeOrBranch);
    if (!res?.node) return null;
    node = res.node;
    resolvedInstanceTree = res.resolvedTree;
  }

  if (node.visible === false) return null;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const width = Math.max(0, Number(node.size?.width ?? 0));
  const height = Math.max(0, Number(node.size?.height ?? 0));
  const currentBox = { x, y, width, height };

  const childTrees = [];
  if (node.type === 'INSTANCE' && resolvedInstanceTree?.children) {
    for (const branch of resolvedInstanceTree.children) {
      const built = buildResolvedTree(engine, { ...branch, isVirtual: true }, depth + 1, currentBox);
      if (built) childTrees.push(built);
    }
  } else if (nodeOrBranch.isVirtual && Array.isArray(nodeOrBranch.children)) {
    for (const branch of nodeOrBranch.children) {
      const built = buildResolvedTree(engine, { ...branch, isVirtual: true }, depth + 1, currentBox);
      if (built) childTrees.push(built);
    }
  } else {
    for (const cid of node.childIds || []) {
      const built = buildResolvedTree(engine, cid, depth + 1, currentBox);
      if (built) childTrees.push(built);
    }
  }

  return {
    node,
    depth,
    box: currentBox,
    parentBox,
    children: childTrees,
  };
}

function assignClassNames(trees) {
  const used = new Set();
  const map = new Map();

  const walk = (item) => {
    const base = `hf-${escapeCssIdent(item.node.name || item.node.type)}`;
    let cls = base;
    if (used.has(cls)) {
      let n = 2;
      while (used.has(`${base}-${n}`)) n += 1;
      cls = `${base}-${n}`;
    }
    used.add(cls);
    map.set(item.node.id, cls);
    for (const child of item.children) {
      walk(child);
    }
  };

  for (const t of trees) walk(t);
  return map;
}

function inferSemanticTag(item) {
  const { node, children } = item;
  const meta = node.metadata || {};

  const candidateUrl = sanitizeHandoffUrl(
    meta.href
    || meta.linkUrl
    || (Array.isArray(meta.interactions)
      ? meta.interactions.find((i) => i?.action === 'OPEN_URL' && i?.externalUrl)?.externalUrl
      : null),
  );
  if (candidateUrl) {
    return { tag: 'a', href: candidateUrl, isInteractive: true };
  }

  if (node.type === 'TEXT') {
    const textData = node.text || meta.text || {};
    const size = Number(textData.fontSize || 14);
    const chars = String(textData.characters || '').trim();
    if (size >= 28) return { tag: 'h1' };
    if (size >= 22) return { tag: 'h2' };
    if (size >= 18) return { tag: 'h3' };
    if (chars.includes('\n') || chars.length >= 24) return { tag: 'p' };
    return { tag: 'span' };
  }

  const hasExplicitButtonRole = meta.role === 'button' || (
    (node.type === 'FRAME' || node.type === 'RECTANGLE' || node.type === 'COMPONENT' || node.type === 'INSTANCE')
    && Array.isArray(meta.interactions)
    && meta.interactions.some((i) => i?.trigger === 'ON_CLICK')
    && /\b(btn|button|cta|submit|action)\b/i.test(String(node.name || ''))
  );
  if (hasExplicitButtonRole) {
    return { tag: 'button', type: 'button', isInteractive: true };
  }

  const imageFill = Array.isArray(node.fills)
    ? node.fills.find((f) => f && f.visible !== false && f.type === 'IMAGE' && f.assetId)
    : null;
  if (imageFill && children.length === 0) {
    return { tag: 'img', assetId: imageFill.assetId, isSelfClosing: true };
  }

  if ((node.type === 'FRAME' || node.type === 'SECTION') && item.depth === 0) {
    return { tag: 'section' };
  }

  return { tag: 'div' };
}

function buildCssDeclarationsForTree(item, { tokens = null, useTokens = false, isRoot = false, parentUsesFlex = false, limitations = [] } = {}) {
  const { node, box, parentBox } = item;
  const meta = node.metadata || {};
  const decls = new Map();

  const colorToken = (cssColor) => {
    if (!useTokens || !tokens?.lookup?.colorByValue || !cssColor) return cssColor;
    const varName = tokens.lookup.colorByValue.get(cssColor.toLowerCase());
    return varName ? `var(${varName})` : cssColor;
  };

  if (node.type === 'TEXT') {
    decls.set('margin', '0');
  }

  const layoutMode = typeof meta.layoutMode === 'string' ? meta.layoutMode.toUpperCase() : null;
  const isSemanticFlex = layoutMode === 'HORIZONTAL' || layoutMode === 'VERTICAL';

  if (isRoot) {
    decls.set('position', 'relative');
  } else if (!parentUsesFlex && parentBox) {
    const relX = Number(formatPropertyNumber(box.x - parentBox.x) || 0);
    const relY = Number(formatPropertyNumber(box.y - parentBox.y) || 0);
    decls.set('position', 'absolute');
    decls.set('left', `${formatPropertyNumber(relX)}px`);
    decls.set('top', `${formatPropertyNumber(relY)}px`);
  }

  decls.set('box-sizing', 'border-box');
  if (node.type !== 'TEXT' || node.text?.autoResize === 'fixed') {
    decls.set('width', `${formatPropertyNumber(box.width)}px`);
    decls.set('height', `${formatPropertyNumber(box.height)}px`);
  } else {
    decls.set('max-width', `${formatPropertyNumber(box.width)}px`);
  }

  if (isSemanticFlex) {
    decls.set('display', 'flex');
    decls.set('flex-direction', layoutMode === 'HORIZONTAL' ? 'row' : 'column');
    const rawGap = meta.layoutGap ?? meta.itemSpacing;
    if (Number.isFinite(Number(rawGap))) {
      decls.set('gap', `${formatPropertyNumber(Number(rawGap))}px`);
    }
    if (meta.padding && typeof meta.padding === 'object') {
      const t = Number.isFinite(Number(meta.padding.top)) ? Number(meta.padding.top) : 0;
      const r = Number.isFinite(Number(meta.padding.right)) ? Number(meta.padding.right) : 0;
      const b = Number.isFinite(Number(meta.padding.bottom)) ? Number(meta.padding.bottom) : 0;
      const l = Number.isFinite(Number(meta.padding.left)) ? Number(meta.padding.left) : 0;
      decls.set('padding', `${formatPropertyNumber(t)}px ${formatPropertyNumber(r)}px ${formatPropertyNumber(b)}px ${formatPropertyNumber(l)}px`);
    } else if (Number.isFinite(Number(meta.padding))) {
      decls.set('padding', `${formatPropertyNumber(Number(meta.padding))}px`);
    }
  }

  if (node.type !== 'TEXT') {
    const visibleFills = (node.fills || []).filter((f) => f && f.visible !== false);
    const primaryFill = visibleFills[0] || null;
    if (primaryFill) {
      if (primaryFill.type === 'IMAGE' && item.children.length > 0) {
        const safeUrl = sanitizeHandoffUrl(`/api/assets/${encodeURIComponent(primaryFill.assetId || '')}`);
        if (safeUrl) {
          decls.set('background-image', `url("${escapeCssString(safeUrl)}")`);
          decls.set('background-size', String(primaryFill.scaleMode || '').toLowerCase() === 'fit' ? 'contain' : 'cover');
          decls.set('background-position', 'center');
        }
      } else if (primaryFill.type === 'GRADIENT_LINEAR' || primaryFill.type === 'GRADIENT_RADIAL') {
        const grad = formatGradientForCss(primaryFill);
        if (grad) decls.set('background', grad);
      } else if (primaryFill.color) {
        const bg = formatColorForCss(primaryFill.color, primaryFill.opacity ?? 1);
        if (bg) decls.set('background-color', colorToken(bg));
      }
    }
  }

  const visibleStrokes = (node.strokes || []).filter((s) => s && s.visible !== false);
  if (visibleStrokes.length > 0 && node.type !== 'TEXT') {
    const stroke = visibleStrokes[0];
    const width = Number.isFinite(Number(stroke.width)) ? Number(stroke.width) : 1;
    const strokeColor = formatColorForCss(stroke.color || '#38B6FF', stroke.opacity ?? 1);
    const borderStyle = Array.isArray(stroke.dashPattern) && stroke.dashPattern.length > 0 ? 'dashed' : 'solid';
    decls.set('border', `${formatPropertyNumber(width)}px ${borderStyle} ${colorToken(strokeColor)}`);
  }

  if (node.type === 'ELLIPSE') {
    decls.set('border-radius', '9999px');
  } else if (Number.isFinite(Number(meta.cornerRadius)) && Number(meta.cornerRadius) > 0) {
    const radStr = `${formatPropertyNumber(Number(meta.cornerRadius))}px`;
    const radVar = useTokens ? tokens?.lookup?.radiusByValue?.get(radStr) : null;
    decls.set('border-radius', radVar ? `var(${radVar})` : radStr);
  }

  if (['FRAME', 'COMPONENT', 'INSTANCE'].includes(node.type) && meta.clipContent) {
    decls.set('overflow', 'hidden');
  }

  if (Number.isFinite(Number(node.opacity)) && Number(node.opacity) < 0.999) {
    decls.set('opacity', String(Math.round(Math.max(0, Math.min(1, Number(node.opacity))) * 1000) / 1000));
  }

  const rotation = Number(node.rotation ?? 0);
  if (Number.isFinite(rotation) && Math.abs(rotation) > 0.01) {
    decls.set('transform', `rotate(${formatPropertyNumber(rotation)}deg)`);
  }

  if (Array.isArray(node.effects)) {
    const shadows = node.effects.map((e) => formatShadowForCss(e)).filter(Boolean);
    if (shadows.length > 0) {
      const joined = shadows.join(', ');
      const shadowVar = useTokens && shadows.length === 1 ? tokens?.lookup?.shadowByValue?.get(shadows[0]) : null;
      decls.set('box-shadow', shadowVar ? `var(${shadowVar})` : joined);
    }
  }

  if (node.type === 'TEXT') {
    const t = node.text || meta.text || {};
    const fill = (node.fills || []).find((f) => f && f.visible !== false && f.color)
      || (t.fills || []).find((f) => f && f.visible !== false && f.color);
    if (fill) {
      const colorCss = formatColorForCss(fill.color, fill.opacity ?? 1);
      if (colorCss) decls.set('color', colorToken(colorCss));
    }
    if (t.fontFamily) {
      const famVar = useTokens ? tokens?.lookup?.fontFamilyByValue?.get(String(t.fontFamily).toLowerCase()) : null;
      decls.set('font-family', famVar ? `var(${famVar})` : `"${escapeCssString(t.fontFamily)}", sans-serif`);
    }
    if (Number.isFinite(Number(t.fontSize))) {
      const px = `${formatPropertyNumber(Number(t.fontSize))}px`;
      const sizeVar = useTokens ? tokens?.lookup?.fontSizeByValue?.get(px) : null;
      decls.set('font-size', sizeVar ? `var(${sizeVar})` : px);
    }
    if (t.fontWeight !== undefined && t.fontWeight !== null) {
      decls.set('font-weight', String(t.fontWeight));
    }
    if (t.fontStyle && t.fontStyle !== 'normal') {
      decls.set('font-style', escapeCssIdent(t.fontStyle));
    }
    if (Number.isFinite(Number(t.lineHeight)) && Number(t.lineHeight) > 0) {
      decls.set('line-height', String(formatPropertyNumber(Number(t.lineHeight))));
    }
    if (Number.isFinite(Number(t.letterSpacing)) && Number(t.letterSpacing) !== 0) {
      decls.set('letter-spacing', `${formatPropertyNumber(Number(t.letterSpacing))}px`);
    }
    if (t.textAlign && t.textAlign !== 'left') {
      decls.set('text-align', t.textAlign);
    }
    if (t.textDecoration && t.textDecoration !== 'none') {
      decls.set('text-decoration', t.textDecoration);
    }
    if (t.textTransform && t.textTransform !== 'none') {
      decls.set('text-transform', t.textTransform);
    }
    if (inferSemanticTag(item).tag === 'span') {
      decls.set('display', 'inline-block');
    }
  }

  if (node.type === 'VECTOR') {
    limitations.push(`Vector geometry on "${node.name}" exported as CSS bounding container (export SVG asset for exact Bézier contours).`);
  }

  if (node.type === 'LINE') {
    limitations.push(`Line node "${node.name}" approximated as box geometry in CSS.`);
  }

  return { decls, isSemanticFlex };
}

/**
 * Generates deterministic, editor-independent CSS directly from Document Engine nodes.
 */
export function generateCssCode(engine, documentId, options = {}) {
  const { page, rootIds } = resolveTargetRoots(engine, documentId, options);
  const trees = rootIds.map((id) => buildResolvedTree(engine, id, 0, null)).filter(Boolean);
  if (trees.length === 0) {
    return {
      code: '/* Select a layer or add layers to the page to generate CSS. */\n',
      classCount: 0,
      nodeCount: 0,
      classNameByNodeId: new Map(),
      limitations: [],
    };
  }

  const tokens = options.useTokens
    ? extractDesignTokens(engine, documentId, { pageId: page?.id || options.pageId, nodeIds: options.nodeIds })
    : null;
  const classMap = assignClassNames(trees);
  const limitations = [];
  const rules = [];

  const emitRule = (item, isRoot, parentUsesFlex) => {
    const className = classMap.get(item.node.id);
    const { decls, isSemanticFlex } = buildCssDeclarationsForTree(item, {
      tokens,
      useTokens: Boolean(options.useTokens),
      isRoot,
      parentUsesFlex,
      limitations,
    });
    const declLines = [];
    for (const [prop, val] of decls.entries()) {
      declLines.push(`  ${prop}: ${val};`);
    }
    rules.push(`.${className} {\n${declLines.join('\n')}\n}`);
    for (const child of item.children) {
      emitRule(child, false, isSemanticFlex);
    }
  };

  for (const root of trees) {
    emitRule(root, true, false);
  }

  return {
    code: `${rules.join('\n\n')}\n`,
    classCount: classMap.size,
    nodeCount: classMap.size,
    classNameByNodeId: classMap,
    limitations: Array.from(new Set(limitations)),
  };
}

/**
 * Generates semantic, XSS-escaped HTML directly from Document Engine nodes.
 */
export function generateHtmlCode(engine, documentId, options = {}) {
  const { rootIds } = resolveTargetRoots(engine, documentId, options);
  const trees = rootIds.map((id) => buildResolvedTree(engine, id, 0, null)).filter(Boolean);
  if (trees.length === 0) {
    return {
      code: '<!-- No layers selected or present on page -->\n',
      nodeCount: 0,
      classNameByNodeId: new Map(),
    };
  }

  const classMap = options.classNameByNodeId || assignClassNames(trees);
  const assetMetaMap = options.assetMetaMap || null;
  const assetUrlResolver = typeof options.assetUrlResolver === 'function'
    ? options.assetUrlResolver
    : (assetId) => assetMetaMap?.get?.(assetId)?.url || `/api/assets/${encodeURIComponent(assetId)}`;

  const lines = [];
  let nodeCount = 0;

  const renderNode = (item, indentLevel) => {
    nodeCount += 1;
    const indent = '  '.repeat(indentLevel);
    const className = escapeHtmlAttr(classMap.get(item.node.id) || 'hf-layer');
    const semantic = inferSemanticTag(item);
    const nameAttr = item.node.name ? String(item.node.name).trim() : '';

    if (semantic.tag === 'img') {
      const rawUrl = assetUrlResolver(semantic.assetId);
      const safeSrc = sanitizeHandoffUrl(rawUrl) || '';
      const altText = escapeHtmlAttr(nameAttr || 'Design image');
      lines.push(`${indent}<img class="${className}" src="${escapeHtmlAttr(safeSrc)}" alt="${altText}" />`);
      return;
    }

    const attrs = [`class="${className}"`];
    if (semantic.tag === 'a' && semantic.href) {
      attrs.push(`href="${escapeHtmlAttr(semantic.href)}"`);
    } else if (semantic.tag === 'button') {
      attrs.push('type="button"');
    }

    if ((semantic.tag === 'section' || semantic.tag === 'button' || semantic.tag === 'a') && nameAttr) {
      attrs.push(`aria-label="${escapeHtmlAttr(nameAttr)}"`);
    }

    if (item.node.type === 'TEXT') {
      const chars = String(item.node.text?.characters ?? item.node.metadata?.text?.characters ?? '');
      const escapedBody = escapeHtml(chars).replace(/\n/g, '<br />');
      lines.push(`${indent}<${semantic.tag} ${attrs.join(' ')}>${escapedBody}</${semantic.tag}>`);
      return;
    }

    if (item.children.length === 0) {
      if (semantic.tag === 'button' && nameAttr) {
        lines.push(`${indent}<button ${attrs.join(' ')}>${escapeHtml(nameAttr)}</button>`);
      } else {
        lines.push(`${indent}<${semantic.tag} ${attrs.join(' ')}></${semantic.tag}>`);
      }
      return;
    }

    lines.push(`${indent}<${semantic.tag} ${attrs.join(' ')}>`);
    for (const child of item.children) {
      renderNode(child, indentLevel + 1);
    }
    lines.push(`${indent}</${semantic.tag}>`);
  };

  for (const root of trees) {
    renderNode(root, 0);
  }

  return {
    code: `${lines.join('\n')}\n`,
    nodeCount,
    classNameByNodeId: classMap,
  };
}

/**
 * Generates a standalone, safe EJS template artifact using `<%= %>` escaped expressions
 * and zero `<%-` raw execution, zero server/DB logic, and zero editor globals.
 */
export function generateEjsCode(engine, documentId, options = {}) {
  const { page, rootIds } = resolveTargetRoots(engine, documentId, options);
  const trees = rootIds.map((id) => buildResolvedTree(engine, id, 0, null)).filter(Boolean);
  if (trees.length === 0) {
    return {
      code: '<%# Empty HF Frame template export %>\n',
      nodeCount: 0,
      classNameByNodeId: new Map(),
    };
  }

  const classMap = options.classNameByNodeId || assignClassNames(trees);
  const assetMetaMap = options.assetMetaMap || null;
  const assetUrlResolver = typeof options.assetUrlResolver === 'function'
    ? options.assetUrlResolver
    : (assetId) => assetMetaMap?.get?.(assetId)?.url || `/api/assets/${encodeURIComponent(assetId)}`;

  const lines = [
    `<%# HF Frame Design Handoff Template (${escapeHtml(page?.name || 'Page').replace(/%>/g, '')}) %>`,
  ];
  let nodeCount = 0;
  let textSlotIndex = 0;

  const toJsSingleQuoteLiteral = (str) => `'${String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n').replace(/%>/g, '%\\>')}'`;

  const renderEjsNode = (item, indentLevel) => {
    nodeCount += 1;
    const indent = '  '.repeat(indentLevel);
    const className = escapeHtmlAttr(classMap.get(item.node.id) || 'hf-layer');
    const semantic = inferSemanticTag(item);
    const nameAttr = item.node.name ? String(item.node.name).trim() : '';

    if (semantic.tag === 'img') {
      const safeSrc = sanitizeHandoffUrl(assetUrlResolver(semantic.assetId)) || '';
      const altExpr = `<%= ${toJsSingleQuoteLiteral(nameAttr || 'Design image')} %>`;
      lines.push(`${indent}<img class="${className}" src="<%= ${toJsSingleQuoteLiteral(safeSrc)} %>" alt="${altExpr}" />`);
      return;
    }

    const attrs = [`class="${className}"`];
    if (semantic.tag === 'a' && semantic.href) {
      attrs.push(`href="<%= ${toJsSingleQuoteLiteral(semantic.href)} %>"`);
    } else if (semantic.tag === 'button') {
      attrs.push('type="button"');
    }
    if ((semantic.tag === 'section' || semantic.tag === 'button' || semantic.tag === 'a') && nameAttr) {
      attrs.push(`aria-label="<%= ${toJsSingleQuoteLiteral(nameAttr)} %>"`);
    }

    if (item.node.type === 'TEXT') {
      textSlotIndex += 1;
      const chars = String(item.node.text?.characters ?? item.node.metadata?.text?.characters ?? '');
      const slotKey = escapeCssIdent(item.node.name || `text-${textSlotIndex}`).replace(/-/g, '_');
      lines.push(
        `${indent}<${semantic.tag} ${attrs.join(' ')}><%= (typeof copy === 'object' && copy && copy[${toJsSingleQuoteLiteral(slotKey)}]) ? copy[${toJsSingleQuoteLiteral(slotKey)}] : ${toJsSingleQuoteLiteral(chars)} %></${semantic.tag}>`,
      );
      return;
    }

    if (item.children.length === 0) {
      if (semantic.tag === 'button' && nameAttr) {
        lines.push(`${indent}<button ${attrs.join(' ')}><%= ${toJsSingleQuoteLiteral(nameAttr)} %></button>`);
      } else {
        lines.push(`${indent}<${semantic.tag} ${attrs.join(' ')}></${semantic.tag}>`);
      }
      return;
    }

    lines.push(`${indent}<${semantic.tag} ${attrs.join(' ')}>`);
    for (const child of item.children) {
      renderEjsNode(child, indentLevel + 1);
    }
    lines.push(`${indent}</${semantic.tag}>`);
  };

  for (const root of trees) {
    renderEjsNode(root, 0);
  }

  return {
    code: `${lines.join('\n')}\n`,
    nodeCount,
    classNameByNodeId: classMap,
  };
}
