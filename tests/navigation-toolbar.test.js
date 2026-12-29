import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EDITOR_TOOLS,
  EDITOR_TOOL_GROUPS,
  computeToolbarOverflowSplit,
  getToolById,
  isPlaceholderTool,
  matchToolShortcut,
} from '../packages/shared/src/index.js';
import {
  createDocumentEngine,
  createInitialDocument,
} from '../packages/document-engine/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

test('Tool registry: 11 actual tools grouped canonically with single shortcut source and zero fabricated tools', () => {
  assert.equal(EDITOR_TOOLS.length, 11);
  const ids = EDITOR_TOOLS.map((t) => t.id);
  assert.deepEqual(ids, [
    'move',
    'hand',
    'frame',
    'section',
    'rectangle',
    'ellipse',
    'line',
    'arrow',
    'pen',
    'text',
    'comment',
  ]);
  assert.equal(ids.includes('pencil'), false);

  // Grouping covers every tool exactly once
  const flattened = EDITOR_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.id));
  assert.deepEqual(flattened, ids);

  // Status accuracy: Stage 07 drawing, Stage 09 Text, and Stage 13 Pen tools are active; future tools remain explicitly placeholder
  for (const id of ['move', 'hand', 'frame', 'section', 'rectangle', 'ellipse', 'line', 'arrow', 'pen', 'text']) {
    assert.equal(isPlaceholderTool(id), false, `Expected ${id} to be active`);
    assert.equal(getToolById(id)?.status, 'active');
  }
  for (const id of ['comment']) {
    assert.equal(isPlaceholderTool(id), true, `Expected ${id} to be placeholder`);
    assert.equal(getToolById(id)?.status, 'placeholder');
  }

  // Shortcut resolution covers every single tool
  assert.equal(matchToolShortcut('v')?.id, 'move');
  assert.equal(matchToolShortcut('h')?.id, 'hand');
  assert.equal(matchToolShortcut('f')?.id, 'frame');
  assert.equal(matchToolShortcut('s', { shiftKey: true })?.id, 'section');
  assert.equal(matchToolShortcut('r')?.id, 'rectangle');
  assert.equal(matchToolShortcut('o')?.id, 'ellipse');
  assert.equal(matchToolShortcut('l')?.id, 'line');
  assert.equal(matchToolShortcut('l', { shiftKey: true })?.id, 'arrow');
  assert.equal(matchToolShortcut('p')?.id, 'pen');
  assert.equal(matchToolShortcut('t')?.id, 'text');
  assert.equal(matchToolShortcut('c')?.id, 'comment');
  assert.equal(matchToolShortcut('s', { shiftKey: false }), null);
});

test('Bottom toolbar overflow split: preserves all tools without shrinking, wrapping, or losing items across resize widths', () => {
  const allIds = EDITOR_TOOLS.map((t) => t.id);

  // Wide viewport: all 11 fit inline, zero overflow
  const wide = computeToolbarOverflowSplit({ availableWidth: 800 });
  assert.deepEqual(wide.visibleIds, allIds);
  assert.equal(wide.overflowTools.length, 0);

  // Medium viewport: subset inline, remainder in overflow
  const medium = computeToolbarOverflowSplit({ availableWidth: 320 });
  assert.ok(medium.visibleIds.length > 0 && medium.visibleIds.length < allIds.length);
  assert.ok(medium.overflowTools.length > 0);
  assert.deepEqual(
    [...medium.visibleIds, ...medium.overflowTools.map((t) => t.id)],
    allIds,
  );

  // Narrow viewport: fewer inline, more in overflow
  const narrow = computeToolbarOverflowSplit({ availableWidth: 160 });
  assert.ok(narrow.visibleIds.length < medium.visibleIds.length);
  assert.deepEqual(
    [...narrow.visibleIds, ...narrow.overflowTools.map((t) => t.id)],
    allIds,
  );

  // Very narrow viewport: zero inline, all 11 safely placed in overflow
  const tiny = computeToolbarOverflowSplit({ availableWidth: 20 });
  assert.equal(tiny.visibleIds.length, 0);
  assert.deepEqual(tiny.overflowTools.map((t) => t.id), allIds);
});

test('SSR Left Navigation & Bottom Toolbar: vertical 3 tabs, File default active with Engine Pages/Layers, placeholders, root overflow menu, zero inline attrs', async () => {
  await withIsolatedServer(async ({ baseUrl }) => {
    const client = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(client, { title: 'Content', template: 'showcase' });
    const { res, text: html } = await client.getHtml(project.editorUrl);
    assert.equal(res.status, 200);

    // 1. Vertical left navigation with 3 tabs; File active by default
    assert.match(html, /data-component="left-nav"/);
    assert.match(html, /data-tab-group="leftnav"[\s\S]*?aria-orientation="vertical"/);
    assert.match(html, /data-leftnav-tab="file"[\s\S]*?aria-selected="true"/);
    assert.match(html, /data-leftnav-tab="agent"[\s\S]*?aria-selected="false"/);
    assert.match(html, /data-leftnav-tab="html-to-design"[\s\S]*?aria-selected="false"/);

    // 2. Panels: File visible, Agent & HTML to Design hidden by default
    const filePanelMatch = html.match(/<div[^>]*id="leftnav-panel-file"[^>]*>/);
    const agentPanelMatch = html.match(/<div[^>]*id="leftnav-panel-agent"[^>]*>/);
    const htmlPanelMatch = html.match(/<div[^>]*id="leftnav-panel-html-to-design"[^>]*>/);
    assert.ok(filePanelMatch && !/\bhidden\b/.test(filePanelMatch[0]));
    assert.ok(agentPanelMatch && /\bhidden\b/.test(agentPanelMatch[0]));
    assert.ok(htmlPanelMatch && /\bhidden\b/.test(htmlPanelMatch[0]));

    // 3. File Pages & Layers match Document Engine DEC-010 order and SSR serialized document IDs
    const engine = createDocumentEngine();
    const doc = createInitialDocument(engine);
    const renderedPageNames = [...html.matchAll(/<span class="page-row-label">([^<]+)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(renderedPageNames, doc.pageIds.map((pid) => engine.getPage(pid).name));

    const ssrBootstrapMatch = html.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(ssrBootstrapMatch);
    const ssrEngine = createDocumentEngine();
    const ssrDeserialized = ssrEngine.deserializeDocument(JSON.parse(ssrBootstrapMatch[1].replace(/\\u003c/g, '<')));
    const ssrDoc = ssrEngine.getDocument(ssrDeserialized.document.id);

    const renderedPageIds = [...html.matchAll(/data-page-id="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(renderedPageIds, ssrDoc.pageIds);

    const expectedLayerNames = engine.flattenNodeTree(doc.activePageId).map((e) => e.node.name);
    const expectedSsrLayerIds = ssrEngine.flattenNodeTree(ssrDoc.activePageId).map((e) => e.node.id);
    const actualSsrLayerNames = ssrEngine.flattenNodeTree(ssrDoc.activePageId).map((e) => e.node.name);
    const renderedLayerIds = [...html.matchAll(/data-layer-id="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(renderedLayerIds, expectedSsrLayerIds);
    assert.deepEqual(actualSsrLayerNames, expectedLayerNames);

    // 4. Agent placeholder remains Not connected; HTML-to-Design slot hosts Stage 19 Web to Frame UI
    assert.match(html, /data-agent-panel-root/);
    assert.match(html, /Gemini API/);
    assert.match(html, /Not connected/);
    assert.match(html, /data-html-to-design-root/);
    assert.match(html, /data-web-to-frame-panel/);
    assert.match(html, /data-wtf-url-input/);
    assert.match(html, /data-menu-action="open-web-to-frame"/);
    assert.match(html, /data-component="web-to-frame-modal"/);

    // 5. Bottom toolbar renders 6 canonical functional groups covering all 11 tools + More overflow trigger
    const { TOOLBAR_GROUPS } = await import('../packages/shared/src/index.js');
    const toolbarMatch = html.match(/<nav[^>]*data-component="bottom-toolbar"[\s\S]*?<\/nav>/);
    assert.ok(toolbarMatch);
    const renderedGroups = [...toolbarMatch[0].matchAll(/data-toolbar-group="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(renderedGroups, TOOLBAR_GROUPS.map((g) => g.id));
    assert.deepEqual(
      TOOLBAR_GROUPS.flatMap((g) => g.tools.map((t) => t.id)),
      EDITOR_TOOLS.map((t) => t.id),
    );
    // Multi-tool groups expose dedicated chevron triggers; single-tool groups do not
    const chevronTriggers = [...toolbarMatch[0].matchAll(/data-group-trigger="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(chevronTriggers, ['selection', 'containers', 'shapes']);
    assert.match(toolbarMatch[0], /data-action="toggle-toolbar-overflow"/);
    assert.match(toolbarMatch[0], /aria-controls="bottom-toolbar-overflow-menu"/);

    // 6. Group menu and overflow menu mounted at document root OUTSIDE <main class="hf-fig-canvas-viewport">
    const mainCloseIdx = html.indexOf('</main>');
    const groupMenuIdx = html.indexOf('id="bottom-toolbar-group-menu"');
    const overflowIdx = html.indexOf('id="bottom-toolbar-overflow-menu"');
    assert.ok(mainCloseIdx > 0 && groupMenuIdx > mainCloseIdx, 'Group dropdown menu must be outside overflow:hidden canvas viewport');
    assert.ok(mainCloseIdx > 0 && overflowIdx > mainCloseIdx, 'Overflow menu must be outside overflow:hidden canvas viewport');

    // 7. Single primary workspace collapse toggle inside workspace (aligned with File header / floating popup when collapsed), zero duplicate sidebar toggles
    assert.equal((html.match(/data-action="toggle-workspace"/g) || []).length, 1);
    assert.equal((html.match(/data-action="toggle-sidebar"/g) || []).length, 0);
    const topbarHtml = html.match(/<header[^>]*class="hf-fig-topbar"[\s\S]*?<\/header>/)?.[0] || '';
    const workspaceStart = html.indexOf('class="hf-fig-workspace"');
    const toggleIdx = html.indexOf('data-action="toggle-workspace"');
    const resizerLeftIdx = html.indexOf('data-panel-resizer="left"');
    assert.equal(topbarHtml.includes('data-action="toggle-workspace"'), false);
    assert.ok(workspaceStart > 0 && toggleIdx > workspaceStart && toggleIdx < resizerLeftIdx, 'Expected toggle button inside .hf-fig-workspace before left resizer');
    assert.match(html, /aria-controls="left-nav-panel left-sidebar-panel right-inspector-panel"/);
    assert.match(html, /id="left-nav-panel"/);
    assert.match(html, /id="left-sidebar-panel"/);
    assert.match(html, /id="right-inspector-panel"/);
    assert.match(html, /id="ico-sidebar-expand"/);
    assert.match(html, /data-panel-resizer="left"/);
    assert.match(html, /data-panel-resizer="right"/);
    assert.match(html, /id="ico-check"/);
    assert.equal(/\sstyle="/i.test(html), false);
    assert.equal(/\son[a-z]+="/i.test(html), false);

    // 8. Static serving of updated modules
    for (const url of [
      '/packages/shared/src/index.js',
      '/packages/shared/src/tools.js',
      '/static/js/core/workspaceLayout.js',
      '/static/js/components/bottomToolbar.js',
    ]) {
      const modRes = await fetch(`${baseUrl}${url}`);
      assert.equal(modRes.status, 200, `Expected 200 OK for ${url}`);
    }
  });
});
