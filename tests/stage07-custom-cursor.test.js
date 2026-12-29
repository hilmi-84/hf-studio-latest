import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  CURSOR_HOTSPOT,
  CURSOR_SIZE,
  SELECTION_HANDLE_IDS,
  buildResizeCursorSvg,
  buildRotateCursorSvg,
  buildSvgCursorValue,
  clearCustomCursorCache,
  getCustomHandleCursor,
  getCustomResizeCursor,
  getCustomRotateCursor,
  getResizeCursorAngle,
} from '../packages/editor-core/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

test('Custom cursor system: all 8 resize handles emit valid data-URI SVG cursors with center hotspot', () => {
  clearCustomCursorCache();
  assert.equal(CURSOR_SIZE, 24);
  assert.deepEqual(CURSOR_HOTSPOT, { x: 12, y: 12 });

  const expectedFallbacks0 = {
    e: 'ew-resize',
    w: 'ew-resize',
    n: 'ns-resize',
    s: 'ns-resize',
    nw: 'nwse-resize',
    se: 'nwse-resize',
    ne: 'nesw-resize',
    sw: 'nesw-resize',
  };

  for (const handle of SELECTION_HANDLE_IDS) {
    const desc = getCustomResizeCursor(handle, 0);
    assert.equal(desc.type, 'resize');
    assert.equal(desc.handle, handle);
    assert.equal(desc.fallback, expectedFallbacks0[handle]);
    assert.deepEqual(desc.hotspot, { x: 12, y: 12 });
    assert.ok(desc.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">'));
    assert.ok(desc.svg.includes('</svg>'));
    assert.match(desc.cssValue, /^url\("data:image\/svg\+xml,[^"]+"\) 12 12, (ew|ns|nwse|nesw)-resize$/);
    // Ensure URI encodes # cleanly for cross-browser SVG cursor support
    assert.equal(desc.cssValue.includes('#'), false);
  }

  // Invalid handle falls back safely
  const invalid = getCustomResizeCursor('bogus', 45);
  assert.equal(invalid.type, 'default');
  assert.equal(invalid.cssValue, 'default');
});

test('Custom cursor system: continuous arbitrary rotation angles rotate SVG accurately (not only 45°/90°)', () => {
  const testAngles = [
    { rot: 0, handle: 'e', expected: 0 },
    { rot: 17, handle: 'e', expected: 17 },
    { rot: 33, handle: 'n', expected: 123 },
    { rot: 45, handle: 'e', expected: 45 },
    { rot: 90, handle: 'n', expected: 0 },
    { rot: 127, handle: 'se', expected: 172 },
    { rot: 180, handle: 'nw', expected: 45 },
    { rot: 270, handle: 'e', expected: 90 },
    { rot: -23, handle: 'e', expected: 157 },
    { rot: -45, handle: 'se', expected: 0 },
    { rot: 395, handle: 'e', expected: 35 },
  ];

  for (const { rot, handle, expected } of testAngles) {
    assert.equal(getResizeCursorAngle(handle, rot), expected, `angle handle=${handle} rot=${rot}`);
    const desc = getCustomResizeCursor(handle, rot);
    assert.equal(desc.angleDeg, expected);
    assert.ok(
      desc.svg.includes(`transform="rotate(${expected} 12 12)"`),
      `SVG must rotate to ${expected}° for handle=${handle} rot=${rot}`,
    );
  }

  // Cache reuse returns identical CSS string for equivalent symmetric angles
  const a = getCustomResizeCursor('e', 30);
  const b = getCustomResizeCursor('w', 210);
  assert.equal(a.cssValue, b.cssValue);

  // Active state uses HF Fig accent stroke distinct from idle state
  const idleSvg = buildResizeCursorSvg(33, { active: false });
  const activeSvg = buildResizeCursorSvg(33, { active: true });
  assert.notEqual(idleSvg, activeSvg);
  assert.ok(activeSvg.includes('#0D99FF'));
});

test('Custom cursor system: rotation cursor supports idle/active states and continuous angles; endpoints remain move', () => {
  const idle = getCustomRotateCursor(0, { active: false });
  const active = getCustomRotateCursor(37, { active: true });

  assert.equal(idle.type, 'rotate');
  assert.equal(idle.fallback, 'grab');
  assert.match(idle.cssValue, /^url\("data:image\/svg\+xml,[^"]+"\) 12 12, grab$/);
  assert.ok(idle.svg.includes('transform="rotate(0 12 12)"'));

  assert.equal(active.type, 'rotate');
  assert.equal(active.fallback, 'grabbing');
  assert.match(active.cssValue, /^url\("data:image\/svg\+xml,[^"]+"\) 12 12, grabbing$/);
  assert.ok(active.svg.includes('transform="rotate(37 12 12)"'));
  assert.ok(active.svg.includes('#0D99FF'));

  // Negative/overflow rotation angles normalize to [0, 360)
  const negRot = buildRotateCursorSvg(-30);
  assert.ok(negRot.includes('transform="rotate(330 12 12)"'));

  // Hotspot clamping
  const clamped = buildSvgCursorValue('<svg></svg>', 'auto', { x: 99, y: -5 });
  assert.ok(clamped.endsWith(') 23 0, auto'));

  // Endpoint handles remain untouched (preserving Line & Arrow endpoint editing)
  assert.equal(getCustomHandleCursor('endpoint-start').cssValue, 'move');
  assert.equal(getCustomHandleCursor('endpoint-end').cssValue, 'move');
  assert.equal(getCustomHandleCursor('rotate', 20, { isTransforming: true }).fallback, 'grabbing');
  assert.match(getCustomHandleCursor('nw', 19).cssValue, /^url\("data:image\/svg\+xml,/);
});

test('Custom cursor contracts: editor.css, selectionOverlay.js, and viewport.js use single source of truth & clean up on all exits', async () => {
  const [css, overlaySrc, viewportSrc] = await Promise.all([
    fs.readFile('apps/web/public/css/editor.css', 'utf8'),
    fs.readFile('apps/web/public/js/editor/selectionOverlay.js', 'utf8'),
    fs.readFile('apps/web/public/js/editor/viewport.js', 'utf8'),
  ]);

  // No hardcoded OS directional resize or grab/grabbing cursors on selection handles in CSS
  assert.doesNotMatch(css, /\.selection-handle\.[a-z]+\s*\{[^}]*cursor:/);
  assert.doesNotMatch(css, /\.selection-rotate-handle\s*\{[^}]*cursor:/);
  assert.doesNotMatch(css, /\.selection-overlay\.is-transforming\s+\.selection-rotate-handle/);

  // Active drag persistence rule remains intact
  assert.match(css, /\.hf-fig-canvas-viewport\.is-dragging-cursor,\s*\.hf-fig-canvas-viewport\.is-dragging-cursor \*/);

  // Endpoint handle styles remain intact (zero regression to Line/Arrow endpoint editing)
  assert.match(css, /\.selection-endpoint-handle\s*\{[^}]*cursor:\s*move;/);
  assert.match(css, /\.selection-endpoint-handle\.is-arrow-end/);

  // selectionOverlay.js assigns custom SVG descriptors dynamically
  assert.match(overlaySrc, /getCustomResizeCursor\(/);
  assert.match(overlaySrc, /getCustomRotateCursor\(/);
  assert.match(overlaySrc, /getCustomHandleCursor\('endpoint-start'\)\.cssValue/);
  assert.match(overlaySrc, /getCustomHandleCursor\('endpoint-end'\)\.cssValue/);

  // viewport.js locks custom cursor on drag and clears on finish/Escape/pointercancel/lostpointercapture/blur/workspace collapse
  assert.match(viewportSrc, /getCustomResizeCursor\(handle,\s*rotationDeg,\s*\{\s*active:\s*true\s*\}\)\.cssValue/);
  assert.match(viewportSrc, /getCustomRotateCursor\((?:rotationDeg|liveRotation),\s*\{\s*active:\s*true\s*\}\)\.cssValue/);
  assert.match(viewportSrc, /clearActiveGestureCursor\(\)/);
  assert.match(viewportSrc, /window\.addEventListener\('pointercancel', onPointerCancel\)/);
  assert.match(viewportSrc, /window\.addEventListener\('lostpointercapture', onLostPointerCapture/);
  assert.match(viewportSrc, /window\.addEventListener\('blur', onWindowBlur\)/);
  assert.match(viewportSrc, /bus\.on\('overlay:close-all'/);
  assert.match(viewportSrc, /bus\.on\('workspace:layout-changed'[\s\S]*clearActiveGestureCursor\(\)/);
});

test('Custom cursor server asset: cursorSystem.js is served live with 200 OK', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const res = await fetch(`${baseUrl}/packages/editor-core/src/selection/cursorSystem.js`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /export function getCustomResizeCursor/);
    assert.match(body, /export function getCustomRotateCursor/);

    const client = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(client, { title: 'Cursor Check', template: 'blank' });
    const { res: pageRes, text: html } = await client.getHtml(project.editorUrl);
    assert.equal(pageRes.status, 200);
    assert.doesNotMatch(html, /\sstyle="/);
    assert.doesNotMatch(html, /\son[a-z]+=/i);
    // Line/Arrow endpoint handles still present
    assert.match(html, /data-endpoint-handle="start"/);
    assert.match(html, /data-endpoint-handle="end"/);
  });
});
