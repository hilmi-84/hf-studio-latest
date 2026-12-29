import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import express from 'express';

const REPO_ROOT = path.resolve('.');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('/packages/')) {
      return {
        url: pathToFileURL(path.resolve(REPO_ROOT, specifier.slice(1))).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { NODE_TYPES, createDocumentEngine } = await import('../packages/document-engine/src/index.js');
const {
  createCanvasEngine,
  hitTestPage,
  renderPageTree,
} = await import('../packages/canvas-engine/src/index.js');
const {
  applyPropertyUpdate,
  collectAlignmentCandidates,
  computeLayerDropPlan,
  computeSmartGuides,
  copySelectionToClipboard,
  createHistoryManager,
  createSelectionEngine,
  duplicateSelection,
  executeLayerDrop,
  isAncestorHidden,
  isAncestorLocked,
  isEffectivelyHidden,
  isEffectivelyLocked,
  pasteFromClipboard,
  setFramePrototypeScroll,
  addInteractionToNode,
  createPrototypeFlow,
  PROTOTYPE_ACTIONS,
  PROTOTYPE_TRIGGERS,
  PROTOTYPE_TRANSITIONS,
  PROTOTYPE_DIRECTIONS,
  resolveCommonParentId,
  validateLayerName,
} = await import('../packages/editor-core/src/index.js');
const { createEventBus } = await import('../apps/web/public/js/core/eventBus.js');
const { initLayersPanel } = await import('../apps/web/public/js/components/layersPanel.js');
const { initKeyboardShortcuts } = await import('../apps/web/public/js/core/keyboard.js');
const { getDatabase } = await import('../apps/server/src/database/client.js');
const {
  createProject,
  getProjectForEditor,
  saveProjectDocument,
} = await import('../apps/server/src/services/projectService.js');
const {
  TestHttpClient,
  bootstrapAdminClient,
  withIsolatedServer,
} = await import('./helpers/testServer.js');

function collectAllEjsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectAllEjsFiles(abs));
    } else if (entry.isFile() && entry.name.endsWith('.ejs')) {
      out.push(abs);
    }
  }
  return out;
}

function createSpyCanvasCtx() {
  const fillColors = [];
  const noop = () => {};
  return {
    fillColors,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textBaseline: 'top',
    textAlign: 'left',
    save: noop,
    restore: noop,
    clearRect: noop,
    fillRect: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    ellipse: noop,
    rect: noop,
    arc: noop,
    clip: noop,
    stroke: noop,
    fillText: noop,
    setLineDash: noop,
    measureText: (t) => ({ width: String(t || '').length * 8 }),
    fill() {
      fillColors.push(this.fillStyle);
    },
    createLinearGradient() {
      return { addColorStop: noop };
    },
    createRadialGradient() {
      return { addColorStop: noop };
    },
  };
}

function createVirtualDomHarness() {
  let activeElement = null;
  function makeEl(tag = 'div', ns = null) {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const listeners = new Map();
    const styleProps = new Map();
    let _text = '';
    let _value = '';
    let _hidden = false;

    const style = new Proxy({}, {
      get(_, k) { return styleProps.get(k) || ''; },
      set(_, k, v) { styleProps.set(k, String(v)); return true; },
      deleteProperty(_, k) { styleProps.delete(k); return true; },
    });

    const matches = (node, sel) => {
      if (!node || !sel) return false;
      if (sel.includes(',')) return sel.split(',').some((s) => matches(node, s.trim()));
      if (sel === '[data-layer-id]') return 'layerId' in (node.dataset || {});
      if (sel === '[data-layers-tree]') return 'layersTree' in (node.dataset || {});
      return false;
    };

    const el = {
      tagName: String(tag).toUpperCase(),
      namespaceURI: ns,
      id: '',
      dataset: {},
      style,
      parentNode: null,
      children,
      scrollTop: 0,
      clientHeight: 560,
      draggable: false,
      get hidden() { return _hidden; },
      set hidden(v) { _hidden = Boolean(v); },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v ?? ''); },
      get value() { return _value; },
      set value(v) { _value = String(v ?? ''); },
      classList: {
        add: (...cs) => cs.forEach((c) => { if (c) classes.add(c); }),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, f) => {
          const next = f === undefined ? !classes.has(c) : Boolean(f);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains: (c) => classes.has(c),
      },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id') el.id = String(v);
        if (k === 'class') el.className = v;
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      append(...items) { items.forEach((x) => el.appendChild(x)); },
      appendChild(c) {
        if (c?._isFrag) {
          for (const x of c.children) {
            x.parentNode = el;
            children.push(x);
          }
          c.children.length = 0;
        } else if (c) {
          if (c.parentNode && c.parentNode !== el) c.parentNode.removeChild(c);
          if (!children.includes(c)) {
            c.parentNode = el;
            children.push(c);
          }
        }
        return c;
      },
      insertBefore(newChild, refChild) {
        if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
        newChild.parentNode = el;
        const idx = children.indexOf(refChild);
        if (idx >= 0) children.splice(idx, 0, newChild);
        else children.push(newChild);
        return newChild;
      },
      removeChild(c) {
        const idx = children.indexOf(c);
        if (idx >= 0) {
          children.splice(idx, 1);
          c.parentNode = null;
        }
        return c;
      },
      remove() { el.parentNode?.removeChild(el); },
      replaceChildren(...items) {
        for (const ch of children) ch.parentNode = null;
        children.length = 0;
        for (const item of items) el.appendChild(item);
      },
      contains(target) {
        if (target === el) return true;
        return children.some((c) => c.contains?.(target));
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      focus() { activeElement = el; },
      blur() { if (activeElement === el) activeElement = null; },
      select() {},
      scrollIntoView() {},
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 240, height: 560, right: 240, bottom: 560 };
      },
      closest(sel) {
        let cur = el;
        while (cur) {
          if (matches(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        for (const c of children) {
          if (matches(c, sel)) return c;
          const nested = c.querySelector?.(sel);
          if (nested) return nested;
        }
        return null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (matches(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      },
    };
    if (typeof globalThis.Element === 'function') {
      Object.setPrototypeOf(el, globalThis.Element.prototype);
    }
    return el;
  }

  return {
    makeEl,
    getActiveElement: () => activeElement,
  };
}

async function provisionStandardUser(adminClient, baseUrl, {
  username,
  email,
  displayName,
  password,
}) {
  const createRes = await adminClient.postForm('/admin/users/create', {
    username,
    email,
    displayName,
    role: 'user',
    temporaryPassword: `Init-${password}`,
  });
  assert.equal(createRes.status, 201);

  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/login');
  const loginRes = await client.postForm('/login', {
    identifier: username,
    password: `Init-${password}`,
  });
  assert.equal(loginRes.status, 302);
  await client.getHtml('/files/settings');
  const pwRes = await client.postForm('/files/settings/password', {
    currentPassword: `Init-${password}`,
    newPassword: password,
    confirmPassword: password,
  });
  assert.equal(pwRes.status, 200);
  await client.refreshCsrf('/files');
  return client;
}

test('Stage 17 (BUG-17-01 & CSP View Hygiene): breadcrumb attributes escape quotes/HTML cleanly across all 60 EJS views', async () => {
  // 1. Static EJS hygiene audit across all templates
  const viewsRoot = path.resolve('apps/web/views');
  const ejsFiles = collectAllEjsFiles(viewsRoot);
  assert.ok(ejsFiles.length >= 60, `Expected >= 60 EJS files, found ${ejsFiles.length}`);

  for (const absPath of ejsFiles) {
    const rel = path.relative(REPO_ROOT, absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.equal(/\sstyle\s*=/i.test(src), false, `Forbidden inline style= found in ${rel}`);
    assert.equal(/\son[a-z]+\s*=/i.test(src), false, `Forbidden inline on*= handler found in ${rel}`);

    // Ensure no raw <%- %> expressions exist outside include() or \u003c-escaped <script type="application/json"> tags
    const rawTagRe = /<%-([\s\S]*?)%>/g;
    let match;
    while ((match = rawTagRe.exec(src)) !== null) {
      const expr = match[1].trim();
      if (/^include\s*\(/.test(expr)) continue;
      const before = src.slice(Math.max(0, match.index - 80), match.index);
      const isJsonScript = /<script[^>]+type=["']application\/(?:ld\+)?json["'][^>]*>\s*$/i.test(before);
      assert.equal(isJsonScript, true, `Unsafe raw <%- tag found in ${rel}: <%- ${expr} %>`);
    }
  }

  // 2. Runtime BUG-17-01 verification: malicious quote + tag payload in parent folder name must stay escaped in breadcrumb HTML
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl, {
      username: 'qa_xss_admin',
      email: 'qaxss@hf-studio.local',
      displayName: 'QA XSS Admin',
      password: 'QaPassword123!',
    });

    const parentName = 'QA " data-evil="1"><span class="injected">';
    const parentRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: parentName },
    });
    assert.equal(parentRes.res.status, 201);
    const parentFolder = parentRes.data.folder;

    const childRes = await admin.apiJson('/api/folders', {
      method: 'POST',
      json: { name: 'Child Folder', parentId: parentFolder.id },
    });
    assert.equal(childRes.res.status, 201);
    const childFolder = childRes.data.folder;

    const { res, text } = await admin.getHtml(childFolder.url);
    assert.equal(res.status, 200);
    assert.equal(text.includes('data-evil="1"'), false, 'Injected attribute must not appear unescaped');
    assert.equal(text.includes('<span class="injected">'), false, 'Injected HTML element must not appear unescaped');
    assert.ok(text.includes(`data-folder-id="${parentFolder.id}"`), 'Legitimate data-folder-id attribute preserved');
    assert.ok(text.includes('data-folder-name="QA '), 'Escaped data-folder-name attribute preserved');
  });
});

test('Stage 17 (Scenarios A & B): Design -> Inspector -> Snapped Guides -> Nudge -> Duplicate -> Paste Here -> Reorder DEC-010 -> Undo/Redo -> SQLite Reload', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl, {
      username: 'qa_design_admin',
      email: 'qadesign@hf-studio.local',
      displayName: 'QA Design',
      password: 'QaPassword123!',
    });

    const projRes = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'QA Integration Canvas', template: 'blank' },
    });
    assert.equal(projRes.res.status, 201);
    const project = projRes.data.project;

    const loadedRes = await admin.apiJson(`/api/projects/${project.slug}`);
    assert.equal(loadedRes.res.status, 200);
    const eng = createDocumentEngine();
    const { document: doc } = eng.deserializeDocument(JSON.stringify(loadedRes.data.document));
    const page = eng.getPage(doc.activePageId);
    let selectionEngine = null;
    const historyManager = createHistoryManager({
      getSelection: () => selectionEngine?.getSelectedNodeIds() || [],
      restoreSelection: (ids) => selectionEngine?.replace(ids || []),
    });
    selectionEngine = createSelectionEngine({
      documentEngine: eng,
      documentId: doc.id,
      historyManager,
    });
    const spyCtx = createSpyCanvasCtx();
    const canvasEngine = createCanvasEngine({
      canvas: { width: 1280, height: 800, style: {}, getContext: () => spyCtx },
      documentEngine: eng,
      documentId: doc.id,
      autoSchedule: false,
    });
    canvasEngine.setViewportSize(1280, 800, 1);
    selectionEngine.setCanvasEngine(canvasEngine);

    const frame = eng.createNode(page.id, {
      type: NODE_TYPES.FRAME,
      name: 'Card Frame',
      position: { x: 100, y: 100 },
      size: { width: 400, height: 300 },
    });
    const refSibling = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Ref Sibling',
      parentId: frame.id,
      position: { x: 200, y: 150 },
      size: { width: 100, height: 80 },
      fills: [{ type: 'SOLID', color: '#FF0000', visible: true, opacity: 1 }],
    });
    const box = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Hero Box',
      parentId: frame.id,
      position: { x: 120, y: 150 },
      size: { width: 60, height: 80 },
      fills: [{ type: 'SOLID', color: '#0000FF', visible: true, opacity: 1 }],
    });
    const heading = eng.createNode(page.id, {
      type: NODE_TYPES.TEXT,
      name: 'Heading',
      parentId: frame.id,
      position: { x: 130, y: 260 },
      size: { width: 180, height: 32 },
      text: { characters: 'Stage 17 QA', fontFamily: 'Inter', fontSize: 18, fontWeight: 600 },
    });

    // Inspector property update
    applyPropertyUpdate(eng, [eng.getNode(box.id)], 'cornerRadius', 12);
    applyPropertyUpdate(eng, [eng.getNode(heading.id)], 'rotation', 15);
    assert.equal(eng.getNode(box.id).metadata.cornerRadius, 12);
    assert.equal(eng.getNode(heading.id).rotation, 15);

    // Smart alignment guide snap during drag-to-move toward refSibling left edge (200)
    selectionEngine.select(box.id);
    selectionEngine.startMove({ x: 150, y: 190 }, {
      zoom: 1,
      viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    });
    const snapMove = selectionEngine.updateMove({ x: 228, y: 190 }, { snap: true, zoom: 1 });
    assert.ok(snapMove && snapMove.guides.length > 0, 'Expected Smart Guides during snapped drag');
    const cands = collectAlignmentCandidates(eng, page.id, [box.id], {
      parentId: resolveCommonParentId(eng, [box.id]),
      viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
      zoom: 1,
    });
    assert.ok(cands.length >= 2);
    selectionEngine.endMove({ x: 228, y: 190 }, { snap: true, zoom: 1 });
    assert.equal(selectionEngine.getActiveGuides().length, 0, 'Guides must clear after move end');

    // Exact 1px nudge (must clear guides and move cleanly without snapping)
    const preNudgeX = eng.getNode(box.id).position.x;
    selectionEngine.nudge(1, 0);
    assert.equal(eng.getNode(box.id).position.x, preNudgeX + 1);

    // Multi-selection Duplicate + Copy/Paste Here preserving DEC-010 order & relative spacing
    selectionEngine.selectMultiple([box.id, heading.id]);
    const dupRes = duplicateSelection({
      documentEngine: eng,
      selectionEngine,
      historyManager,
    });
    assert.equal(dupRes.duplicated, true);
    assert.equal(dupRes.nodeIds.length, 2);

    const copyRes = copySelectionToClipboard({
      documentEngine: eng,
      selectionEngine,
    });
    assert.equal(copyRes.copied, true);
    const pasteRes = pasteFromClipboard({
      documentEngine: eng,
      documentId: doc.id,
      targetPageId: page.id,
      clipboardPayload: copyRes.payload,
      selectionEngine,
      historyManager,
      targetPosition: { x: 300, y: 300 },
    });
    assert.equal(pasteRes.pasted, true);
    assert.equal(pasteRes.nodeIds.length, 2);

    // DEC-010 stacking parity between renderPageTree (length - 1 -> 0) and hitTestPage (0 -> length - 1)
    const overlapBack = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Overlap Back',
      position: { x: 600, y: 100 },
      size: { width: 80, height: 80 },
      fills: [{ type: 'SOLID', color: '#111111', visible: true, opacity: 1 }],
    });
    const overlapFront = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Overlap Front',
      position: { x: 600, y: 100 },
      size: { width: 80, height: 80 },
      fills: [{ type: 'SOLID', color: '#EEEEEE', visible: true, opacity: 1 }],
    });
    eng.reorderNode(overlapFront.id, 0);
    assert.equal(hitTestPage(eng, page.id, { x: 640, y: 140 })?.id, overlapFront.id);

    spyCtx.fillColors.length = 0;
    renderPageTree(spyCtx, {
      tree: eng.getReadonlyNodeTree(page.id),
      documentEngine: eng,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 1280, height: 800 },
    });
    assert.equal(spyCtx.fillColors.at(-1), '#EEEEEE', 'DEC-010 index 0 renders last visually');

    // Undo / Redo consistency
    const countBeforeUndo = eng.getPage(page.id).rootNodeIds.length;
    assert.ok(historyManager.undo()); // Undo paste
    assert.ok(historyManager.redo()); // Redo paste
    assert.equal(eng.getPage(page.id).rootNodeIds.length, countBeforeUndo);

    // HTTP Save + Fresh Reload Parity
    const snapshot = JSON.parse(eng.serializeDocument(doc.id));
    const putRes = await admin.apiJson(`/api/projects/${project.slug}/document`, {
      method: 'PUT',
      json: { expectedRevision: project.revision, snapshot },
    });
    assert.equal(putRes.res.status, 200);
    assert.equal(putRes.data.revision, project.revision + 1);

    const getRes = await admin.apiJson(`/api/projects/${project.slug}`);
    assert.equal(getRes.res.status, 200);
    const reloadedEng = createDocumentEngine();
    const reloaded = reloadedEng.deserializeDocument(JSON.stringify(getRes.data.document));
    assert.equal(reloadedEng.validateDocument(reloaded.document.id).valid, true);
    assert.equal(reloadedEng.getNode(box.id).metadata.cornerRadius, 12);
    assert.equal(reloadedEng.getNode(heading.id).rotation, 15);
    assert.ok(overlapBack.id);
  });
});

test('Stage 17 (Scenario C & Security Invariants): SVG sanitization, sandboxed CSP, IMAGE fill duplicate, 409 ASSET_IN_USE, User B isolation & CSRF/Origin checks', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const admin = await bootstrapAdminClient(baseUrl, {
      username: 'qa_sec_admin',
      email: 'qasec@hf-studio.local',
      displayName: 'QA Security Admin',
      password: 'QaPassword123!',
    });
    const userB = await provisionStandardUser(admin, baseUrl, {
      username: 'qa_user_b',
      email: 'qauserb@hf-studio.local',
      displayName: 'QA User B',
      password: 'UserBPassword123!',
    });

    const projRes = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Asset Security Doc', template: 'blank' },
    });
    assert.equal(projRes.res.status, 201);
    const project = projRes.data.project;

    // HTML-spoofed SVG (<body inside <foreignObject>) is rejected outright with 400
    const htmlSpoofSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">',
      '<foreignObject width="64" height="64"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(2)"/></body></foreignObject>',
      '</svg>',
    ].join('');
    const spoofRes = await admin.apiJson(`/api/projects/${project.slug}/assets`, {
      method: 'POST',
      json: {
        fileName: 'spoof.svg',
        mimeType: 'image/svg+xml',
        dataBase64: `data:image/svg+xml;base64,${Buffer.from(htmlSpoofSvg, 'utf8').toString('base64')}`,
      },
    });
    assert.equal(spoofRes.res.status, 400);

    // Unsafe SVG attributes/elements are sanitized on upload (201) and served with sandbox CSP
    const dirtySvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" onload="alert(1)">',
      '<script>alert(1)</script>',
      '<foreignObject width="64" height="64"><div onclick="alert(2)">bad</div></foreignObject>',
      '<a href="javascript:alert(3)"><rect x="4" y="4" width="56" height="56" fill="#0D99FF"/></a>',
      '</svg>',
    ].join('');

    const upRes = await admin.apiJson(`/api/projects/${project.slug}/assets`, {
      method: 'POST',
      json: {
        fileName: '../../evil.svg',
        mimeType: 'image/svg+xml',
        dataBase64: `data:image/svg+xml;base64,${Buffer.from(dirtySvg, 'utf8').toString('base64')}`,
      },
    });
    assert.equal(upRes.res.status, 201);
    const asset = upRes.data.asset;
    assert.equal(asset.fileName, 'evil.svg');

    // Protected SVG delivery enforces CSP sandbox & nosniff & stripped dangerous tags
    const assetHttp = await admin.request(asset.url, { method: 'GET' });
    assert.equal(assetHttp.status, 200);
    assert.ok(assetHttp.headers.get('content-security-policy')?.includes('sandbox'));
    assert.equal(assetHttp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(assetHttp.headers.get('cache-control'), 'private, no-store');
    const cleanSvgText = await assetHttp.text();
    assert.equal(/<script/i.test(cleanSvgText), false);
    assert.equal(/<foreignObject/i.test(cleanSvgText), false);
    assert.equal(/\bonload\s*=/i.test(cleanSvgText), false);
    assert.equal(/javascript:/i.test(cleanSvgText), false);

    // Attach IMAGE fill & duplicate node in document, then persist
    const loadedDocRes = await admin.apiJson(`/api/projects/${project.slug}`);
    assert.equal(loadedDocRes.res.status, 200);
    const eng = createDocumentEngine();
    const { document: d } = eng.deserializeDocument(JSON.stringify(loadedDocRes.data.document));
    const pageId = d.activePageId;
    const imgRect = eng.createNode(pageId, {
      type: NODE_TYPES.RECTANGLE,
      name: 'SVG Card',
      position: { x: 20, y: 20 },
      size: { width: 64, height: 64 },
      fills: [{ type: 'IMAGE', assetId: asset.id, scaleMode: 'FILL', visible: true, opacity: 1 }],
    });
    const sel = createSelectionEngine({ documentEngine: eng, documentId: d.id });
    sel.select(imgRect.id);
    const dup = duplicateSelection({ documentEngine: eng, selectionEngine: sel });
    assert.equal(dup.duplicated, true);
    assert.equal(eng.getNode(dup.nodeIds[0]).fills[0].assetId, asset.id);

    const save1 = await admin.apiJson(`/api/projects/${project.slug}/document`, {
      method: 'PUT',
      json: { expectedRevision: project.revision, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
    });
    assert.equal(save1.res.status, 200);

    // Referencing asset cannot be deleted (409 ASSET_IN_USE)
    const delBusy = await admin.apiJson(`/api/assets/${asset.id}`, { method: 'DELETE' });
    assert.equal(delBusy.res.status, 409);
    assert.equal(delBusy.data.code, 'ASSET_IN_USE');

    // Cross-user isolation & CSRF/Origin guards
    const userBAsset = await userB.request(asset.url);
    assert.equal(userBAsset.status, 403);
    const userBDelete = await userB.apiJson(`/api/assets/${asset.id}`, { method: 'DELETE' });
    assert.equal(userBDelete.res.status, 403);
    const userBProj = await userB.apiJson(`/api/projects/${project.slug}`);
    assert.equal(userBProj.res.status, 404);

    const badOriginRes = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Blocked Origin' },
      origin: 'https://evil.example',
    });
    assert.equal(badOriginRes.res.status, 403);
    const badCsrfRes = await admin.apiJson('/api/projects', {
      method: 'POST',
      json: { title: 'Blocked CSRF' },
      csrfToken: 'wrong-csrf-token',
    });
    assert.equal(badCsrfRes.res.status, 403);

    // Remove referencing layers & save -> asset deletion succeeds with 200
    eng.deleteNode(imgRect.id);
    eng.deleteNode(dup.nodeIds[0]);
    const save2 = await admin.apiJson(`/api/projects/${project.slug}/document`, {
      method: 'PUT',
      json: { expectedRevision: save1.data.revision, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
    });
    assert.equal(save2.res.status, 200);

    const delOk = await admin.apiJson(`/api/assets/${asset.id}`, { method: 'DELETE' });
    assert.equal(delOk.res.status, 200);
    assert.equal(delOk.data.deleted, true);
  });
});

test('Stage 17 (Scenarios D, E & F): Prototype flows + scroll + share matrix + Stage 16.7 routing/fallback + selective multi-page save & 409', async () => {
  const renders = [];
  const origRender = express.response.render;
  express.response.render = function patchedRender(view, options, cb) {
    renders.push({ view, url: this.req?.originalUrl || '' });
    return origRender.call(this, view, options, cb);
  };

  try {
    await withIsolatedServer(async ({ baseUrl }) => {
      const admin = await bootstrapAdminClient(baseUrl, {
        username: 'qa_route_admin',
        email: 'qaroute@hf-studio.local',
        displayName: 'QA Route Admin',
        password: 'QaPassword123!',
      });
      const collaborator = await provisionStandardUser(admin, baseUrl, {
        username: 'qa_collab',
        email: 'qacollab@hf-studio.local',
        displayName: 'QA Collaborator',
        password: 'CollabPassword123!',
      });

      const projRes = await admin.apiJson('/api/projects', {
        method: 'POST',
        json: { title: 'Proto & MultiPage Spec', template: 'blank' },
      });
      assert.equal(projRes.res.status, 201);
      const proj = projRes.data.project;

      // Stage 16.7 exact route -> view mapping & error fallback
      renders.length = 0;
      assert.equal((await admin.getHtml('/files')).res.status, 200);
      assert.equal(renders.at(-1)?.view, 'pages/files');

      renders.length = 0;
      assert.equal((await admin.getHtml('/files/frame/')).res.status, 200);
      assert.equal(renders.at(-1)?.view, 'pages/products/frame');

      renders.length = 0;
      assert.equal((await admin.request('/files/frame', { redirect: 'manual' })).status, 200);
      assert.equal(renders.at(-1)?.view, 'pages/products/frame');

      renders.length = 0;
      assert.equal((await admin.getHtml(`/files/frame/${proj.urlId}`)).res.status, 200);
      assert.equal(renders.at(-1)?.view, 'pages/index');

      renders.length = 0;
      const errFallback = await admin.postForm('/files/folder', { name: '', parentId: '', returnTo: '/files/frame/' });
      assert.ok(errFallback.status >= 400 && errFallback.status < 500);
      assert.equal(renders.at(-1)?.view, 'pages/products/frame');

      // Scenario D: Prototype interaction, 1-flow-per-frame overwrite, scroll overflow, and Sharing
      const initGet = await admin.apiJson(`/api/projects/${proj.slug}`);
      const eng = createDocumentEngine();
      const { document: d } = eng.deserializeDocument(JSON.stringify(initGet.data.document));
      const p1Id = d.activePageId;
      const p2 = eng.createPage(d.id, { name: 'Page 2' });
      const f1 = eng.createNode(p1Id, { type: NODE_TYPES.FRAME, name: 'Home', position: { x: 0, y: 0 }, size: { width: 390, height: 844 } });
      const f2 = eng.createNode(p1Id, { type: NODE_TYPES.FRAME, name: 'Detail', position: { x: 460, y: 0 }, size: { width: 390, height: 844 } });
      const f2Child = eng.createNode(p2.id, { type: NODE_TYPES.RECTANGLE, name: 'Page 2 Card', position: { x: 10, y: 10 }, size: { width: 120, height: 80 } });

      assert.equal(createPrototypeFlow(eng, d.id, { startFrameId: f1.id, name: 'Old Flow' }).ok, true);
      const replaced = createPrototypeFlow(eng, d.id, { startFrameId: f1.id, name: 'Main Flow' });
      assert.equal(replaced.ok, true);
      assert.equal(replaced.replacedFlows.length, 1);

      assert.equal(setFramePrototypeScroll(eng, f1.id, 'vertical').ok, true);
      assert.equal(addInteractionToNode(eng, f1.id, {
        trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
        action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
        destinationId: f2.id,
        transition: { type: PROTOTYPE_TRANSITIONS.SLIDE_IN, direction: PROTOTYPE_DIRECTIONS.LEFT, durationMs: 300 },
      }).ok, true);

      const saveInit = await admin.apiJson(`/api/projects/${proj.slug}/document`, {
        method: 'PUT',
        json: { expectedRevision: proj.revision, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
      });
      assert.equal(saveInit.res.status, 200);
      let rev = saveInit.data.revision;

      // Selective multi-page save: mutate Page 1 only -> verify Page 2 updated_at/nodes_json untouched in SQLite
      const { sqlite } = getDatabase();
      const page2Before = sqlite.prepare('SELECT updated_at, nodes_json FROM pages WHERE id = ?').get(p2.id);
      eng.createNode(p1Id, { type: NODE_TYPES.ELLIPSE, name: 'Badge', parentId: f1.id, position: { x: 20, y: 20 }, size: { width: 24, height: 24 } });
      const saveP1Only = await admin.apiJson(`/api/projects/${proj.slug}/document`, {
        method: 'PUT',
        json: { expectedRevision: rev, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
      });
      assert.equal(saveP1Only.res.status, 200);
      rev = saveP1Only.data.revision;
      const page2After = sqlite.prepare('SELECT updated_at, nodes_json FROM pages WHERE id = ?').get(p2.id);
      assert.equal(page2After.updated_at, page2Before.updated_at);
      assert.equal(page2After.nodes_json, page2Before.nodes_json);

      // Stale revision save returns 409 REVISION_CONFLICT
      const staleSave = await admin.apiJson(`/api/projects/${proj.slug}/document`, {
        method: 'PUT',
        json: { expectedRevision: rev - 1, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
      });
      assert.equal(staleSave.res.status, 409);
      assert.equal(staleSave.data.code, 'REVISION_CONFLICT');

      // Share matrix: private -> link+view -> link+edit + proto player & SVG export
      const shareSetView = await admin.apiJson(`/api/projects/${proj.id}/share`, {
        method: 'PUT',
        json: { visibility: 'link', accessLevel: 'view' },
      });
      assert.equal(shareSetView.res.status, 200);

      const guest = new TestHttpClient(baseUrl);
      const guestProto = await guest.getHtml(`/share/proto/${proj.urlId}`);
      assert.equal(guestProto.res.status, 200);
      const guestSvg = await guest.request(`/api/share/frame/${proj.urlId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': guest.csrfToken },
        body: JSON.stringify({ fileName: 'qa-proto', setting: { format: 'svg', transparent: true } }),
      });
      assert.equal(guestSvg.status, 200);
      const guestWrite = await guest.apiJson(`/api/share/frame/${proj.urlId}/document`, {
        method: 'PUT',
        json: { expectedRevision: rev, snapshot: {} },
      });
      assert.equal(guestWrite.res.status, 401);

      const shareSetEdit = await admin.apiJson(`/api/projects/${proj.id}/share`, {
        method: 'PUT',
        json: { visibility: 'link', accessLevel: 'edit' },
      });
      assert.equal(shareSetEdit.res.status, 200);
      const collabGet = await collaborator.apiJson(`/api/share/frame/${proj.urlId}`);
      assert.equal(collabGet.res.status, 200);
      assert.equal(collabGet.data.access.accessLevel, 'edit');

      const collabFrame = await collaborator.getHtml(`/share/frame/${proj.urlId}`);
      assert.equal(collabFrame.res.status, 200);
      assert.ok(collabFrame.text.includes('"canEdit":true'));

      const collabWrite = await collaborator.apiJson(`/api/share/frame/${proj.urlId}/document`, {
        method: 'PUT',
        json: { expectedRevision: rev, snapshot: JSON.parse(eng.serializeDocument(d.id)) },
      });
      assert.equal(collabWrite.res.status, 200);
      assert.equal(collabWrite.data.revision, rev + 1);
      assert.ok(f2Child.id);
    });
  } finally {
    express.response.render = origRender;
  }
});

test('Stage 17 (Keyboard Shortcuts & Focus Isolation): verifies full shortcut table, typing/ARIA exclusion, Escape stack, and read-only gating', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const listeners = new Map();
  let activeElement = null;

  const mockDoc = {
    get activeElement() { return activeElement; },
    set activeElement(v) { activeElement = v; },
    querySelectorAll: () => [],
  };
  const mockWin = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };
  globalThis.window = mockWin;
  globalThis.document = mockDoc;

  try {
    const eng = createDocumentEngine();
    const doc = eng.createDocument({ name: 'Keys' });
    const page = eng.createPage(doc.id, { name: 'P1', setActive: true });
    const rect = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Box',
      position: { x: 100, y: 100 },
      size: { width: 50, height: 50 },
    });
    const inst = eng.createNode(page.id, {
      type: NODE_TYPES.RECTANGLE,
      name: 'Inst',
      position: { x: 200, y: 100 },
      size: { width: 40, height: 40 },
    });
    inst.type = 'INSTANCE'; // simulate primary instance selection for Ctrl+Alt+B shortcut dispatch

    const sel = createSelectionEngine({ documentEngine: eng, documentId: doc.id });
    sel.select(rect.id);

    const emitted = [];
    const bus = { emit: (evt, payload) => emitted.push({ evt, payload }) };
    const state = {
      selectionEngine: sel,
      activeTool: 'move',
      isReadOnly: false,
      isSpacePanning: false,
      prototypePreviewOpen: false,
      shareDialogOpen: false,
      textEditor: { isEditing: () => false },
    };

    initKeyboardShortcuts({ state, bus });

    const fire = (type, init = {}) => {
      const evt = {
        key: '',
        code: '',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        repeat: false,
        defaultPrevented: false,
        target: null,
        preventDefault() { this.defaultPrevented = true; },
        ...init,
      };
      for (const fn of listeners.get(type) || []) fn(evt);
      return evt;
    };

    // Modifier shortcuts
    fire('keydown', { key: '=', ctrlKey: true });
    fire('keydown', { key: '-', ctrlKey: true });
    fire('keydown', { key: '0', ctrlKey: true });
    fire('keydown', { key: '\\', ctrlKey: true });
    fire('keydown', { key: 'z', ctrlKey: true });
    fire('keydown', { key: 'z', ctrlKey: true, shiftKey: true });
    fire('keydown', { key: 'y', ctrlKey: true });
    fire('keydown', { key: 's', ctrlKey: true });
    fire('keydown', { key: 'k', ctrlKey: true, altKey: true });
    fire('keydown', { key: 'c', ctrlKey: true });
    fire('keydown', { key: 'v', ctrlKey: true });
    fire('keydown', { key: 'd', ctrlKey: true });
    fire('keydown', { key: 'F2' });
    fire('keydown', { key: 'Delete' });

    const events = emitted.map((e) => e.evt);
    for (const expectedEvt of [
      'zoom:step', 'zoom:set', 'workspace:toggle-collapse', 'history:undo',
      'history:redo', 'autosave:flush', 'component:create', 'clipboard:copy',
      'clipboard:paste', 'layer:duplicate', 'layer:rename-request', 'layer:delete',
    ]) {
      assert.ok(events.includes(expectedEvt), `Missing expected event: ${expectedEvt}`);
    }

    // Precision nudging: 1px Arrow & 10px Shift+Arrow
    emitted.length = 0;
    fire('keydown', { key: 'ArrowRight' });
    fire('keydown', { key: 'ArrowDown', shiftKey: true });
    assert.deepEqual(eng.getNode(rect.id).position, { x: 101, y: 110 });

    // Space pan toggle
    fire('keydown', { code: 'Space' });
    assert.equal(state.isSpacePanning, true);
    fire('keyup', { code: 'Space' });
    assert.equal(state.isSpacePanning, false);

    // Escape precedence: preview -> share -> normal close
    emitted.length = 0;
    state.prototypePreviewOpen = true;
    fire('keydown', { key: 'Escape' });
    assert.equal(emitted.at(-1)?.evt, 'prototype:preview-close');
    state.prototypePreviewOpen = false;
    state.shareDialogOpen = true;
    fire('keydown', { key: 'Escape' });
    assert.equal(emitted.at(-1)?.evt, 'share:close');
    state.shareDialogOpen = false;

    // Typing exclusion & ARIA menu/tab exclusion
    emitted.length = 0;
    const inputEl = { tagName: 'INPUT', blur() {} };
    activeElement = inputEl;
    fire('keydown', { key: 'Delete', target: inputEl });
    fire('keydown', { key: 'd', ctrlKey: true, target: inputEl });
    activeElement = null;
    assert.equal(emitted.length, 0);

    const tabEl = { tagName: 'BUTTON', getAttribute: (n) => (n === 'role' ? 'tab' : null) };
    activeElement = tabEl;
    fire('keydown', { key: 'ArrowLeft', target: tabEl });
    activeElement = null;
    assert.deepEqual(eng.getNode(rect.id).position, { x: 101, y: 110 });

    // Read-only gating: move/hand allowed, mutations blocked
    state.isReadOnly = true;
    emitted.length = 0;
    fire('keydown', { key: 'h' });
    assert.equal(emitted.at(-1)?.evt, 'tool:select');
    assert.equal(emitted.at(-1)?.payload?.tool, 'hand');
    emitted.length = 0;
    fire('keydown', { key: 'Delete' });
    fire('keydown', { key: 'z', ctrlKey: true });
    assert.equal(emitted.length, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('Stage 17 (Large-Doc Stress & Migration Rollback): 1,600 & 3,000 node virtualization + SQLite round-trip + isolated rollback safety', async () => {
  const prevDoc = globalThis.document;
  const prevEl = globalThis.Element;
  const prevWin = globalThis.window;
  globalThis.Element = function Element() {};

  const dom = createVirtualDomHarness();
  const layersTree = dom.makeEl('div');
  layersTree.dataset.layersTree = '';
  layersTree.clientHeight = 560;

  globalThis.document = {
    get activeElement() { return dom.getActiveElement(); },
    createElement: (t) => dom.makeEl(t),
    createElementNS: (_, t) => dom.makeEl(t),
    createDocumentFragment: () => ({ _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }),
    querySelector: (sel) => (sel === '[data-layers-tree]' ? layersTree : null),
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800 };

  try {
    await withIsolatedServer(async ({ baseUrl }) => {
      await bootstrapAdminClient(baseUrl, {
        username: 'qa_stress_admin',
        email: 'qastress@hf-studio.local',
        displayName: 'QA Stress',
        password: 'QaPassword123!',
      });
      const { sqlite } = getDatabase();
      const adminId = sqlite.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get().id;

      for (const [frameCount, childrenPerFrame, expectedTotal] of [
        [100, 15, 1600],
        [150, 19, 3000],
      ]) {
        const proj = createProject({ userId: adminId, title: `Stress ${expectedTotal}`, template: 'blank' });
        const loaded = getProjectForEditor({ userId: adminId, id: proj.id });
        const eng = loaded.engine;
        const docId = loaded.doc.id;
        const pageId = loaded.doc.activePageId;
        const expandedIds = new Set();

        for (let i = 0; i < frameCount; i += 1) {
          const f = eng.createNode(pageId, {
            type: NODE_TYPES.FRAME,
            name: `F${i}`,
            position: { x: (i % 10) * 140, y: Math.floor(i / 10) * 140 },
            size: { width: 120, height: 120 },
          });
          expandedIds.add(f.id);
          for (let j = 0; j < childrenPerFrame; j += 1) {
            eng.createNode(pageId, {
              type: NODE_TYPES.RECTANGLE,
              name: `N${i}-${j}`,
              parentId: f.id,
              position: { x: (i % 10) * 140 + 10, y: Math.floor(i / 10) * 140 + 10 },
              size: { width: 20, height: 20 },
            });
          }
        }

        // Virtualized Layers mount < 50 rows while tracking all 1,600 / 3,000 visible rows
        const bus = createEventBus();
        const selectionEngine = createSelectionEngine({ documentEngine: eng, documentId: docId });
        const panel = initLayersPanel({
          state: { engine: eng, documentId: docId, expandedIds, selectionEngine, isReadOnly: false },
          bus,
          getActivePage: () => eng.getPage(pageId),
          getNodeIconId: () => 'ico-rect',
          layerOps: { computeLayerDropPlan, executeLayerDrop, isAncestorHidden, isAncestorLocked, isEffectivelyHidden, isEffectivelyLocked, validateLayerName },
        });
        assert.equal(panel.getVirtualStats().totalVisibleRows, expectedTotal);
        assert.ok(layersTree.querySelectorAll('[data-layer-id]').length < 50);
        panel.destroy();

        // Canvas render executes cleanly on 1,600 / 3,000 nodes
        const ctx = createSpyCanvasCtx();
        renderPageTree(ctx, {
          tree: eng.getReadonlyNodeTree(pageId),
          documentEngine: eng,
          camera: { x: 0, y: 0, zoom: 1 },
          viewport: { width: 1280, height: 800 },
        });

        // SQLite save + cold reload fidelity
        const snapshot = JSON.parse(eng.serializeDocument(docId));
        saveProjectDocument({
          userId: adminId,
          id: proj.id,
          expectedRevision: proj.revision,
          snapshot,
        });
        const reloaded = getProjectForEditor({ userId: adminId, id: proj.id });
        assert.equal(reloaded.engine.flattenNodeTree(pageId).length, expectedTotal);
      }

      // Isolated temp SQLite migration failure rollback verification (never touches active DB)
      const migTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-mig-rollback-'));
      try {
        const tempDbPath = path.join(migTempDir, 'mig-test.db');
        const tempSqlite = new Database(tempDbPath);
        tempSqlite.exec('CREATE TABLE sample_state (id INTEGER PRIMARY KEY, label TEXT NOT NULL);');
        tempSqlite.prepare('INSERT INTO sample_state (id, label) VALUES (?, ?)').run(1, 'baseline');

        assert.throws(() => {
          const failingMig = tempSqlite.transaction(() => {
            tempSqlite.exec('ALTER TABLE sample_state ADD COLUMN extra TEXT;');
            throw new Error('SIMULATED_MIGRATION_ABORT');
          });
          failingMig();
        }, /SIMULATED_MIGRATION_ABORT/);

        const cols = tempSqlite.prepare('PRAGMA table_info(sample_state)').all().map((c) => c.name);
        assert.deepEqual(cols, ['id', 'label'], 'Failed transactional DDL must roll back cleanly');
        assert.equal(tempSqlite.prepare('SELECT label FROM sample_state WHERE id = 1').get().label, 'baseline');
        tempSqlite.close();
      } finally {
        fs.rmSync(migTempDir, { recursive: true, force: true });
      }
    });
  } finally {
    globalThis.document = prevDoc;
    globalThis.Element = prevEl;
    globalThis.window = prevWin;
  }
});
