import { MIXED_VALUE, formatPropertyNumber, normalizeHexColor } from '../properties/propertyOperations.js';
import { normalizeAngle } from '../selection/transformMath.js';

function readNodeById(engine, nodeId) {
  if (!engine || !nodeId) return null;
  if (typeof engine.getReadonlyNode === 'function') {
    return engine.getReadonlyNode(nodeId);
  }
  return engine.getNode?.(nodeId) ?? null;
}

/**
 * Resolves a node cleanly for read-only inspection or handoff generation.
 * For INSTANCE nodes, resolves inherited main-component geometry, styles, fills,
 * strokes, typography, and virtual subtree without mutating the document store.
 *
 * @param {object} engine
 * @param {string | object} nodeOrId
 * @returns {{ node: object, resolvedTree: object | null, mainComponent: object | null } | null}
 */
export function resolveNodeForDev(engine, nodeOrId) {
  if (!engine || !nodeOrId) return null;
  const raw = typeof nodeOrId === 'string' ? readNodeById(engine, nodeOrId) : nodeOrId;
  if (!raw) return null;

  if (raw.type === 'INSTANCE') {
    const resolvedTree = typeof engine.resolveInstanceTreeReadonly === 'function'
      ? engine.resolveInstanceTreeReadonly(raw.id)
      : (typeof engine.resolveInstanceTree === 'function' ? engine.resolveInstanceTree(raw.id) : null);

    if (resolvedTree?.node) {
      return {
        node: resolvedTree.node,
        resolvedTree,
        mainComponent: resolvedTree.mainComponent ?? null,
      };
    }
  }

  return {
    node: raw,
    resolvedTree: null,
    mainComponent: null,
  };
}

export function formatColorForCss(color, opacity = 1) {
  const safeHex = normalizeHexColor(color) || (typeof color === 'string' ? color.trim() : '');
  if (!safeHex) return null;
  const alpha = Number.isFinite(Number(opacity)) ? Math.max(0, Math.min(1, Number(opacity))) : 1;
  if (alpha >= 0.999) {
    return safeHex;
  }
  const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(safeHex);
  if (!hexMatch) return safeHex;
  const num = parseInt(hexMatch[1], 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const roundedAlpha = Math.round(alpha * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${roundedAlpha})`;
}

export function formatGradientForCss(fill) {
  if (!fill || (fill.type !== 'GRADIENT_LINEAR' && fill.type !== 'GRADIENT_RADIAL')) {
    return null;
  }
  const stops = Array.isArray(fill.stops) && fill.stops.length > 0
    ? fill.stops
    : [{ offset: 0, color: '#0D99FF', opacity: 1 }, { offset: 1, color: '#356AE6', opacity: 1 }];

  const fillOpacity = Number.isFinite(Number(fill.opacity)) ? Math.max(0, Math.min(1, Number(fill.opacity))) : 1;
  const stopParts = stops.map((stop) => {
    const stopAlpha = (Number.isFinite(Number(stop.opacity)) ? Math.max(0, Math.min(1, Number(stop.opacity))) : 1) * fillOpacity;
    const cssColor = formatColorForCss(stop.color || '#000000', stopAlpha) || '#000000';
    const pct = Math.round(Math.max(0, Math.min(1, Number(stop.offset ?? 0))) * 1000) / 10;
    return `${cssColor} ${pct}%`;
  });

  if (fill.type === 'GRADIENT_RADIAL') {
    return `radial-gradient(circle, ${stopParts.join(', ')})`;
  }

  const start = fill.start && typeof fill.start.x === 'number' && typeof fill.start.y === 'number'
    ? fill.start
    : { x: 0.5, y: 0 };
  const end = fill.end && typeof fill.end.x === 'number' && typeof fill.end.y === 'number'
    ? fill.end
    : { x: 0.5, y: 1 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  // CSS 0deg points upward (0, -1); atan2(dx, -dy) converts SVG/Canvas normalized points to CSS angle
  const angle = Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360);
  return `linear-gradient(${angle}deg, ${stopParts.join(', ')})`;
}

export function formatShadowForCss(effect) {
  if (!effect || effect.visible === false) return null;
  const kind = String(effect.type || effect.kind || 'DROP_SHADOW').toUpperCase();
  if (kind !== 'DROP_SHADOW' && kind !== 'INNER_SHADOW') return null;

  const x = Number.isFinite(Number(effect.offsetX ?? effect.x)) ? Number(effect.offsetX ?? effect.x) : 0;
  const y = Number.isFinite(Number(effect.offsetY ?? effect.y)) ? Number(effect.offsetY ?? effect.y) : 4;
  const blur = Number.isFinite(Number(effect.blur ?? effect.radius)) ? Math.max(0, Number(effect.blur ?? effect.radius)) : 12;
  const spread = Number.isFinite(Number(effect.spread)) ? Number(effect.spread) : 0;
  const color = formatColorForCss(effect.color || '#000000', effect.opacity ?? 0.25) || 'rgba(0, 0, 0, 0.25)';
  const insetPrefix = kind === 'INNER_SHADOW' ? 'inset ' : '';
  return `${insetPrefix}${formatPropertyNumber(x)}px ${formatPropertyNumber(y)}px ${formatPropertyNumber(blur)}px ${formatPropertyNumber(spread)}px ${color}`;
}

function resolveSingleAppearance(node, assetMetaMap = null) {
  const fills = Array.isArray(node.fills) ? node.fills : [];
  const visibleFills = fills.filter((f) => f && f.visible !== false);

  const fillEntries = visibleFills.map((fill) => {
    if (fill.type === 'IMAGE') {
      const meta = assetMetaMap?.get?.(fill.assetId) || null;
      return {
        type: 'IMAGE',
        assetId: fill.assetId || null,
        fileName: meta?.fileName || null,
        url: meta?.url || (fill.assetId ? `/api/assets/${encodeURIComponent(fill.assetId)}` : null),
        scaleMode: fill.scaleMode || 'fill',
        opacity: Number.isFinite(Number(fill.opacity)) ? Math.round(Number(fill.opacity) * 100) : 100,
      };
    }
    if (fill.type === 'GRADIENT_LINEAR' || fill.type === 'GRADIENT_RADIAL') {
      return {
        type: fill.type,
        css: formatGradientForCss(fill),
        opacity: Number.isFinite(Number(fill.opacity)) ? Math.round(Number(fill.opacity) * 100) : 100,
      };
    }
    const color = formatColorForCss(fill.color || '#0D99FF', fill.opacity ?? 1);
    return {
      type: 'SOLID',
      hex: normalizeHexColor(fill.color) || fill.color || null,
      css: color,
      opacity: Number.isFinite(Number(fill.opacity)) ? Math.round(Number(fill.opacity) * 100) : 100,
    };
  });

  const strokes = Array.isArray(node.strokes) ? node.strokes : [];
  const visibleStrokes = strokes.filter((s) => s && s.visible !== false);
  const strokeEntries = visibleStrokes.map((stroke) => ({
    type: stroke.type || 'SOLID',
    color: normalizeHexColor(stroke.color) || stroke.color || null,
    cssColor: formatColorForCss(stroke.color || '#38B6FF', stroke.opacity ?? 1),
    width: Number.isFinite(Number(stroke.width)) ? Number(stroke.width) : 1,
    opacity: Number.isFinite(Number(stroke.opacity)) ? Math.round(Number(stroke.opacity) * 100) : 100,
  }));

  const effects = Array.isArray(node.effects) ? node.effects : [];
  const visibleShadows = effects
    .map((eff) => ({ raw: eff, css: formatShadowForCss(eff) }))
    .filter((entry) => Boolean(entry.css));

  const supportsRadius = ['RECTANGLE', 'FRAME', 'SECTION', 'COMPONENT', 'INSTANCE'].includes(node.type);
  const cornerRadius = supportsRadius && Number.isFinite(Number(node.metadata?.cornerRadius))
    ? Math.max(0, Number(node.metadata.cornerRadius))
    : null;

  const opacityPct = Number.isFinite(Number(node.opacity))
    ? Math.round(Math.max(0, Math.min(1, Number(node.opacity))) * 1000) / 10
    : 100;

  return {
    fills: fillEntries,
    backgroundCss: node.type !== 'TEXT' ? (fillEntries[0]?.css || null) : null,
    strokes: strokeEntries,
    cornerRadius,
    opacityPercent: opacityPct,
    opacityCss: Math.round((opacityPct / 100) * 1000) / 1000,
    shadows: visibleShadows.map((s) => s.css),
  };
}

function resolveSingleLayout(engine, node) {
  const meta = node.metadata || {};
  const layout = {
    x: Number(formatPropertyNumber(Number(node.position?.x ?? 0)) || 0),
    y: Number(formatPropertyNumber(Number(node.position?.y ?? 0)) || 0),
    width: Number(formatPropertyNumber(Number(node.size?.width ?? 0)) || 0),
    height: Number(formatPropertyNumber(Number(node.size?.height ?? 0)) || 0),
    rotation: normalizeAngle(Number(node.rotation ?? 0)),
    clipContent: ['FRAME', 'COMPONENT', 'INSTANCE'].includes(node.type)
      ? Boolean(meta.clipContent)
      : null,
    constraints: (meta.constraints && typeof meta.constraints === 'object')
      ? {
          horizontal: meta.constraints.horizontal ?? null,
          vertical: meta.constraints.vertical ?? null,
        }
      : null,
    layoutDirection: typeof meta.layoutMode === 'string' && meta.layoutMode ? meta.layoutMode : null,
    gap: Number.isFinite(Number(meta.layoutGap ?? meta.itemSpacing)) ? Number(meta.layoutGap ?? meta.itemSpacing) : null,
    padding: (meta.padding && typeof meta.padding === 'object')
      ? { ...meta.padding }
      : (Number.isFinite(Number(meta.padding)) ? Number(meta.padding) : null),
    margin: (meta.margin && typeof meta.margin === 'object')
      ? { ...meta.margin }
      : (Number.isFinite(Number(meta.margin)) ? Number(meta.margin) : null),
    alignment: {
      horizontal: meta.horizontalAlign ?? meta.constraints?.horizontal ?? null,
      vertical: meta.verticalAlign ?? meta.constraints?.vertical ?? null,
    },
  };

  if (layout.constraints === null && layout.alignment.horizontal === null && layout.alignment.vertical === null) {
    layout.alignment = null;
  }

  return layout;
}

function resolveSingleTypography(node) {
  if (node.type !== 'TEXT') return null;
  const t = node.text || node.metadata?.text || null;
  if (!t || typeof t !== 'object') return null;

  const textFill = Array.isArray(node.fills)
    ? node.fills.find((f) => f && f.visible !== false && f.color)
    : (Array.isArray(t.fills) ? t.fills.find((f) => f && f.visible !== false && f.color) : null);

  return {
    characters: typeof t.characters === 'string' ? t.characters : '',
    fontFamily: t.fontFamily || null,
    fontSize: Number.isFinite(Number(t.fontSize)) ? Number(t.fontSize) : null,
    fontWeight: t.fontWeight ?? null,
    fontStyle: t.fontStyle || null,
    lineHeight: Number.isFinite(Number(t.lineHeight)) ? Number(t.lineHeight) : null,
    letterSpacing: Number.isFinite(Number(t.letterSpacing)) ? Number(t.letterSpacing) : null,
    textAlign: t.textAlign || null,
    verticalAlign: t.verticalAlign || null,
    textDecoration: t.textDecoration || null,
    textTransform: t.textTransform || null,
    color: textFill ? formatColorForCss(textFill.color, textFill.opacity ?? 1) : null,
  };
}

function buildInspectorRowsForSingle(resolved, engine, assetMetaMap) {
  const { node, mainComponent } = resolved;
  const parent = node.parentId ? readNodeById(engine, node.parentId) : null;
  const layout = resolveSingleLayout(engine, node);
  const appearance = resolveSingleAppearance(node, assetMetaMap);
  const typography = resolveSingleTypography(node);

  const layoutRows = [
    { key: 'x', label: 'X', value: `${formatPropertyNumber(layout.x)}px`, copyValue: `${formatPropertyNumber(layout.x)}px` },
    { key: 'y', label: 'Y', value: `${formatPropertyNumber(layout.y)}px`, copyValue: `${formatPropertyNumber(layout.y)}px` },
    { key: 'width', label: 'Width', value: `${formatPropertyNumber(layout.width)}px`, copyValue: `${formatPropertyNumber(layout.width)}px` },
    { key: 'height', label: 'Height', value: `${formatPropertyNumber(layout.height)}px`, copyValue: `${formatPropertyNumber(layout.height)}px` },
  ];

  if (layout.rotation !== 0) {
    layoutRows.push({ key: 'rotation', label: 'Rotation', value: `${formatPropertyNumber(layout.rotation)}°`, copyValue: `${formatPropertyNumber(layout.rotation)}deg` });
  }
  if (layout.constraints && (layout.constraints.horizontal || layout.constraints.vertical)) {
    const val = `${layout.constraints.horizontal || 'LEFT'} / ${layout.constraints.vertical || 'TOP'}`;
    layoutRows.push({ key: 'constraints', label: 'Constraints', value: val, copyValue: val });
  }
  if (layout.layoutDirection) {
    layoutRows.push({ key: 'layoutDirection', label: 'Direction', value: layout.layoutDirection, copyValue: layout.layoutDirection });
  }
  if (layout.gap !== null) {
    layoutRows.push({ key: 'gap', label: 'Gap', value: `${formatPropertyNumber(layout.gap)}px`, copyValue: `${formatPropertyNumber(layout.gap)}px` });
  }
  const formatSpacingBox = (val) => {
    if (typeof val === 'number') return `${formatPropertyNumber(val)}px`;
    if (val && typeof val === 'object') {
      const top = Number.isFinite(Number(val.top)) ? Number(val.top) : 0;
      const right = Number.isFinite(Number(val.right)) ? Number(val.right) : 0;
      const bottom = Number.isFinite(Number(val.bottom)) ? Number(val.bottom) : 0;
      const left = Number.isFinite(Number(val.left)) ? Number(val.left) : 0;
      return `${formatPropertyNumber(top)}px ${formatPropertyNumber(right)}px ${formatPropertyNumber(bottom)}px ${formatPropertyNumber(left)}px`;
    }
    return String(val);
  };
  if (layout.padding !== null) {
    const padStr = formatSpacingBox(layout.padding);
    layoutRows.push({ key: 'padding', label: 'Padding', value: padStr, copyValue: `padding: ${padStr};` });
  }
  if (layout.margin !== null) {
    const marStr = formatSpacingBox(layout.margin);
    layoutRows.push({ key: 'margin', label: 'Margin', value: marStr, copyValue: `margin: ${marStr};` });
  }
  if (layout.clipContent !== null) {
    const val = layout.clipContent ? 'Hidden (clipped)' : 'Visible';
    layoutRows.push({ key: 'clipContent', label: 'Overflow', value: val, copyValue: layout.clipContent ? 'overflow: hidden;' : 'overflow: visible;' });
  }

  const appearanceRows = [];
  if (appearance.fills.length > 0) {
    appearance.fills.forEach((f, idx) => {
      if (f.type === 'IMAGE') {
        appearanceRows.push({
          key: `fill-image-${idx}`,
          label: idx === 0 ? 'Fill (Image)' : `Fill ${idx + 1} (Image)`,
          value: f.fileName || f.assetId || 'Embedded asset',
          copyValue: f.url || f.assetId || '',
        });
      } else {
        appearanceRows.push({
          key: `fill-${idx}`,
          label: idx === 0 ? 'Fill' : `Fill ${idx + 1}`,
          value: f.css || f.hex || '',
          copyValue: f.css || f.hex || '',
          swatch: f.css || f.hex || null,
        });
      }
    });
  }
  if (appearance.strokes.length > 0) {
    const primaryStroke = appearance.strokes[0];
    const borderVal = `${formatPropertyNumber(primaryStroke.width)}px solid ${primaryStroke.cssColor}`;
    appearanceRows.push({
      key: 'border',
      label: 'Border',
      value: borderVal,
      copyValue: `border: ${borderVal};`,
      swatch: primaryStroke.cssColor,
    });
  }
  if (appearance.cornerRadius !== null) {
    appearanceRows.push({
      key: 'cornerRadius',
      label: 'Radius',
      value: `${formatPropertyNumber(appearance.cornerRadius)}px`,
      copyValue: `${formatPropertyNumber(appearance.cornerRadius)}px`,
    });
  }
  appearanceRows.push({
    key: 'opacity',
    label: 'Opacity',
    value: `${formatPropertyNumber(appearance.opacityPercent)}%`,
    copyValue: `opacity: ${appearance.opacityCss};`,
  });
  if (appearance.shadows.length > 0) {
    appearance.shadows.forEach((shadowCss, idx) => {
      appearanceRows.push({
        key: `shadow-${idx}`,
        label: idx === 0 ? 'Shadow' : `Shadow ${idx + 1}`,
        value: shadowCss,
        copyValue: `box-shadow: ${shadowCss};`,
      });
    });
  }

  const typographyRows = [];
  if (typography) {
    if (typography.fontFamily) {
      typographyRows.push({ key: 'fontFamily', label: 'Font Family', value: typography.fontFamily, copyValue: `font-family: "${typography.fontFamily}", sans-serif;` });
    }
    if (typography.fontSize !== null) {
      typographyRows.push({ key: 'fontSize', label: 'Font Size', value: `${formatPropertyNumber(typography.fontSize)}px`, copyValue: `${formatPropertyNumber(typography.fontSize)}px` });
    }
    if (typography.fontWeight !== null) {
      typographyRows.push({ key: 'fontWeight', label: 'Font Weight', value: String(typography.fontWeight), copyValue: String(typography.fontWeight) });
    }
    if (typography.fontStyle && typography.fontStyle !== 'normal') {
      typographyRows.push({ key: 'fontStyle', label: 'Font Style', value: typography.fontStyle, copyValue: typography.fontStyle });
    }
    if (typography.lineHeight !== null) {
      typographyRows.push({ key: 'lineHeight', label: 'Line Height', value: String(typography.lineHeight), copyValue: String(typography.lineHeight) });
    }
    if (typography.letterSpacing !== null) {
      typographyRows.push({ key: 'letterSpacing', label: 'Letter Spacing', value: `${formatPropertyNumber(typography.letterSpacing)}px`, copyValue: `${formatPropertyNumber(typography.letterSpacing)}px` });
    }
    if (typography.textAlign) {
      typographyRows.push({ key: 'textAlign', label: 'Text Align', value: typography.textAlign, copyValue: `text-align: ${typography.textAlign};` });
    }
    if (typography.color) {
      typographyRows.push({ key: 'textColor', label: 'Text Color', value: typography.color, copyValue: typography.color, swatch: typography.color });
    }
  }

  const imageFill = appearance.fills.find((f) => f.type === 'IMAGE') || null;
  const otherRows = [
    { key: 'nodeType', label: 'Node Type', value: node.type, copyValue: node.type },
    { key: 'name', label: 'Layer Name', value: node.name || node.id, copyValue: node.name || node.id },
    {
      key: 'parent',
      label: 'Parent',
      value: parent ? `${parent.name} (${parent.type})` : 'Page Root',
      copyValue: parent ? parent.id : 'root',
    },
  ];
  if (imageFill?.assetId) {
    otherRows.push({
      key: 'assetRef',
      label: 'Asset Reference',
      value: imageFill.fileName || imageFill.assetId,
      copyValue: imageFill.url || imageFill.assetId,
    });
  }
  if (node.type === 'COMPONENT' && node.componentId) {
    otherRows.push({ key: 'componentId', label: 'Component ID', value: node.componentId, copyValue: node.componentId });
  }
  if (node.type === 'INSTANCE') {
    otherRows.push({
      key: 'instanceOf',
      label: 'Instance Of',
      value: mainComponent ? `${mainComponent.name} (${node.componentId})` : (node.componentId || 'Missing Component'),
      copyValue: node.componentId || '',
    });
  }

  return {
    mode: 'single',
    nodeId: node.id,
    nodeType: node.type,
    nodeName: node.name,
    isInstance: node.type === 'INSTANCE',
    layout,
    appearance,
    typography,
    sections: {
      layout: layoutRows,
      appearance: appearanceRows,
      typography: typographyRows,
      other: otherRows,
    },
  };
}

function mergeRowsAcrossNodes(listOfRowArrays) {
  if (listOfRowArrays.length === 0) return [];
  const first = listOfRowArrays[0];
  const merged = [];
  for (const row of first) {
    const matching = listOfRowArrays.map((arr) => arr.find((r) => r.key === row.key));
    if (matching.some((m) => !m)) continue;
    const allEqual = matching.every((m) => m.value === row.value);
    merged.push({
      key: row.key,
      label: row.label,
      value: allEqual ? row.value : MIXED_VALUE,
      copyValue: allEqual ? row.copyValue : '',
      swatch: allEqual ? (row.swatch || null) : null,
      isMixed: !allEqual,
    });
  }
  return merged;
}

/**
 * Extracts read-only inspection data for 0, 1, or N selected nodes on a page.
 * Never fabricates unsupported values and never mutates the Document Engine.
 *
 * @param {object} engine
 * @param {string} documentId
 * @param {string} pageId
 * @param {string[]} selectedNodeIds
 * @param {Map<string, object> | null} [assetMetaMap]
 */
export function extractNodeInspection(engine, documentId, pageId, selectedNodeIds = [], assetMetaMap = null) {
  const page = pageId ? (typeof engine.getReadonlyPage === 'function' ? engine.getReadonlyPage(pageId) : engine.getPage(pageId)) : null;
  const doc = documentId ? (typeof engine.getReadonlyDocument === 'function' ? engine.getReadonlyDocument(documentId) : engine.getDocument(documentId)) : null;

  const ids = Array.isArray(selectedNodeIds) ? selectedNodeIds.filter(Boolean) : [];
  if (ids.length === 0) {
    return {
      mode: 'empty',
      documentId: doc?.id || documentId || null,
      pageId: page?.id || pageId || null,
      pageName: page?.name || 'Page',
      pageBackground: page?.backgroundColor || '#FFFFFF',
      selectionCount: 0,
      sections: {
        layout: [],
        appearance: page?.backgroundColor
          ? [{ key: 'pageBg', label: 'Page Background', value: page.backgroundColor, copyValue: `background-color: ${page.backgroundColor};`, swatch: page.backgroundColor }]
          : [],
        typography: [],
        other: page ? [{ key: 'page', label: 'Active Page', value: page.name, copyValue: page.name }] : [],
      },
    };
  }

  const resolvedNodes = ids
    .map((id) => resolveNodeForDev(engine, id))
    .filter(Boolean);

  if (resolvedNodes.length === 0) {
    return extractNodeInspection(engine, documentId, pageId, [], assetMetaMap);
  }

  if (resolvedNodes.length === 1) {
    const single = buildInspectorRowsForSingle(resolvedNodes[0], engine, assetMetaMap);
    return {
      ...single,
      documentId: doc?.id || documentId || null,
      pageId: page?.id || pageId || null,
      pageName: page?.name || 'Page',
      selectionCount: 1,
    };
  }

  const singles = resolvedNodes.map((res) => buildInspectorRowsForSingle(res, engine, assetMetaMap));
  return {
    mode: 'multi',
    documentId: doc?.id || documentId || null,
    pageId: page?.id || pageId || null,
    pageName: page?.name || 'Page',
    selectionCount: singles.length,
    nodeNames: singles.map((s) => s.nodeName),
    sections: {
      layout: mergeRowsAcrossNodes(singles.map((s) => s.sections.layout)),
      appearance: mergeRowsAcrossNodes(singles.map((s) => s.sections.appearance)),
      typography: singles.every((s) => s.sections.typography.length > 0)
        ? mergeRowsAcrossNodes(singles.map((s) => s.sections.typography))
        : [],
      other: [
        { key: 'selectionCount', label: 'Selected Layers', value: `${singles.length} items`, copyValue: `${singles.length}` },
        ...mergeRowsAcrossNodes(singles.map((s) => s.sections.other)),
      ],
    },
  };
}
