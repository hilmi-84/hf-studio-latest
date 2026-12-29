import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  mapCssFontFamily,
  parseCssColor,
  parseCssLinearGradient,
  parseCssLinearGradients,
} from '../packages/editor-core/src/webToFrame/colorAndStyle.js';
import { reconstructWebToFrameDocument } from '../packages/editor-core/src/webToFrame/layoutReconstructor.js';
import {
  buildHandoffBundle,
  packageHandoffBundleAsZip,
} from '../packages/editor-core/src/dev/devHandoffPackage.js';
import {
  GENERIC_CSS_FONT_FAMILIES,
  MIXED_RUN_STYLE,
  adjustTextRunsForEdit,
  computeTextLayout,
  getStyleStateForRange,
  normalizeTextData,
  registerCustomFontFamilies,
  updateTextCharacters,
  updateTextRangeStyle,
} from '../packages/text-engine/src/index.js';
import { NODE_TYPES, createDocumentEngine } from '../packages/document-engine/src/index.js';
import { renderFrameShape, renderTextNode } from '../packages/canvas-engine/src/shapeRenderer.js';
import { createHistoryManager } from '../packages/editor-core/src/history/historyManager.js';
import {
  HISTORY_COMMAND_TYPES,
  captureNodePatchSnapshots,
  recordNodePatchIfChanged,
} from '../packages/editor-core/src/history/index.js';
import { createTextEditor } from '../apps/web/public/js/editor/textEditor.js';
import { createEventBus } from '../apps/web/public/js/core/eventBus.js';

function makeMinimalFontBuffer(magic, totalLen = 64) {
  const buf = Buffer.alloc(totalLen, 0x11);
  magic.copy(buf, 0);
  if (totalLen >= 16) {
    buf.writeUInt16BE(12, 4);
    buf.writeUInt32BE(totalLen, 8);
  }
  return buf;
}

const SAMPLE_WOFF2 = makeMinimalFontBuffer(Buffer.from('wOF2', 'ascii'), 72);
const SAMPLE_WOFF2_ALT = makeMinimalFontBuffer(Buffer.from('wOF2', 'ascii'), 80);
const SAMPLE_WOFF = makeMinimalFontBuffer(Buffer.from('wOFF', 'ascii'), 76);
const SAMPLE_TTF = makeMinimalFontBuffer(Buffer.from([0x00, 0x01, 0x00, 0x00]), 72);
const SAMPLE_OTF = makeMinimalFontBuffer(Buffer.from('OTTO', 'ascii'), 72);

function makeMockCanvasCtx() {
  const calls = [];
  const state = { fillStyle: '', strokeStyle: '', font: '', textAlign: 'left', textBaseline: 'alphabetic', lineWidth: 1, filter: 'none' };
  const ctx = {
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get filter() { return state.filter; },
    set filter(v) { state.filter = v; },
    save() { calls.push({ op: 'save' }); },
    restore() { calls.push({ op: 'restore' }); },
    beginPath() {},
    rect() {},
    moveTo(x, y) { calls.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { calls.push({ op: 'lineTo', x, y }); },
    quadraticCurveTo() {},
    closePath() {},
    fill() { calls.push({ op: 'fill', fillStyle: state.fillStyle }); },
    stroke() { calls.push({ op: 'stroke', strokeStyle: state.strokeStyle, lineWidth: state.lineWidth }); },
    clip() {},
    setLineDash() {},
    measureText(str) { return { width: String(str || '').length * 8 }; },
    fillText(text, x, y) {
      calls.push({ op: 'fillText', text, x, y, fillStyle: state.fillStyle, font: state.font });
    },
    createLinearGradient(x0, y0, x1, y1) {
      const stops = [];
      return {
        addColorStop(pos, color) { stops.push({ pos, color }); },
        stops, x0, y0, x1, y1,
      };
    },
  };
  return { ctx, calls };
}

test('Stage 19.2 Task A — universal custom font upload, binary validation, SHA-256 dedup, ownership isolation, and 409 in-use protection', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-s192-fonts-'));
  const origStorage = process.env.HF_STUDIO_STORAGE_DIR;
  const origDb = process.env.HF_STUDIO_DB_PATH;
  process.env.HF_STUDIO_STORAGE_DIR = tmpDir;
  process.env.HF_STUDIO_DB_PATH = path.join(tmpDir, 'test.db');

  const {
    listDocumentFonts,
    removeProjectFont,
    sanitizeCustomFontFamily,
    uploadProjectFont,
  } = await import('../apps/server/src/services/assetService.js');
  const { closeDatabase, getDatabase } = await import('../apps/server/src/database/client.js');
  const { createProject } = await import('../apps/server/src/services/projectService.js');

  try {
    closeDatabase();
    const { sqlite } = getDatabase();
    const now = Date.now();
    sqlite.prepare(
      `INSERT INTO users (id, username, email, display_name, role, status, password_hash, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'user', 'active', 'hash', 0, ?, ?)`,
    ).run('usr_s192_owner', 's192owner', 's192owner@example.test', 'Owner', now, now);
    sqlite.prepare(
      `INSERT INTO users (id, username, email, display_name, role, status, password_hash, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'user', 'active', 'hash', 0, ?, ?)`,
    ).run('usr_s192_other', 's192other', 's192other@example.test', 'Other', now, now);
    const owner = { id: 'usr_s192_owner' };
    const otherUser = { id: 'usr_s192_other' };
    const proj = createProject({ userId: owner.id, title: 'Font Import Test' });

    // Family sanitization
    assert.equal(sanitizeCustomFontFamily('  "Space Grotesk" ; color:red  ', 'space.woff2'), 'Space Grotesk color red');
    assert.equal(sanitizeCustomFontFamily('', 'My_Brand-Bold.woff2'), 'My Brand');

    // Valid uploads across all 4 formats
    const woff2Res = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'AcmeDisplay-Regular.woff2',
      family: 'Acme Display',
      weight: '400',
      style: 'normal',
      dataBase64: SAMPLE_WOFF2.toString('base64'),
    });
    assert.equal(woff2Res.deduplicated, false);
    assert.equal(woff2Res.font.format, 'WOFF2');
    assert.equal(woff2Res.font.family, 'Acme Display');
    assert.equal(woff2Res.font.weight, '400');
    assert.ok(woff2Res.font.url.startsWith('/api/assets/'));

    // Multi-weight same family
    const woff2Bold = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'AcmeDisplay-Bold.woff2',
      family: 'Acme Display',
      weight: '700',
      style: 'normal',
      dataBase64: SAMPLE_WOFF2_ALT.toString('base64'),
    });
    assert.equal(woff2Bold.deduplicated, false);
    assert.equal(woff2Bold.font.weight, '700');

    // WOFF, TTF, OTF
    const woffRes = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'BrandWoff.woff',
      family: 'Brand Woff',
      dataBase64: SAMPLE_WOFF.toString('base64'),
    });
    const ttfRes = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'BrandTtf.ttf',
      family: 'Brand Ttf',
      dataBase64: SAMPLE_TTF.toString('base64'),
    });
    const otfRes = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'BrandOtf.otf',
      family: 'Brand Otf',
      dataBase64: SAMPLE_OTF.toString('base64'),
    });
    assert.equal(woffRes.font.format, 'WOFF');
    assert.equal(ttfRes.font.format, 'TTF');
    assert.equal(otfRes.font.format, 'OTF');

    // SHA-256 dedup merges weight range without creating duplicate record
    const dupRes = uploadProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      fileName: 'AcmeDisplay-Medium.woff2',
      family: 'Acme Display',
      weight: '600',
      dataBase64: SAMPLE_WOFF2.toString('base64'),
    });
    assert.equal(dupRes.deduplicated, true);
    assert.equal(dupRes.font.assetId, woff2Res.font.assetId);
    assert.equal(dupRes.font.weight, '400 600');

    // Invalid binary rejected even with .woff2 extension
    assert.throws(
      () => uploadProjectFont({
        userId: owner.id,
        projectIdentifier: proj.slug,
        fileName: 'fake.woff2',
        family: 'Evil Font',
        dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      }),
      (err) => err?.status === 415 && err?.code === 'UNSUPPORTED_FONT_FORMAT',
    );

    // Ownership isolation
    assert.throws(
      () => listDocumentFonts({ userId: otherUser.id, projectIdentifier: proj.slug }),
      (err) => err?.status === 404,
    );
    assert.throws(
      () => removeProjectFont({ userId: otherUser.id, projectIdentifier: proj.slug, assetId: otfRes.font.assetId }),
      (err) => err?.status === 404,
    );

    // Remove unused font succeeds
    const removed = removeProjectFont({
      userId: owner.id,
      projectIdentifier: proj.slug,
      assetId: otfRes.font.assetId,
    });
    assert.equal(removed.deleted, true);

    // Mark 'Brand Ttf' as used inside a page TEXT node -> deletion must return 409 ASSET_IN_USE
    const pageRow = sqlite.prepare('SELECT id FROM pages WHERE document_id = ? LIMIT 1').get(proj.id);
    sqlite.prepare('UPDATE pages SET nodes_json = ? WHERE id = ?').run(
      JSON.stringify([{
        id: 'n_text_font_use',
        type: 'TEXT',
        text: { characters: 'Hello', fontFamily: 'Brand Ttf', runs: [] },
      }]),
      pageRow.id,
    );
    const listed = listDocumentFonts({ userId: owner.id, projectIdentifier: proj.slug });
    assert.equal(listed.custom.length, 4);
    assert.equal(listed.custom.find((f) => f.family === 'Brand Ttf')?.usedInDocument, true);
    assert.equal(listed.custom.find((f) => f.family === 'Brand Woff')?.usedInDocument, false);

    assert.throws(
      () => removeProjectFont({ userId: owner.id, projectIdentifier: proj.slug, assetId: ttfRes.font.assetId }),
      (err) => err?.status === 409 && err?.code === 'ASSET_IN_USE',
    );

    // Developer handoff bundle includes @font-face CSS and font file entry
    const engine = createDocumentEngine();
    const doc = engine.createDocument({ name: 'Font Handoff', metadata: { customFonts: listed.custom } });
    const p = engine.createPage(doc.id, { name: 'Page 1' });
    engine.createNode(p.id, {
      type: NODE_TYPES.TEXT,
      name: 'Title',
      position: { x: 10, y: 10 },
      size: { width: 200, height: 40 },
      text: normalizeTextData({ characters: 'Hello', fontFamily: 'Brand Ttf', isCustomFont: true }, { allowCustomFont: true }),
    });
    const bundle = buildHandoffBundle(engine, doc.id, {
      pageId: p.id,
      assets: [{ id: ttfRes.font.assetId, fileName: 'BrandTtf.ttf', mimeType: 'font/ttf', byteSize: SAMPLE_TTF.length }],
      includedAssetIds: new Set([ttfRes.font.assetId]),
    });
    assert.ok(bundle.css.includes('@font-face'), 'handoff CSS should include @font-face');
    assert.ok(bundle.css.includes('Brand Ttf'));
    assert.ok(bundle.manifest.fonts.some((f) => f.bundlePath.startsWith('fonts/')));
    const zipBytes = packageHandoffBundleAsZip(bundle, new Map([[ttfRes.font.assetId, new Uint8Array(SAMPLE_TTF)]]));
    assert.ok(zipBytes.length > 100);
  } finally {
    closeDatabase();
    if (origStorage === undefined) delete process.env.HF_STUDIO_STORAGE_DIR;
    else process.env.HF_STUDIO_STORAGE_DIR = origStorage;
    if (origDb === undefined) delete process.env.HF_STUDIO_DB_PATH;
    else process.env.HF_STUDIO_DB_PATH = origDb;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Stage 19.2 Task B — single-node multi-color rich text editing, custom font run preservation, Mixed state, Undo/Redo, and Canvas 2D rendering', () => {
  registerCustomFontFamilies(['Brand Display']);
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Rich Text 19.2', metadata: { customFonts: [{ family: 'Brand Display' }] } });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const pageId = page.id;
  const historyManager = createHistoryManager();

  const textNode = engine.createNode(pageId, {
    type: NODE_TYPES.TEXT,
    name: 'HF Plays',
    position: { x: 20, y: 20 },
    size: { width: 240, height: 60 },
    fills: [{ type: 'SOLID', visible: true, color: '#FFFFFF', opacity: 1 }],
    text: normalizeTextData({ characters: 'HF Plays', fontFamily: 'Inter', fontSize: 28, fontWeight: 700 }),
  });

  // Apply HF -> blue, Plays -> red on same single editable TEXT node
  const beforeSnap = captureNodePatchSnapshots(engine, [textNode.id], ['text', 'size']);
  updateTextRangeStyle(engine, textNode.id, 0, 2, { color: '#0066FF', fontFamily: 'Brand Display' });
  updateTextRangeStyle(engine, textNode.id, 3, 8, { color: '#EE2233', textDecoration: 'underline' });
  const afterSnap = captureNodePatchSnapshots(engine, [textNode.id], ['text', 'size']);
  recordNodePatchIfChanged({
    historyManager,
    documentEngine: engine,
    type: HISTORY_COMMAND_TYPES.TEXT_EDIT,
    description: 'Style HF Plays',
    before: beforeSnap,
    after: afterSnap,
    selectionBefore: [textNode.id],
    selectionAfter: [textNode.id],
  });

  const styled = engine.getNode(textNode.id);
  const hfState = getStyleStateForRange(styled.text, 0, 2);
  const playsState = getStyleStateForRange(styled.text, 3, 8);
  const wholeState = getStyleStateForRange(styled.text, 0, 8);
  assert.equal(hfState.color, '#0066FF');
  assert.equal(hfState.fontFamily, 'Brand Display');
  assert.equal(playsState.color, '#EE2233');
  assert.equal(playsState.textDecoration, 'underline');
  assert.equal(wholeState.color, MIXED_RUN_STYLE);
  assert.equal(wholeState.fontFamily, MIXED_RUN_STYLE);

  // Typing/editing preserves custom font run on "HF" and shifts "Plays"
  const adjusted = adjustTextRunsForEdit(styled.text.runs, 'HF Plays', 'HF Studio Plays');
  assert.equal(adjusted[0].fontFamily, 'Brand Display', 'custom fontFamily on run must survive text edits');
  assert.equal(adjusted[0].color, '#0066FF');
  const redRun = adjusted.find((r) => r.color === '#EE2233');
  assert.equal(redRun.start, 10);
  assert.equal(redRun.end, 15);

  // Canvas 2D multi-color rendering
  const { ctx, calls } = makeMockCanvasCtx();
  renderTextNode(ctx, styled);
  const textCalls = calls.filter((c) => c.op === 'fillText');
  const isBlue = (s) => {
    const low = String(s || '').toLowerCase();
    return low === '#0066ff' || low.includes('0, 102, 255');
  };
  const isRed = (s) => {
    const low = String(s || '').toLowerCase();
    return low === '#ee2233' || low.includes('238, 34, 51');
  };
  assert.ok(textCalls.some((c) => c.text.includes('HF') && isBlue(c.fillStyle)), `expected blue HF fillText, got ${JSON.stringify(textCalls)}`);
  assert.ok(textCalls.some((c) => c.text.includes('Plays') && isRed(c.fillStyle)), `expected red Plays fillText, got ${JSON.stringify(textCalls)}`);
  assert.ok(calls.some((c) => c.op === 'stroke'), 'underline decoration stroke should be drawn');

  // Undo & Redo restores rich text runs cleanly
  historyManager.undo();
  assert.equal((engine.getNode(textNode.id).text.runs || []).length, 0);
  historyManager.redo();
  assert.equal(engine.getNode(textNode.id).text.runs.length, 2);

  // Inline textEditor session retains lastSelectionRange and supports Cancel restoring runs
  const bus = createEventBus();
  const fakeInput = {
    value: '',
    selectionStart: 0,
    selectionEnd: 2,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    select() {},
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
  };
  const fakeOverlay = { hidden: true, dataset: {}, style: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
  const editor = createTextEditor({
    state: { engine, documentId: doc.id, historyManager },
    bus,
    canvasEngine: { getCamera: () => ({ x: 0, y: 0, zoom: 1 }), documentToViewport: (p) => p, setEditingTextNodeId() {}, requestRender() {} },
    selectionEngine: { isSelected: () => true, select() {}, getSelectedNodeIds: () => [textNode.id] },
    overlayEl: fakeOverlay,
    inputEl: fakeInput,
    textOps: {
      computeTextLayout,
      createCanvasTextMeasurer: () => ({ measureTextWidth: (s) => s.length * 8, measureCharWidth: () => 8 }),
      deriveTextLayerName: (s) => s,
      getNodeTextData: (n) => n.text,
      hexToRgba: (h) => h,
      resolveFontStack: (f) => f,
      resolveTextFill: () => ({ color: '#FFFFFF', opacity: 1, visible: true }),
      updateTextCharacters,
    },
  });
  editor.startEditing(textNode.id);
  fakeInput.selectionStart = 0;
  fakeInput.selectionEnd = 2;
  assert.deepEqual(editor.getSelectionRange(), { nodeId: textNode.id, start: 0, end: 2 });
  editor.cancelEdit();
  assert.equal(engine.getNode(textNode.id).text.runs.length, 2);
  editor.destroy();
});

test('Stage 19.2 Task C & D — generic fonts, complex/repeating linear gradients, Grid items, sticky/fixed, backdrop blur, iframe placeholder, grouped transitions & diagnostics', () => {
  // C6: Generic CSS fonts have zero fallback warning
  for (const fam of GENERIC_CSS_FONT_FAMILIES) {
    const mapped = mapCssFontFamily(fam);
    assert.equal(mapped.approximated, false, `generic font "${fam}" must not trigger FONT_FALLBACK`);
    assert.equal(mapped.fontFamily, fam);
  }

  // C7: HSL/HSLA colors
  const hsl = parseCssColor('hsl(120, 100%, 50%)');
  assert.equal(hsl.color, '#00FF00');
  const hsla = parseCssColor('hsla(0deg 100% 50% / 50%)');
  assert.equal(hsla.color, '#FF0000');
  assert.equal(hsla.opacity, 0.5);

  // C7: Complex linear gradients (turn/rad/grad, dual-position stops, px stops with bounds, repeating, multi-layer)
  const turnGrad = parseCssLinearGradient('linear-gradient(0.25turn, red 0% 25%, hsl(240, 100%, 50%) 100%)', { width: 400, height: 200 });
  assert.ok(turnGrad);
  assert.equal(turnGrad.stops.length, 3);
  assert.equal(turnGrad.stops[0].color, '#FF0000');
  assert.equal(turnGrad.stops[1].position, 0.25);
  assert.equal(turnGrad.stops[2].color, '#0000FF');

  const pxGrad = parseCssLinearGradient('linear-gradient(90deg, #000000 0px, #FFFFFF 200px)', { width: 400, height: 100 });
  assert.equal(pxGrad.stops[1].position, 0.5, '200px on 400px axis should normalize to 0.5');

  const repeating = parseCssLinearGradients('repeating-linear-gradient(90deg, #111111 0px, #111111 10px, #EEEEEE 10px, #EEEEEE 20px)', { width: 100, height: 40 });
  assert.equal(repeating.hasRepeating, true);
  assert.ok(repeating.fills[0].stops.length >= 12);

  const multiLayer = parseCssLinearGradients('linear-gradient(180deg, rgba(0,0,0,0.5), transparent), linear-gradient(90deg, #FF0000, #0000FF)', { width: 200, height: 100 });
  assert.equal(multiLayer.fills.length, 2);

  // Reconstruct mock capture exercising C1-C7 + Task D
  const capture = {
    finalUrl: 'https://example.test/',
    pageTitle: 'Fidelity Test',
    pageBackgroundColor: '#0F172A',
    documentHeight: 900,
    rawDocumentHeight: 900,
    viewport: { id: 'desktop', label: 'Desktop (1440×900)', width: 1440, height: 900 },
    nodes: [
      {
        captureId: 'c_sticky',
        parentCaptureId: '__ROOT__',
        tag: 'HEADER',
        idAttr: 'top-nav',
        rect: { x: 0, y: 0, width: 1440, height: 64 },
        styles: {
          display: 'flex',
          position: 'sticky',
          top: '0px',
          zIndex: '50',
          backdropFilter: 'blur(12px)',
          hasUnsupportedFilter: true,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          hasTransition: true,
          transitionProperty: 'background-color',
          transitionDuration: '0.2s',
          transitionTimingFunction: 'ease',
          transitionDelay: '0s',
        },
        textRuns: [],
      },
      {
        captureId: 'c_grid',
        parentCaptureId: '__ROOT__',
        tag: 'SECTION',
        className: 'cards-grid',
        rect: { x: 40, y: 100, width: 1200, height: 400 },
        styles: {
          display: 'grid',
          gridTemplateColumns: '300px 300px 300px',
          gridTemplateRows: '200px 200px',
          gap: '24px',
          rowGap: '24px',
          columnGap: '24px',
          backgroundImage: 'linear-gradient(135deg, hsl(210, 90%, 55%), #1E293B)',
          hasTransition: true,
          transitionProperty: 'opacity',
          transitionDuration: '0.3s',
        },
        textRuns: [],
      },
      {
        captureId: 'c_grid_item',
        parentCaptureId: 'c_grid',
        tag: 'DIV',
        className: 'featured-card',
        rect: { x: 40, y: 100, width: 624, height: 200 },
        styles: {
          display: 'block',
          gridColumnStart: '1',
          gridColumnEnd: '3',
          gridRowStart: '1',
          gridRowEnd: '2',
          justifySelf: 'stretch',
          alignSelf: 'center',
          backgroundColor: '#1E293B',
          fontFamily: 'system-ui, sans-serif',
          hasTransition: true,
          transitionProperty: 'transform',
          transitionDuration: '0.15s',
        },
        textRuns: [{ text: 'Featured', rect: { x: 56, y: 120, width: 120, height: 24 } }],
      },
      {
        captureId: 'c_iframe_safe',
        parentCaptureId: '__ROOT__',
        tag: 'IFRAME',
        idAttr: 'embed-map',
        iframe: { src: 'https://maps.example.test/view?q=1', title: 'Store Map', sandbox: 'allow-scripts' },
        rect: { x: 40, y: 540, width: 480, height: 260 },
        styles: {},
        textRuns: [],
      },
      {
        captureId: 'c_iframe_unsafe',
        parentCaptureId: '__ROOT__',
        tag: 'IFRAME',
        idAttr: 'embed-evil',
        iframe: { src: 'javascript:alert(1)', title: 'Bad Frame' },
        rect: { x: 560, y: 540, width: 200, height: 120 },
        styles: {},
        textRuns: [],
      },
    ],
  };

  const result = reconstructWebToFrameDocument({
    sourceUrl: 'https://example.test/',
    desktopCapture: capture,
    assetIdByUrl: new Map(),
    failedAssetUrls: new Set(),
    importedFontFamilies: [],
  });
  const reconEngine = createDocumentEngine();
  const deserialized = reconEngine.deserializeDocument(result.serializedSnapshot);
  const activePageId = deserialized.document?.activePageId || deserialized.activePageId || deserialized.pageIds?.[0];
  const nodes = reconEngine.flattenNodeTree(activePageId).map((entry) => entry.node);

  // Sticky pinning metadata without duplicate
  const stickyNodes = nodes.filter((n) => n.metadata?.sourceTag === 'header');
  assert.equal(stickyNodes.length, 1);
  assert.equal(stickyNodes[0].metadata.layout.pinning.mode, 'sticky');
  assert.equal(stickyNodes[0].metadata.layout.pinning.zIndex, '50');
  assert.equal(stickyNodes[0].metadata.layout.sourceBackdropFilter, 'blur(12px)');

  // C2: Canvas fallback runs gracefully even without ctx.filter/canvas backing
  const { ctx } = makeMockCanvasCtx();
  renderFrameShape(ctx, stickyNodes[0], {});

  // C5: Grid container + child placement metadata
  const gridNode = nodes.find((n) => n.metadata?.sourceTag === 'section');
  assert.equal(gridNode.metadata.layout.layoutMode, 'GRID');
  assert.equal(gridNode.metadata.layout.gridColumnCount, 3);
  assert.equal(gridNode.metadata.layout.gridRowCount, 2);
  const gridItem = nodes.find((n) => n.metadata?.sourceTag === 'div');
  assert.equal(gridItem.metadata.layout.gridItem.gridColumnStart, '1');
  assert.equal(gridItem.metadata.layout.gridItem.gridColumnEnd, '3');

  // C4: Iframe placeholder frames with sanitized src (javascript: stripped)
  const safeIframe = nodes.find((n) => n.metadata?.sourceTag === 'iframe' && n.metadata?.embeddedFrame?.title === 'Store Map');
  assert.ok(safeIframe);
  assert.equal(safeIframe.metadata.embeddedFrame.src, 'https://maps.example.test/view?q=1');
  const unsafeIframe = nodes.find((n) => n.metadata?.sourceTag === 'iframe' && n.metadata?.embeddedFrame?.title === 'Bad Frame');
  assert.ok(unsafeIframe);
  assert.equal(unsafeIframe.metadata.embeddedFrame.src, null, 'javascript: iframe src must be stripped');

  // C3 & D: Transitions grouped into ONE summary diagnostic per viewport
  const transitionDiags = result.diagnostics.filter((d) => d.code.includes('TRANSITION'));
  assert.equal(transitionDiags.length, 1);
  assert.equal(transitionDiags[0].code, 'CSS_TRANSITION_SUMMARY');
  assert.equal(transitionDiags[0].group, 'Motion');
  assert.equal(transitionDiags[0].count, 3);

  // C6: No false FONT_FALLBACK for system-ui
  assert.equal(result.diagnostics.filter((d) => d.code === 'FONT_FALLBACK').length, 0);

  // Task D: Every diagnostic has a valid group
  const allowedGroups = new Set(['Fonts', 'Layout', 'Effects', 'Motion', 'Embedded Content', 'Assets']);
  for (const d of result.diagnostics) {
    assert.ok(allowedGroups.has(d.group), `diagnostic ${d.code} missing valid group (got ${d.group})`);
  }
  assert.ok(result.diagnostics.some((d) => d.code === 'BACKDROP_BLUR_FALLBACK' && d.group === 'Effects'));
  assert.ok(result.diagnostics.some((d) => d.code === 'IFRAME_PLACEHOLDER' && d.group === 'Embedded Content'));
});
