import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  resolveAssetUrl,
  validatePublicWebUrl,
} from '../apps/server/src/services/webToFrame/urlValidator.js';
import {
  detectFontMimeFromMagicBytes,
  detectImageMimeFromMagicBytes,
  isValidAvifBuffer,
  deleteUserAsset,
} from '../apps/server/src/services/assetService.js';
import {
  extractAndStageAssets,
  parseFontFaceRulesFromCss,
} from '../apps/server/src/services/webToFrame/assetExtractor.js';
import {
  clearAllWebToFramePreviewSessions,
  confirmWebToFrameImport,
  createWebToFramePreview,
} from '../apps/server/src/services/webToFrame/importService.js';
import {
  extractRasterDimensionsFromBytes,
  detectClientImageMimeFromBytes,
} from '../packages/editor-core/src/assets/imageImportOperations.js';
import {
  mapCssFontFamily,
  parseCssGridTracks,
} from '../packages/editor-core/src/webToFrame/colorAndStyle.js';
import { reconstructWebToFrameDocument } from '../packages/editor-core/src/webToFrame/layoutReconstructor.js';
import {
  MIXED_RUN_STYLE,
  clearRegisteredCustomFontFamilies,
  computeTextLayout,
  getStyleStateForRange,
  normalizeTextData,
  normalizeTextRuns,
  registerCustomFontFamilies,
  updateTextCharacters,
  updateTextRangeStyle,
  validateTextData,
} from '../packages/text-engine/src/index.js';
import {
  NODE_TYPES,
  createDocumentEngine,
  validateSerializedDocument,
} from '../packages/document-engine/src/index.js';
import { createCanvasEngine } from '../packages/canvas-engine/src/index.js';
import {
  copySelectionToClipboard,
  pasteFromClipboard,
} from '../packages/editor-core/src/clipboard/clipboardOperations.js';
import { createHistoryManager } from '../packages/editor-core/src/history/historyManager.js';
import {
  captureNodePatchSnapshots,
  recordNodePatchIfChanged,
  HISTORY_COMMAND_TYPES,
} from '../packages/editor-core/src/history/index.js';
import { getDatabase } from '../apps/server/src/database/client.js';
import {
  bootstrapAdminClient,
  withIsolatedServer,
} from './helpers/testServer.js';

function makeValidAvifBuffer(width = 320, height = 180) {
  // Minimal valid ISOBMFF container: ftyp(avif/mif1) + meta/iprp/ipco/ispe box
  const ftyp = Buffer.alloc(24);
  ftyp.writeUInt32BE(24, 0);
  ftyp.write('ftyp', 4, 'ascii');
  ftyp.write('avif', 8, 'ascii');
  ftyp.writeUInt32BE(0, 12);
  ftyp.write('mif1', 16, 'ascii');
  ftyp.write('avif', 20, 'ascii');

  const ispe = Buffer.alloc(20);
  ispe.writeUInt32BE(20, 0);
  ispe.write('ispe', 4, 'ascii');
  ispe.writeUInt32BE(0, 8);
  ispe.writeUInt32BE(width, 12);
  ispe.writeUInt32BE(height, 16);

  const ipco = Buffer.alloc(8 + ispe.length);
  ipco.writeUInt32BE(ipco.length, 0);
  ipco.write('ipco', 4, 'ascii');
  ispe.copy(ipco, 8);

  const iprp = Buffer.alloc(8 + ipco.length);
  iprp.writeUInt32BE(iprp.length, 0);
  iprp.write('iprp', 4, 'ascii');
  ipco.copy(iprp, 8);

  const meta = Buffer.alloc(12 + iprp.length);
  meta.writeUInt32BE(meta.length, 0);
  meta.write('meta', 4, 'ascii');
  meta.writeUInt32BE(0, 8);
  iprp.copy(meta, 12);

  return Buffer.concat([ftyp, meta]);
}

function makeFakeWoff2Buffer(seed = 1) {
  const buf = Buffer.alloc(48, seed & 0xff);
  buf.write('wOF2', 0, 'ascii');
  buf.writeUInt32BE(0x00010000, 4);
  buf.writeUInt32BE(buf.length, 8);
  return buf;
}

function makeFakeWoffBuffer() {
  const buf = Buffer.alloc(44, 0x22);
  buf.write('wOFF', 0, 'ascii');
  buf.writeUInt32BE(0x00010000, 4);
  buf.writeUInt32BE(buf.length, 8);
  return buf;
}

function makeFakeOtfBuffer() {
  const buf = Buffer.alloc(32, 0x33);
  buf.write('OTTO', 0, 'ascii');
  buf.writeUInt16BE(12, 4);
  return buf;
}

function makeFakeTtfBuffer() {
  const buf = Buffer.alloc(32, 0x44);
  buf[0] = 0x00;
  buf[1] = 0x01;
  buf[2] = 0x00;
  buf[3] = 0x00;
  buf.writeUInt16BE(10, 4);
  return buf;
}

function makeFakeCanvasContext() {
  const drawCalls = [];
  const state = {
    font: '16px Inter',
    fillStyle: '#FFFFFF',
    strokeStyle: '#000000',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  };
  return {
    drawCalls,
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    rect() {},
    roundRect() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    clip() {},
    translate() {},
    rotate() {},
    scale() {},
    setTransform() {},
    clearRect() {},
    fillRect() {},
    drawImage() {},
    measureText(text) {
      const m = /(\d+(?:\.\d+)?)px/.exec(state.font);
      const sz = m ? parseFloat(m[1]) : 16;
      return { width: String(text || '').length * sz * 0.55 };
    },
    fillText(text, x, y) {
      drawCalls.push({ text, x, y, font: state.font, fillStyle: state.fillStyle, alpha: state.globalAlpha });
    },
  };
}

test('Stage 19.1 Task A: relative URL resolution via URL API & post-resolution SSRF protection', async () => {
  const finalBase = 'https://games.hfplays.com/en/catalog/page.html?ref=home';

  assert.equal(
    resolveAssetUrl('https://cdn.hfplays.com/hero.avif', finalBase).url,
    'https://cdn.hfplays.com/hero.avif',
  );
  assert.equal(
    resolveAssetUrl('/games/gta-6-pc-port/gta-6-pc-port-hero?v=abc', finalBase).url,
    'https://games.hfplays.com/games/gta-6-pc-port/gta-6-pc-port-hero?v=abc',
  );
  assert.equal(
    resolveAssetUrl('images/cover.webp', finalBase).url,
    'https://games.hfplays.com/en/catalog/images/cover.webp',
  );
  assert.equal(
    resolveAssetUrl('../shared/logo.png', finalBase).url,
    'https://games.hfplays.com/en/shared/logo.png',
  );
  assert.equal(
    resolveAssetUrl('//cdn.example.com/a.avif?w=800', finalBase).url,
    'https://cdn.example.com/a.avif?w=800',
  );
  assert.equal(
    resolveAssetUrl('/assets/café image.webp', finalBase).url,
    'https://games.hfplays.com/assets/caf%C3%A9%20image.webp',
  );
  assert.equal(resolveAssetUrl('data:image/png;base64,iVBORw==', finalBase).isDataUri, true);

  // Invalid / dangerous schemes must stay rejected
  assert.equal(resolveAssetUrl('', finalBase).ok, false);
  assert.equal(resolveAssetUrl('#section', finalBase).ok, false);
  assert.equal(resolveAssetUrl('javascript:alert(1)', finalBase).ok, false);
  assert.equal(resolveAssetUrl('file:///etc/passwd', finalBase).ok, false);
  assert.equal(resolveAssetUrl('vbscript:msgbox(1)', finalBase).ok, false);
  assert.equal(resolveAssetUrl('blob:https://example.com/123', finalBase).ok, false);

  // Post-resolution SSRF must still block private / loopback / metadata targets
  const ssrfTarget = resolveAssetUrl('//169.254.169.254/latest/meta-data/', finalBase);
  assert.equal(ssrfTarget.ok, true);
  await assert.rejects(
    () => validatePublicWebUrl(ssrfTarget.url, { allowLocalTestUrls: false }),
    (err) => err?.code === 'SSRF_BLOCKED_IP',
  );

  const loopback = resolveAssetUrl('http://127.0.0.1/secret.png', finalBase);
  await assert.rejects(
    () => validatePublicWebUrl(loopback.url, { allowLocalTestUrls: false }),
    (err) => err?.code === 'SSRF_BLOCKED_IP',
  );
});

test('Stage 19.1 Task B: strict AVIF ISOBMFF magic-byte validation, spoofing rejection & ispe dimension parsing', () => {
  const validAvif = makeValidAvifBuffer(1920, 1080);
  assert.equal(isValidAvifBuffer(validAvif), true);
  assert.equal(detectImageMimeFromMagicBytes(validAvif), 'image/avif');
  assert.equal(detectClientImageMimeFromBytes(new Uint8Array(validAvif)), 'image/avif');
  assert.deepEqual(
    extractRasterDimensionsFromBytes(new Uint8Array(validAvif), 'image/avif'),
    { width: 1920, height: 1080 },
  );

  // Non-AVIF ISOBMFF (e.g. mp4 isom) must be rejected
  const fakeMp4 = Buffer.alloc(24);
  fakeMp4.writeUInt32BE(24, 0);
  fakeMp4.write('ftyp', 4, 'ascii');
  fakeMp4.write('isom', 8, 'ascii');
  fakeMp4.write('mp42', 16, 'ascii');
  assert.equal(isValidAvifBuffer(fakeMp4), false);
  assert.equal(detectImageMimeFromMagicBytes(fakeMp4), null);

  // Plain HTML/text claiming image/avif must be rejected
  const spoofedHtml = Buffer.from('<html>not an image</html>', 'utf8');
  assert.equal(isValidAvifBuffer(spoofedHtml), false);
  assert.equal(detectImageMimeFromMagicBytes(spoofedHtml), null);

  // Truncated buffer must be rejected safely
  assert.equal(isValidAvifBuffer(validAvif.subarray(0, 10)), false);
});

test('Stage 19.1 Task C: custom font magic bytes, CSS @font-face parsing, mapping & fallback honesty', () => {
  assert.equal(detectFontMimeFromMagicBytes(makeFakeWoff2Buffer()), 'font/woff2');
  assert.equal(detectFontMimeFromMagicBytes(makeFakeWoffBuffer()), 'font/woff');
  assert.equal(detectFontMimeFromMagicBytes(makeFakeOtfBuffer()), 'font/otf');
  assert.equal(detectFontMimeFromMagicBytes(makeFakeTtfBuffer()), 'font/ttf');
  assert.equal(detectFontMimeFromMagicBytes(Buffer.from('not a font')), null);
  assert.equal(detectFontMimeFromMagicBytes(Buffer.alloc(0)), null);

  const css = `
    @font-face {
      font-family: 'Space Grotesk';
      font-style: normal;
      font-weight: 700;
      src: url('/fonts/space-grotesk-700.woff2') format('woff2');
    }
    @font-face {
      font-family: 'Bad;Injection';
      src: url('/fonts/evil.woff2') format('woff2');
    }
  `;
  const faces = parseFontFaceRulesFromCss(css, 'https://example.com/styles/app.css');
  assert.equal(faces.length, 1);
  assert.equal(faces[0].family, 'Space Grotesk');
  assert.equal(faces[0].weight, '700');
  assert.equal(faces[0].sources[0].url, 'https://example.com/fonts/space-grotesk-700.woff2');

  // Imported custom font preserved without fallback warning
  const imported = mapCssFontFamily('"Space Grotesk", Inter, sans-serif', ['Space Grotesk']);
  assert.equal(imported.fontFamily, 'Space Grotesk');
  assert.equal(imported.isCustomFont, true);
  assert.equal(imported.approximated, false);

  // Unimported custom font falls back honestly
  const fallback = mapCssFontFamily('"Unimported Brand", Inter, sans-serif', []);
  assert.equal(fallback.fontFamily, 'Inter');
  assert.equal(fallback.isCustomFont, false);
  assert.equal(fallback.approximated, true);

  clearRegisteredCustomFontFamilies();
  registerCustomFontFamilies(['Space Grotesk']);
  const td = normalizeTextData({ characters: 'Hello', fontFamily: 'Space Grotesk', isCustomFont: true });
  assert.equal(td.fontFamily, 'Space Grotesk');
  assert.equal(td.isCustomFont, true);
  assert.equal(validateTextData(td).valid, true);
});

test('Stage 19.1 Task D: native rich text runs, editing, partial selection, Undo/Redo, clipboard, CanvasEngine & legacy compat', () => {
  registerCustomFontFamilies(['Space Grotesk']);
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ id: 'doc_rt', name: 'Rich Text Doc', metadata: { customFonts: [{ family: 'Space Grotesk', assetId: 'ast_f1', weight: '500 700', style: 'normal' }] } });
  const page = engine.createPage(doc.id, { id: 'page_rt', name: 'Page 1' });

  const rtNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Brand',
    position: { x: 20, y: 20 },
    size: { width: 220, height: 40 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    text: normalizeTextData({
      characters: 'HF GAMES',
      fontFamily: 'Space Grotesk',
      isCustomFont: true,
      fontSize: 24,
      fontWeight: 700,
      runs: [
        { start: 3, end: 8, color: '#E58A45', fontFamily: 'Inter', fontWeight: 500, textDecoration: 'underline' },
      ],
    }, { allowCustomFont: true }),
  });

  // Mixed state across entire text vs uniform inside one run
  const wholeState = getStyleStateForRange(rtNode.text, 0, 8);
  assert.equal(wholeState.color, MIXED_RUN_STYLE);
  assert.equal(wholeState.fontFamily, MIXED_RUN_STYLE);
  assert.equal(wholeState.fontWeight, MIXED_RUN_STYLE);
  assert.equal(wholeState.textDecoration, MIXED_RUN_STYLE);

  const subState = getStyleStateForRange(rtNode.text, 3, 8);
  assert.equal(subState.color, '#E58A45');
  assert.equal(subState.fontFamily, 'Inter');

  // Layout splits line into distinct styled segments
  const layout = computeTextLayout(rtNode, rtNode.size);
  assert.equal(layout.lines.length, 1);
  assert.equal(layout.lines[0].segments.length, 2);
  assert.equal(layout.lines[0].segments[0].text, 'HF ');
  assert.equal(layout.lines[0].segments[1].text, 'GAMES');
  assert.equal(layout.lines[0].segments[1].style.color, '#E58A45');

  // CanvasEngine renders multi-segment rich text with distinct colors & fonts
  const ctx = makeFakeCanvasContext();
  const canvasEngine = createCanvasEngine({
    ctx,
    canvas: { width: 400, height: 200 },
    documentEngine: engine,
    documentId: doc.id,
    camera: { x: 0, y: 0, zoom: 1 },
    viewport: { width: 400, height: 200, dpr: 1 },
    grid: { enabled: false },
    autoStart: false,
  });
  canvasEngine.renderNow();
  const textCalls = ctx.drawCalls.filter((c) => c.text === 'HF ' || c.text === 'GAMES');
  assert.equal(textCalls.length, 2);
  assert.match(textCalls[0].font, /Space Grotesk/);
  assert.match(textCalls[1].font, /Inter/);
  assert.notEqual(textCalls[0].fillStyle, textCalls[1].fillStyle);

  // Edit characters without flattening runs
  const edited = updateTextCharacters(engine, rtNode.id, 'HFX GAMES');
  assert.equal(edited.text.characters, 'HFX GAMES');
  assert.equal(edited.text.runs.length, 1);
  assert.equal(edited.text.runs[0].start, 4);
  assert.equal(edited.text.runs[0].end, 9);
  assert.equal(edited.text.runs[0].color, '#E58A45');

  // Partial range style edit + Undo/Redo
  const history = createHistoryManager();
  const before = captureNodePatchSnapshots(engine, [rtNode.id], ['name', 'size', 'text', 'metadata']);
  updateTextRangeStyle(engine, rtNode.id, 0, 3, { fontStyle: 'italic', color: '#38BDF8' });
  const after = captureNodePatchSnapshots(engine, [rtNode.id], ['name', 'size', 'text', 'metadata']);
  recordNodePatchIfChanged({
    historyManager: history,
    documentEngine: engine,
    type: HISTORY_COMMAND_TYPES.TEXT_EDIT,
    description: 'Style range',
    before,
    after,
    selectionBefore: [rtNode.id],
    selectionAfter: [rtNode.id],
  });
  assert.equal(getStyleStateForRange(engine.getNode(rtNode.id).text, 0, 3).color, '#38BDF8');
  assert.equal(getStyleStateForRange(engine.getNode(rtNode.id).text, 4, 9).color, '#E58A45');
  history.undo();
  assert.equal(getStyleStateForRange(engine.getNode(rtNode.id).text, 0, 3).color, '#FFFFFF');
  history.redo();
  assert.equal(getStyleStateForRange(engine.getNode(rtNode.id).text, 0, 3).color, '#38BDF8');

  // Clipboard copy/paste preserves rich text runs
  const copied = copySelectionToClipboard({ documentEngine: engine, nodeIds: [rtNode.id] });
  assert.equal(copied.copied, true);
  const pasted = pasteFromClipboard({
    documentEngine: engine,
    documentId: doc.id,
    targetPageId: page.id,
    clipboardPayload: copied.payload,
  });
  const pastedIds = pasted.createdRootIds || pasted.pastedIds || pasted.rootNodeIds || pasted.nodeIds || [];
  assert.equal(pastedIds.length, 1);
  const pastedNode = engine.getNode(pastedIds[0]);
  assert.equal(pastedNode.text.runs.length, engine.getNode(rtNode.id).text.runs.length);
  assert.equal(pastedNode.text.fontFamily, 'Space Grotesk');

  // Legacy text node (no runs) stays 100% compatible
  const legacy = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Legacy',
    position: { x: 20, y: 100 },
    size: { width: 120, height: 24 },
    text: { characters: 'Plain text', fontFamily: 'Inter', fontSize: 16 },
  });
  assert.equal(legacy.text.runs, undefined);

  // Serialize -> validate -> reopen round-trip
  const serialized = engine.serializeDocument(doc.id);
  const check = validateSerializedDocument(serialized);
  assert.equal(check.valid, true, check.errors.join('; '));
  const reopenedEngine = createDocumentEngine();
  reopenedEngine.deserializeDocument(check.snapshot);
  const reopenedNode = reopenedEngine.getNode(rtNode.id);
  assert.equal(reopenedNode.text.fontFamily, 'Space Grotesk');
  assert.equal(reopenedNode.text.runs.length, 2);
});

test('Stage 19.1 Task E & F: Grid/Sticky/Fixed/Filter reconstruction, rich text node & deduplicated diagnostics', () => {
  assert.deepEqual(parseCssGridTracks('repeat(3, 1fr) 200px minmax(100px, 1fr)').count, 3);

  const capture = {
    viewport: { id: 'desktop', label: 'Desktop (1440×900)', width: 1440, height: 900 },
    pageTitle: 'Stage 19.1 Fixture',
    finalUrl: 'https://example.com/',
    pageBackgroundColor: 'rgb(15, 23, 42)',
    documentHeight: 900,
    nodes: [
      {
        captureId: 'c_1',
        parentCaptureId: '__ROOT__',
        tag: 'HEADER',
        className: 'nav',
        rect: { x: 0, y: 0, width: 1440, height: 64 },
        styles: {
          display: 'grid',
          position: 'sticky',
          top: '0px',
          gridTemplateColumns: '1fr 1fr 1fr',
          gridTemplateRows: '64px',
          gap: '16px',
          rowGap: '16px',
          columnGap: '16px',
          backdropFilter: 'blur(12px)',
          hasUnsupportedFilter: true,
          hasUnsupportedAnimation: true,
          animationName: 'fadeIn',
          opacity: '1',
        },
        textRuns: [],
      },
      {
        captureId: 'c_2',
        parentCaptureId: 'c_1',
        tag: 'A',
        className: 'brand',
        rect: { x: 24, y: 20, width: 140, height: 24 },
        styles: {
          display: 'block',
          color: 'rgb(255, 255, 255)',
          fontFamily: '"Space Grotesk", sans-serif',
          fontSize: '20px',
          fontWeight: '700',
          opacity: '1',
        },
        textRuns: [],
        richText: {
          text: 'HF GAMES',
          rect: { x: 24, y: 20, width: 140, height: 24 },
          segments: [
            { start: 0, end: 3, styles: { color: 'rgb(255, 255, 255)', fontFamily: '"Space Grotesk", sans-serif', fontSize: '20px', fontWeight: '700' } },
            { start: 3, end: 8, styles: { color: 'rgb(229, 138, 69)', fontFamily: '"Space Grotesk", sans-serif', fontSize: '20px', fontWeight: '700' } },
          ],
        },
      },
      {
        captureId: 'c_3',
        parentCaptureId: '__ROOT__',
        tag: 'IMG',
        imageUrl: 'https://example.com/missing.avif',
        rect: { x: 0, y: 80, width: 320, height: 180 },
        styles: { opacity: '1' },
        textRuns: [],
      },
    ],
  };

  const recon = reconstructWebToFrameDocument({
    title: 'Fixture',
    sourceUrl: 'https://example.com/',
    desktopCapture: capture,
    assetIdByUrl: new Map(),
    assetDiagnostics: [{
      category: 'failedExtraction',
      code: 'UPSTREAM_HTTP_ERROR',
      message: 'Failed to fetch asset "https://example.com/missing.avif"',
      assetUrl: 'https://example.com/missing.avif',
    }],
    importedFontFamilies: ['Space Grotesk'],
    failedAssetUrls: new Set(['https://example.com/missing.avif']),
  });

  const navNode = recon.serializedSnapshot.nodes.find((n) => n.name === 'header.nav');
  assert.ok(navNode);
  assert.equal(navNode.metadata.layout.layoutMode, 'GRID');
  assert.equal(navNode.metadata.layout.gridColumnCount, 3);
  assert.equal(navNode.metadata.layout.pinning.mode, 'sticky');
  assert.equal(navNode.metadata.layout.pinning.top, '0px');
  assert.match(navNode.metadata.layout.sourceBackdropFilter, /blur/);

  // Single native rich text node created with Space Grotesk & orange accent run
  assert.equal(recon.totals.richTextCount, 1);
  const brandNode = recon.serializedSnapshot.nodes.find((n) => n.type === NODE_TYPES.TEXT && n.name === 'HF GAMES');
  assert.ok(brandNode);
  assert.equal(brandNode.text.fontFamily, 'Space Grotesk');
  assert.equal(brandNode.text.runs.length, 1);
  assert.equal(brandNode.text.runs[0].color, '#E58A45');

  // Already-reported failed URL must NOT be double-reported with IMAGE_ASSET_UNAVAILABLE
  assert.equal(recon.diagnostics.filter((d) => d.code === 'IMAGE_ASSET_UNAVAILABLE').length, 0);
  assert.equal(recon.diagnostics.filter((d) => d.code === 'FONT_FALLBACK').length, 0);
});

test('Stage 19.1 end-to-end local Chromium: relative AVIF, variable WOFF2 dedup, persistence, reopen & in-use font delete protection', async () => {
  const avifBytes = makeValidAvifBuffer(640, 360);
  const woff2Bytes = makeFakeWoff2Buffer(7);
  const server = http.createServer((req, res) => {
    if (req.url === '/app/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><link rel="stylesheet" href="/css/fonts.css"></head>
        <body style="margin:0;background:#111;color:#fff;font-family:'Demo Grotesk',sans-serif;">
          <h1><span style="color:#fff">HF </span><span style="color:#E58A45">STAGE</span></h1>
          <img src="/img/banner" width="320" height="180" alt="Banner">
        </body></html>`);
      return;
    }
    if (req.url === '/css/fonts.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' });
      res.end(`
        @font-face { font-family: 'Demo Grotesk'; font-weight: 400; font-style: normal; src: url('/fonts/demo.woff2') format('woff2'); }
        @font-face { font-family: 'Demo Grotesk'; font-weight: 700; font-style: normal; src: url('/fonts/demo.woff2') format('woff2'); }
      `);
      return;
    }
    if (req.url === '/img/banner') {
      res.writeHead(200, { 'Content-Type': 'image/avif' });
      res.end(avifBytes);
      return;
    }
    if (req.url === '/fonts/demo.woff2') {
      res.writeHead(200, { 'Content-Type': 'font/woff2' });
      res.end(woff2Bytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/app/index.html`;

  try {
    await withIsolatedServer(async ({ baseUrl: appUrl }) => {
      await bootstrapAdminClient(appUrl);
      const { sqlite } = getDatabase();
      const user = sqlite.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get();
      assert.ok(user?.id);
      const userId = user.id;

      const preview = await createWebToFramePreview({
        userId,
        url: baseUrl,
        viewports: ['desktop'],
        allowLocalTestUrls: true,
      });

      // Relative AVIF resolved, validated, and given .avif extension
      assert.equal(preview.assets.length, 1);
      assert.equal(preview.assets[0].mimeType, 'image/avif');
      assert.match(preview.assets[0].fileName, /banner\.avif$/i);

      // Variable WOFF2 font deduplicated across 400 & 700 -> single binary with merged weight range "400 700"
      assert.equal(preview.fonts.length, 1);
      assert.equal(preview.fonts[0].family, 'Demo Grotesk');
      assert.equal(preview.fonts[0].weight, '400 700');
      assert.equal(preview.fonts[0].mimeType, 'font/woff2');

      // Rich text reconstructed as 1 editable TEXT node
      assert.ok(preview.totals.richTextCount >= 1);

      // Zero false URL format errors
      assert.equal(preview.diagnostics.filter((d) => /Invalid URL format/i.test(d.message)).length, 0);

      // Persist atomically into isolated SQLite DB
      const imported = confirmWebToFrameImport({
        userId,
        previewId: preview.previewId,
        mode: 'new-document',
        title: 'Stage 19.1 Verified',
      });
      assert.equal(imported.mode, 'new-document');
      assert.equal(imported.assetCount, 2); // 1 AVIF + 1 WOFF2

      const docRow = sqlite.prepare('SELECT metadata_json FROM documents WHERE id = ?').get(imported.project.id);
      const meta = JSON.parse(docRow.metadata_json);
      assert.equal(meta.customFonts.length, 1);
      const fontAssetId = meta.customFonts[0].assetId;

      // In-use custom font asset must be protected against deletion
      assert.throws(
        () => deleteUserAsset({ userId, assetId: fontAssetId }),
        (err) => err?.status === 409 && err?.code === 'ASSET_IN_USE',
      );
    });
  } finally {
    clearAllWebToFramePreviewSessions();
    server.close();
  }
});
