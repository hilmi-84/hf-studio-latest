import { sanitizeExportFileName } from '../export/exportOperations.js';
import { escapeHtml } from './devCodeGenerators.js';
import { generateCssCode, generateEjsCode, generateHtmlCode } from './devCodeGenerators.js';
import { extractDesignTokens, formatTokensCss } from './devTokens.js';
import { buildZipArchive } from './zipBuilder.js';
import { isSafeCustomFontFamily } from '../../../text-engine/src/index.js';

export const HANDOFF_FORMAT_VERSION = '1.0.0';

const FONT_MIME_EXT_MAP = {
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
};

const FONT_FORMAT_CSS_MAP = {
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'truetype',
  'font/otf': 'opentype',
};

function collectDocumentFontEntries(doc, assetsList = [], includedAssetIds = null) {
  const rawFonts = Array.isArray(doc?.metadata?.customFonts) ? doc.metadata.customFonts : [];
  if (rawFonts.length === 0) return [];
  const assetById = new Map((assetsList || []).map((a) => [a.id, a]));
  const usedPaths = new Set();
  const entries = [];

  for (const font of rawFonts) {
    const family = typeof font?.family === 'string' ? font.family.trim() : '';
    const assetId = typeof font?.assetId === 'string' ? font.assetId.trim() : '';
    if (!family || !assetId || !isSafeCustomFontFamily(family)) continue;
    const meta = assetById.get(assetId) || null;
    const mimeType = String(font.mimeType || meta?.mimeType || 'font/woff2').toLowerCase();
    const ext = FONT_MIME_EXT_MAP[mimeType] || 'woff2';
    const rawName = String(font.fileName || meta?.fileName || family).replace(/\.[^.]+$/, '');
    const safeName = sanitizeExportFileName(rawName || family, { extension: ext });
    let bundlePath = `fonts/${safeName}`;
    if (usedPaths.has(bundlePath)) {
      bundlePath = `fonts/${sanitizeExportFileName(`${rawName || family}_${assetId}`, { extension: ext })}`;
    }
    usedPaths.add(bundlePath);
    const weight = String(font.weight || '400').trim() || '400';
    const style = font.style === 'italic' ? 'italic' : 'normal';
    const cssFormat = FONT_FORMAT_CSS_MAP[mimeType] || 'woff2';
    const bundled = includedAssetIds ? includedAssetIds.has(assetId) : true;
    const sourceUrl = bundled ? `./${bundlePath}` : `/api/assets/${encodeURIComponent(assetId)}`;
    entries.push({
      assetId,
      family,
      weight,
      style,
      mimeType,
      cssFormat,
      unicodeRange: typeof font.unicodeRange === 'string' ? font.unicodeRange.trim() : '',
      fileName: font.fileName || meta?.fileName || safeName,
      byteSize: Number.isFinite(Number(meta?.byteSize ?? font.byteSize)) ? Number(meta?.byteSize ?? font.byteSize) : null,
      bundlePath,
      sourceUrl,
      bundled,
    });
  }

  return entries;
}

function buildFontFaceCss(fontEntries = []) {
  if (!Array.isArray(fontEntries) || fontEntries.length === 0) return '';
  const blocks = fontEntries.map((font) => {
    const safeFamily = font.family.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const lines = [
      '@font-face {',
      `  font-family: "${safeFamily}";`,
      `  src: url("${font.sourceUrl}") format("${font.cssFormat}");`,
      `  font-weight: ${font.weight};`,
      `  font-style: ${font.style};`,
      '  font-display: swap;',
    ];
    if (font.unicodeRange) {
      lines.push(`  unicode-range: ${font.unicodeRange};`);
    }
    lines.push('}');
    return lines.join('\n');
  });
  return `/* Custom Document Fonts */\n${blocks.join('\n\n')}\n\n`;
}

function collectReferencedAssetEntries(engine, documentId, pageId, nodeIds, assetsList = []) {
  const assetById = new Map((assetsList || []).map((a) => [a.id, a]));
  const doc = documentId
    ? (typeof engine.getReadonlyDocument === 'function' ? engine.getReadonlyDocument(documentId) : engine.getDocument(documentId))
    : null;
  const targetPageIds = pageId ? [pageId] : (doc?.pageIds || []);
  const referenced = new Map();
  const usedBundlePaths = new Set();

  const inspectFills = (node) => {
    if (!node || !Array.isArray(node.fills)) return;
    for (const fill of node.fills) {
      if (fill?.type === 'IMAGE' && fill.assetId && !referenced.has(fill.assetId)) {
        const meta = assetById.get(fill.assetId) || null;
        const rawFileName = String(meta?.fileName || '').trim();
        const extMatch = /\.([a-z0-9]{1,8})$/i.exec(rawFileName);
        const mimeExtMap = {
          'image/png': 'png',
          'image/jpeg': 'jpg',
          'image/webp': 'webp',
          'image/avif': 'avif',
          'image/gif': 'gif',
          'image/svg+xml': 'svg',
        };
        const ext = (extMatch?.[1] || mimeExtMap[String(meta?.mimeType || '').toLowerCase()] || 'png').toLowerCase();
        const rawBase = extMatch ? rawFileName.slice(0, -extMatch[0].length) : (rawFileName || fill.assetId || 'asset');
        const safeName = sanitizeExportFileName(rawBase || 'asset', { extension: ext });
        let bundlePath = `assets/${safeName}`;
        if (usedBundlePaths.has(bundlePath)) {
          bundlePath = `assets/${sanitizeExportFileName(`${rawBase || 'asset'}_${fill.assetId}`, { extension: ext })}`;
        }
        usedBundlePaths.add(bundlePath);
        referenced.set(fill.assetId, {
          assetId: fill.assetId,
          fileName: meta?.fileName || safeName,
          mimeType: meta?.mimeType || null,
          byteSize: Number.isFinite(Number(meta?.byteSize)) ? Number(meta.byteSize) : null,
          width: Number.isFinite(Number(meta?.width)) ? Number(meta.width) : null,
          height: Number.isFinite(Number(meta?.height)) ? Number(meta.height) : null,
          bundlePath,
          sourceUrl: meta?.url || `/api/assets/${encodeURIComponent(fill.assetId)}`,
        });
      }
    }
  };

  const visitId = (nodeId) => {
    const node = typeof engine.getReadonlyNode === 'function' ? engine.getReadonlyNode(nodeId) : engine.getNode(nodeId);
    if (!node) return;
    inspectFills(node);
    if (node.type === 'INSTANCE') {
      const tree = engine.resolveInstanceTreeReadonly?.(node.id);
      const walkV = (branch) => {
        if (!branch?.node) return;
        inspectFills(branch.node);
        for (const ch of branch.children || []) walkV(ch);
      };
      for (const ch of tree?.children || []) walkV(ch);
      return;
    }
    for (const cid of node.childIds || []) visitId(cid);
  };

  if (Array.isArray(nodeIds) && nodeIds.length > 0) {
    for (const id of nodeIds) visitId(id);
  } else {
    for (const pid of targetPageIds) {
      const page = typeof engine.getReadonlyPage === 'function' ? engine.getReadonlyPage(pid) : engine.getPage(pid);
      for (const rid of page?.rootNodeIds || []) visitId(rid);
    }
  }

  return Array.from(referenced.values());
}

/**
 * Builds a complete deterministic Design Handoff bundle (tokens.css, styles.css, index.html,
 * index.ejs, manifest.json, REPORT.md, and optional asset binaries) ready for ZIP packaging.
 * Strictly avoids private user/session metadata and server filesystem paths.
 */
export function buildHandoffBundle(engine, documentId, options = {}) {
  const doc = documentId
    ? (typeof engine.getReadonlyDocument === 'function' ? engine.getReadonlyDocument(documentId) : engine.getDocument(documentId))
    : null;
  if (!doc) {
    throw new Error('Cannot build handoff bundle without a valid document.');
  }

  const pageId = options.pageId || doc.activePageId || doc.pageIds?.[0] || null;
  const page = pageId
    ? (typeof engine.getReadonlyPage === 'function' ? engine.getReadonlyPage(pageId) : engine.getPage(pageId))
    : null;
  const nodeIds = Array.isArray(options.nodeIds) ? options.nodeIds.filter(Boolean) : [];
  const docTitle = String(options.projectTitle || doc.name || 'Untitled');

  const assets = collectReferencedAssetEntries(engine, documentId, pageId, nodeIds, options.assets || []);
  const customFonts = collectDocumentFontEntries(doc, options.assets || [], options.includedAssetIds || null);
  const fontFaceCss = buildFontFaceCss(customFonts);
  const bundlePathByAssetId = new Map(assets.map((a) => [a.assetId, a.bundlePath]));

  const assetUrlResolver = (assetId) => bundlePathByAssetId.get(assetId) || `/api/assets/${encodeURIComponent(assetId)}`;

  const tokens = extractDesignTokens(engine, documentId, { pageId, nodeIds });
  const tokensCss = formatTokensCss(tokens);
  const cssResult = generateCssCode(engine, documentId, { pageId, nodeIds, useTokens: true });
  const combinedCss = fontFaceCss ? `${fontFaceCss}${cssResult.code}` : cssResult.code;
  const htmlBody = generateHtmlCode(engine, documentId, {
    pageId,
    nodeIds,
    classNameByNodeId: cssResult.classNameByNodeId,
    assetUrlResolver,
  });
  const ejsResult = generateEjsCode(engine, documentId, {
    pageId,
    nodeIds,
    classNameByNodeId: cssResult.classNameByNodeId,
    assetUrlResolver,
  });

  const fullHtml = [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `    <title>${escapeHtml(docTitle)} — HF Frame Design Handoff</title>`,
    '    <link rel="stylesheet" href="./tokens.css" />',
    '    <link rel="stylesheet" href="./styles.css" />',
    '  </head>',
    '  <body>',
    ...htmlBody.code.trimEnd().split('\n').map((line) => `    ${line}`),
    '  </body>',
    '</html>',
    '',
  ].join('\n');

  const exportedAt = options.exportedAt || new Date().toISOString();

  const report = {
    supported: [
      'Geometry (x, y, width, height, rotation) and hierarchy',
      'Fills (solid, linear/radial gradient, image fills)',
      'Borders/strokes, border radius, opacity, and box-shadow effects',
      'Typography styles (font family, size, weight, line-height, letter-spacing, align, color)',
      'Design tokens extracted as CSS custom properties in tokens.css',
      'Component instances resolved read-only with active overrides',
    ],
    approximated: [
      ...cssResult.limitations,
      'Freeform overlapping layers use explicit CSS positioning unless container metadata specifies flex direction.',
    ],
    unsupported: [
      'Interactive prototype noodles and runtime transition animations are omitted from static CSS/HTML exports.',
      'Responsive breakpoint media queries are inferred only for preview simulation when no constraints exist.',
    ],
    nodeCount: cssResult.nodeCount,
    tokenCount: tokens.allTokens.length,
    assetCount: assets.length,
    fontCount: customFonts.length,
  };

  const reportMd = [
    `# Design Handoff Report — ${docTitle}`,
    '',
    `- Page: ${page?.name || 'All'}`,
    `- Nodes exported: ${report.nodeCount}`,
    `- Design tokens: ${report.tokenCount}`,
    `- Referenced assets: ${report.assetCount}`,
    '',
    '## Supported Properties',
    ...report.supported.map((line) => `- ${line}`),
    '',
    '## Approximations & Notes',
    ...report.approximated.map((line) => `- ${line}`),
    '',
    '## Not Included in Static Export',
    ...report.unsupported.map((line) => `- ${line}`),
    '',
  ].join('\n');

  const manifestFiles = [
    'tokens.css',
    'styles.css',
    'index.html',
    'index.ejs',
    'REPORT.md',
    'manifest.json',
    ...assets.filter((a) => options.includedAssetIds ? options.includedAssetIds.has(a.assetId) : true).map((a) => a.bundlePath),
    ...customFonts.filter((f) => f.bundled).map((f) => f.bundlePath),
  ];

  const manifest = {
    formatVersion: HANDOFF_FORMAT_VERSION,
    generator: 'HF Frame Developer Mode',
    documentId: doc.id,
    documentName: docTitle,
    pageId: page?.id || pageId,
    pageName: page?.name || null,
    scope: nodeIds.length > 0 ? 'selection' : 'page',
    exportedAt,
    files: manifestFiles,
    tokensSummary: {
      colors: tokens.colors.length,
      fontFamilies: tokens.fontFamilies.length,
      fontSizes: tokens.fontSizes.length,
      fontWeights: tokens.fontWeights.length,
      radii: tokens.radii.length,
      spacing: tokens.spacing.length,
      shadows: tokens.shadows.length,
    },
    assets: assets.map((a) => ({
      id: a.assetId,
      fileName: a.fileName,
      mimeType: a.mimeType,
      byteSize: a.byteSize,
      width: a.width,
      height: a.height,
      bundlePath: a.bundlePath,
    })),
    fonts: customFonts.map((f) => ({
      assetId: f.assetId,
      family: f.family,
      weight: f.weight,
      style: f.style,
      mimeType: f.mimeType,
      bundlePath: f.bundlePath,
      bundled: f.bundled,
    })),
    report,
  };

  const files = [
    { name: 'tokens.css', data: tokensCss },
    { name: 'styles.css', data: combinedCss },
    { name: 'index.html', data: fullHtml },
    { name: 'index.ejs', data: ejsResult.code },
    { name: 'REPORT.md', data: reportMd },
    { name: 'manifest.json', data: `${JSON.stringify(manifest, null, 2)}\n` },
  ];

  return {
    files,
    manifest,
    report,
    tokens,
    tokensCss,
    css: combinedCss,
    html: fullHtml,
    htmlFragment: htmlBody.code,
    ejs: ejsResult.code,
    assets,
    fonts: customFonts,
  };
}

/**
 * Packages a handoff bundle + resolved asset binary map into a valid CRC-32 ZIP Uint8Array.
 */
export function packageHandoffBundleAsZip(bundle, assetBinariesMap = null, options = {}) {
  const entries = bundle.files.map((f) => ({ name: f.name, data: f.data }));
  const seen = new Set(entries.map((e) => e.name));

  if (assetBinariesMap && typeof assetBinariesMap.get === 'function') {
    for (const asset of bundle.assets || []) {
      const bin = assetBinariesMap.get(asset.assetId);
      if (bin && !seen.has(asset.bundlePath)) {
        seen.add(asset.bundlePath);
        entries.push({ name: asset.bundlePath, data: bin });
      }
    }
    for (const font of bundle.fonts || []) {
      const bin = assetBinariesMap.get(font.assetId);
      if (bin && !seen.has(font.bundlePath)) {
        seen.add(font.bundlePath);
        entries.push({ name: font.bundlePath, data: bin });
      }
    }
  }

  return buildZipArchive(entries, { modifiedAt: options.modifiedAt });
}
