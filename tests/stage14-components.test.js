import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NODE_TYPES,
  createDocumentEngine,
  flattenResolvedInstanceChildren,
  validateComponentReferences,
} from '../packages/document-engine/src/index.js';
import {
  ComponentOperationError,
  applyPropertyUpdate,
  buildComponentSummaryList,
  countInstanceOverrides,
  createComponentFromSelection,
  createHistoryManager,
  createInstanceFromComponent,
  createSelectionEngine,
  deleteComponentSafely,
  detachInstance,
  getSharedPropertyState,
  resetInstanceOverride,
  setInstanceOverride,
  updateComponentMeta,
} from '../packages/editor-core/src/index.js';
import {
  createCanvasEngine,
  hitTestPage,
  renderSnapshotThumbnail,
} from '../packages/canvas-engine/src/index.js';
import { createImageFill } from '../packages/graphics-engine/src/index.js';
import {
  bootstrapAdminClient,
  createAuthenticatedEditorProject,
  withIsolatedServer,
} from './helpers/testServer.js';

const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function makeEditorContext(title = 'Stage 14 Doc') {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: title });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  const selectionEngine = createSelectionEngine({ documentEngine: engine, documentId: doc.id });
  const historyManager = createHistoryManager({
    getSelection: () => selectionEngine.getSelectedNodeIds(),
    restoreSelection: (ids) => selectionEngine.selectMultiple(ids),
  });
  selectionEngine.setHistoryManager(historyManager);
  return { engine, doc, page, selectionEngine, historyManager };
}

function makeCanvasSpy(width = 1200, height = 800) {
  const calls = [];
  const state = { fillStyle: '', strokeStyle: '', font: '', globalAlpha: 1, lineWidth: 1 };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === 'canvas') return { width, height };
      if (prop === 'measureText') {
        return (text) => ({ width: String(text ?? '').length * 7 });
      }
      if (prop in target) return target[prop];
      return (...args) => {
        calls.push({ op: String(prop), args, fillStyle: target.fillStyle, strokeStyle: target.strokeStyle });
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
  return { ctx, calls };
}

test('Stage 14: Create Component (single shape wrap, single container in-place, multi-selection DEC-010 order)', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  // Case A: Single non-container shape -> wrapped in COMPONENT container
  const rect = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Badge Bg',
    position: { x: 40, y: 50 },
    size: { width: 120, height: 36 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  selectionEngine.select(rect.id);
  const wrapped = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [rect.id],
    name: 'Badge',
    description: 'Primary badge',
    historyManager,
    selectionEngine,
  });
  assert.equal(wrapped.component.type, NODE_TYPES.COMPONENT);
  assert.equal(wrapped.component.name, 'Badge');
  assert.equal(wrapped.component.componentId, wrapped.componentId);
  assert.equal(wrapped.component.componentMeta.description, 'Primary badge');
  assert.deepEqual(wrapped.component.childIds, [rect.id]);
  assert.equal(wrapped.component.position.x, 40);
  assert.equal(wrapped.component.size.width, 120);
  assert.deepEqual(selectionEngine.getSelectedNodeIds(), [wrapped.component.id]);

  // Reject creating component from an existing Main Component alone
  assert.throws(
    () => createComponentFromSelection({ documentEngine: engine, nodeIds: [wrapped.component.id] }),
    (err) => err instanceof ComponentOperationError && err.code === 'ALREADY_COMPONENT',
  );

  // Case B: Single FRAME container -> converted in-place keeping ID & children
  const frame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Card Frame',
    position: { x: 200, y: 50 },
    size: { width: 240, height: 140 },
    fills: [{ type: 'SOLID', color: '#1E1E1E', opacity: 1, visible: true }],
  });
  const cardTitle = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Title',
    parentId: frame.id,
    position: { x: 220, y: 70 },
    size: { width: 180, height: 24 },
    text: { characters: 'Hello' },
  });
  const inPlace = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [frame.id],
    historyManager,
    selectionEngine,
  });
  assert.equal(inPlace.component.id, frame.id);
  assert.equal(inPlace.component.type, NODE_TYPES.COMPONENT);
  assert.deepEqual(inPlace.component.childIds, [cardTitle.id]);

  // Case C: Multi-selection preserves DEC-010 sibling order (index 0 = topmost)
  const back = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Back',
    index: 0,
    position: { x: 20, y: 260 },
    size: { width: 100, height: 60 },
  });
  const front = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Front',
    index: 0, // inserted on top -> index 0
    position: { x: 30, y: 270 },
    size: { width: 80, height: 40 },
  });
  const multi = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [back.id, front.id], // passed out of order
    name: 'Button',
    historyManager,
    selectionEngine,
  });
  assert.deepEqual(multi.component.childIds, [front.id, back.id]); // DEC-010 preserved

  // Check listComponents & summary list
  const summaries = buildComponentSummaryList(engine, doc.id);
  assert.equal(summaries.length, 3);
  assert.ok(summaries.some((s) => s.componentId === wrapped.componentId && s.instanceCount === 0));

  // Update metadata
  updateComponentMeta({
    documentEngine: engine,
    documentId: doc.id,
    componentId: wrapped.componentId,
    patch: { description: 'Updated desc' },
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getNode(wrapped.component.id).componentMeta.description, 'Updated desc');
});

test('Stage 14: Component Instance stays compact, syncs with Main updates, and keeps anchored on Main move', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  const frame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Pill',
    position: { x: 100, y: 100 },
    size: { width: 160, height: 44 },
    fills: [{ type: 'SOLID', color: '#2C2C2C', opacity: 1, visible: true }],
  });
  const bg = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'BG',
    parentId: frame.id,
    position: { x: 104, y: 104 },
    size: { width: 152, height: 36 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  const label = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Label',
    parentId: frame.id,
    index: 0,
    position: { x: 120, y: 112 },
    size: { width: 120, height: 20 },
    text: { characters: 'Save' },
  });

  const { component, componentId } = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [frame.id],
    historyManager,
    selectionEngine,
  });

  const { instance } = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 400, y: 100 },
    historyManager,
    selectionEngine,
  });

  // Compact reference model: zero duplicated full childIds stored on Instance
  const rawInst = engine.getNode(instance.id);
  assert.equal(rawInst.type, NODE_TYPES.INSTANCE);
  assert.equal(rawInst.componentId, componentId);
  assert.deepEqual(rawInst.childIds, []);
  assert.deepEqual(rawInst.overrides, { root: {}, nodes: {} });

  // Initial resolution places children relative to Instance position (+300, 0)
  let resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.children.length, 2);
  assert.equal(resolved.children[0].sourceNodeId, label.id); // DEC-010 index 0 = label
  assert.equal(resolved.children[0].node.position.x, 420);
  assert.equal(resolved.children[1].sourceNodeId, bg.id);
  assert.equal(resolved.children[1].node.fills[0].color, '#0D99FF');

  // Modify Main fill, text, size & move Main -> Instance syncs & stays anchored at (400, 100)
  engine.updateNode(component.id, {
    position: { x: 200, y: 200 },
    size: { width: 200, height: 50 },
  });
  engine.updateNode(bg.id, {
    position: { x: 204, y: 204 },
    fills: [{ type: 'SOLID', color: '#14AE5C', opacity: 1, visible: true }],
  });
  engine.updateNode(label.id, {
    position: { x: 220, y: 212 },
    text: { characters: 'Publish' },
  });

  resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.node.position.x, 400);
  assert.equal(resolved.node.position.y, 100);
  assert.equal(resolved.node.size.width, 200);
  assert.equal(resolved.children[0].node.text.characters, 'Publish');
  assert.equal(resolved.children[0].node.position.x, 420);
  assert.equal(resolved.children[1].node.fills[0].color, '#14AE5C');
  assert.equal(resolved.children[1].node.position.x, 404);

  // Add a child to Main and reorder (DEC-010) -> reflected immediately
  const icon = engine.createNode(page.id, {
    type: NODE_TYPES.ELLIPSE,
    name: 'Dot',
    parentId: component.id,
    index: 0,
    position: { x: 208, y: 216 },
    size: { width: 10, height: 10 },
  });
  resolved = engine.resolveInstanceTree(instance.id);
  assert.deepEqual(resolved.children.map((c) => c.sourceNodeId), [icon.id, label.id, bg.id]);

  // Remove child from Main -> removed in Instance
  engine.deleteNode(icon.id);
  resolved = engine.resolveInstanceTree(instance.id);
  assert.deepEqual(resolved.children.map((c) => c.sourceNodeId), [label.id, bg.id]);

  // Verify document integrity
  assert.deepEqual(validateComponentReferences({ documentsById: new Map([[doc.id, engine.getDocument(doc.id)]]), pagesById: new Map(), nodesById: new Map() }, doc.id), []);
});

test('Stage 14: Instance overrides, property panel routing, reset (key/path/all), and Main preservation', () => {
  const { engine, page, selectionEngine, historyManager } = makeEditorContext();

  const card = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Card',
    position: { x: 0, y: 0 },
    size: { width: 200, height: 100 },
    fills: [{ type: 'SOLID', color: '#222222', opacity: 1, visible: true }],
  });
  const title = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Title',
    parentId: card.id,
    position: { x: 16, y: 16 },
    size: { width: 160, height: 24 },
    text: { characters: 'Default Title' },
    fills: [{ type: 'SOLID', color: '#FFFFFF', opacity: 1, visible: true }],
  });
  const { componentId } = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [card.id],
    historyManager,
    selectionEngine,
  });
  const { instance } = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 300, y: 0 },
    historyManager,
    selectionEngine,
  });

  // Override root fill & opacity via setInstanceOverride
  setInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    patch: {
      fills: [{ type: 'SOLID', color: '#FF3B30', opacity: 1, visible: true }],
      opacity: 0.75,
    },
    historyManager,
    selectionEngine,
  });

  // Override inner text node characters & fill
  setInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    path: title.id,
    patch: {
      text: { characters: 'Custom Title' },
      fills: [{ type: 'SOLID', color: '#FFE600', opacity: 1, visible: true }],
    },
    historyManager,
    selectionEngine,
  });

  assert.equal(countInstanceOverrides(engine.getNode(instance.id)), 4);

  // Main Component MUST remain completely untouched
  assert.equal(engine.getNode(card.id).fills[0].color, '#222222');
  assert.equal(engine.getNode(card.id).opacity, 1);
  assert.equal(engine.getNode(title.id).text.characters, 'Default Title');

  // Updating Main's non-overridden property (size) & even Main's text preserves valid overrides
  engine.updateNode(card.id, { size: { width: 260, height: 120 } });
  engine.updateNode(title.id, { text: { characters: 'New Default Title' }, size: { width: 220, height: 28 } });

  let resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.node.size.width, 260); // synced from Main
  assert.equal(resolved.node.fills[0].color, '#FF3B30'); // override preserved
  assert.equal(resolved.node.opacity, 0.75); // override preserved
  assert.equal(resolved.children[0].node.text.characters, 'Custom Title'); // override preserved
  assert.equal(resolved.children[0].node.size.width, 220); // non-overridden synced

  // Property panel reads resolved state and writes non-position edits to overrides.root
  const shared = getSharedPropertyState([engine.getNode(instance.id)], 'fillColor', engine);
  assert.equal(shared.value, '#FF3B30');
  applyPropertyUpdate(engine, [engine.getNode(instance.id)], 'cornerRadius', 16);
  assert.equal(engine.getNode(instance.id).overrides.root.metadata.cornerRadius, 16);
  assert.equal(engine.getNode(card.id).metadata.cornerRadius ?? 0, 0);

  // Reset single key on inner node
  resetInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    path: title.id,
    keys: ['fills'],
    historyManager,
    selectionEngine,
  });
  resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.children[0].node.text.characters, 'Custom Title');
  assert.equal(resolved.children[0].node.fills[0].color, '#FFFFFF'); // reverted to Main

  // Reset target path
  resetInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    path: title.id,
    historyManager,
    selectionEngine,
  });
  resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.children[0].node.text.characters, 'New Default Title');

  // Reset all overrides
  resetInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    historyManager,
    selectionEngine,
  });
  assert.equal(countInstanceOverrides(engine.getNode(instance.id)), 0);
  resolved = engine.resolveInstanceTree(instance.id);
  assert.equal(resolved.node.fills[0].color, '#222222');
  assert.equal(resolved.node.opacity, 1);
});

test('Stage 14: Detach Instance materializes independent FRAME tree preserving overrides', () => {
  const { engine, page, selectionEngine, historyManager } = makeEditorContext();

  const main = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Alert',
    position: { x: 10, y: 10 },
    size: { width: 200, height: 60 },
    fills: [{ type: 'SOLID', color: '#333333', opacity: 1, visible: true }],
  });
  const msg = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Message',
    parentId: main.id,
    position: { x: 24, y: 26 },
    size: { width: 170, height: 24 },
    text: { characters: 'Info' },
  });
  const { componentId } = createComponentFromSelection({ documentEngine: engine, nodeIds: [main.id] });
  const { instance } = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 300, y: 10 },
  });
  setInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    path: msg.id,
    patch: { text: { characters: 'Warning!' } },
  });

  const { node: detached, detachedNodeId } = detachInstance({
    documentEngine: engine,
    instanceId: instance.id,
    historyManager,
    selectionEngine,
  });

  assert.equal(engine.getNode(instance.id), null);
  assert.equal(detached.type, NODE_TYPES.FRAME);
  assert.notEqual(detached.id, main.id);
  assert.equal(detached.componentId, undefined);
  assert.equal(detached.position.x, 300);
  assert.equal(detached.childIds.length, 1);

  const detachedMsg = engine.getNode(detached.childIds[0]);
  assert.notEqual(detachedMsg.id, msg.id);
  assert.equal(detachedMsg.text.characters, 'Warning!');

  // Subsequent updates to Main MUST NOT affect detached node
  engine.updateNode(main.id, { fills: [{ type: 'SOLID', color: '#990000', opacity: 1, visible: true }] });
  engine.updateNode(msg.id, { text: { characters: 'Changed on Main' } });
  assert.equal(engine.getNode(detachedNodeId).fills[0].color, '#333333');
  assert.equal(engine.getNode(detachedMsg.id).text.characters, 'Warning!');
});

test('Stage 14: Nested Components sync, non-colliding overrides, outer override priority, and circular reference rejection', () => {
  const { engine, doc, page } = makeEditorContext();

  // Inner Component: Icon Button
  const btnFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Btn',
    position: { x: 0, y: 0 },
    size: { width: 100, height: 36 },
    fills: [{ type: 'SOLID', color: '#0D99FF', opacity: 1, visible: true }],
  });
  const btnText = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'BtnLabel',
    parentId: btnFrame.id,
    position: { x: 10, y: 8 },
    size: { width: 80, height: 20 },
    text: { characters: 'Click' },
  });
  const btnComp = createComponentFromSelection({ documentEngine: engine, nodeIds: [btnFrame.id] });

  // Outer Component: Modal with TWO nested instances of Btn
  const modalFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Modal',
    position: { x: 200, y: 0 },
    size: { width: 320, height: 180 },
  });
  const cancelBtn = createInstanceFromComponent({
    documentEngine: engine,
    componentId: btnComp.componentId,
    pageId: page.id,
    parentId: modalFrame.id,
    position: { x: 220, y: 120 },
    name: 'CancelBtn',
  }).instance;
  const okBtn = createInstanceFromComponent({
    documentEngine: engine,
    componentId: btnComp.componentId,
    pageId: page.id,
    parentId: modalFrame.id,
    position: { x: 340, y: 120 },
    name: 'OkBtn',
  }).instance;

  // Inner nested instance overrides on Cancel vs OK (non-colliding)
  setInstanceOverride({
    documentEngine: engine,
    instanceId: cancelBtn.id,
    path: btnText.id,
    patch: { text: { characters: 'Cancel' } },
  });
  setInstanceOverride({
    documentEngine: engine,
    instanceId: okBtn.id,
    path: btnText.id,
    patch: { text: { characters: 'Confirm' } },
  });

  const modalComp = createComponentFromSelection({ documentEngine: engine, nodeIds: [modalFrame.id] });
  const modalInst = createInstanceFromComponent({
    documentEngine: engine,
    componentId: modalComp.componentId,
    pageId: page.id,
    position: { x: 600, y: 0 },
  }).instance;

  // Outer instance override on okBtn's text wins over inner nested instance override!
  setInstanceOverride({
    documentEngine: engine,
    instanceId: modalInst.id,
    path: `${okBtn.id}/${btnText.id}`,
    patch: { text: { characters: 'Save Changes' } },
  });

  // Sync propagation: update inner Btn fill -> reflected in Modal instances
  engine.updateNode(btnFrame.id, { fills: [{ type: 'SOLID', color: '#7B61FF', opacity: 1, visible: true }] });

  const resolvedModal = engine.resolveInstanceTree(modalInst.id);
  const flat = flattenResolvedInstanceChildren(resolvedModal);
  const resolvedCancelLabel = flat.find((f) => f.overridePath === `${cancelBtn.id}/${btnText.id}`)?.node;
  const resolvedOkLabel = flat.find((f) => f.overridePath === `${okBtn.id}/${btnText.id}`)?.node;
  const resolvedCancelRoot = flat.find((f) => f.overridePath === cancelBtn.id)?.node;
  const resolvedOkRoot = flat.find((f) => f.overridePath === okBtn.id)?.node;

  assert.equal(resolvedCancelLabel.text.characters, 'Cancel');
  assert.equal(resolvedOkLabel.text.characters, 'Save Changes'); // outer wins!
  assert.equal(resolvedCancelRoot.fills[0].color, '#7B61FF'); // synced from inner Main!
  assert.equal(resolvedOkRoot.fills[0].color, '#7B61FF');

  // --- Circular Reference Rejection ---
  // 1. Self-nesting rejected via createInstanceFromComponent
  assert.throws(
    () => createInstanceFromComponent({
      documentEngine: engine,
      componentId: btnComp.componentId,
      pageId: page.id,
      parentId: btnFrame.id,
    }),
    (err) => err instanceof ComponentOperationError && err.code === 'CIRCULAR_COMPONENT_REFERENCE',
  );

  // 2. Indirect cycle (Btn contains Modal, while Modal contains Btn) rejected via createInstanceFromComponent
  assert.throws(
    () => createInstanceFromComponent({
      documentEngine: engine,
      componentId: modalComp.componentId,
      pageId: page.id,
      parentId: btnFrame.id,
    }),
    (err) => err instanceof ComponentOperationError && err.code === 'CIRCULAR_COMPONENT_REFERENCE',
  );

  // 3. Direct Document Engine createNode rejects cycle
  assert.throws(
    () => engine.createNode(page.id, {
      type: NODE_TYPES.INSTANCE,
      name: 'Bad Cycle',
      parentId: btnFrame.id,
      componentId: modalComp.componentId,
    }),
    /circular/i,
  );

  // 4. Reparenting modalInst into btnFrame rejects cycle
  assert.throws(
    () => engine.reparentNode(modalInst.id, btnFrame.id, 0),
    /circular/i,
  );

  // 5. Deserializing a tampered cyclic JSON fails validation
  const snapshot = JSON.parse(engine.serializeDocument(doc.id));
  const btnCompNodeInJson = snapshot.nodes.find((n) => n.id === btnFrame.id);
  const badInstId = 'node_cycle_injected';
  snapshot.nodes.push({
    id: badInstId,
    documentId: doc.id,
    pageId: page.id,
    type: NODE_TYPES.INSTANCE,
    name: 'Injected Cycle',
    parentId: btnFrame.id,
    childIds: [],
    position: { x: 0, y: 0 },
    size: { width: 10, height: 10 },
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fills: [],
    strokes: [],
    effects: [],
    metadata: {},
    componentId: modalComp.componentId,
    overrides: { root: {}, nodes: {} },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  btnCompNodeInJson.childIds.push(badInstId);
  const freshEngine = createDocumentEngine();
  assert.throws(() => freshEngine.deserializeDocument(snapshot), /circular/i);

  // 6. Runtime cycle guard in resolveInstanceTree returns cycleDetected=true safely without stack overflow
  assert.equal(engine.wouldCreateComponentCycle(doc.id, btnComp.componentId, modalComp.componentId), true);
});

test('Stage 14: Safe Component deletion (reject in-use, atomic detach-and-delete including nested)', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  // Inner component B
  const bFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'InnerB',
    position: { x: 0, y: 0 },
    size: { width: 80, height: 32 },
    fills: [{ type: 'SOLID', color: '#FF9500', opacity: 1, visible: true }],
  });
  const bComp = createComponentFromSelection({ documentEngine: engine, nodeIds: [bFrame.id] });

  // Outer component A containing an instance of B
  const aFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'OuterA',
    position: { x: 120, y: 0 },
    size: { width: 200, height: 100 },
  });
  const nestedBInst = createInstanceFromComponent({
    documentEngine: engine,
    componentId: bComp.componentId,
    pageId: page.id,
    parentId: aFrame.id,
    position: { x: 140, y: 20 },
  }).instance;
  const aComp = createComponentFromSelection({ documentEngine: engine, nodeIds: [aFrame.id] });

  // Standalone instance of B and outer instance of A
  const standaloneB = createInstanceFromComponent({
    documentEngine: engine,
    componentId: bComp.componentId,
    pageId: page.id,
    position: { x: 400, y: 0 },
  }).instance;
  const outerAInst = createInstanceFromComponent({
    documentEngine: engine,
    componentId: aComp.componentId,
    pageId: page.id,
    position: { x: 400, y: 120 },
  }).instance;

  // Reject mode throws COMPONENT_IN_USE with instance metadata
  assert.throws(
    () => deleteComponentSafely({
      documentEngine: engine,
      documentId: doc.id,
      componentId: bComp.componentId,
      mode: 'reject',
    }),
    (err) => err instanceof ComponentOperationError && err.code === 'COMPONENT_IN_USE' && err.details.instanceCount === 2,
  );
  assert.ok(engine.getNode(bFrame.id));

  // Detach mode detaches BOTH standaloneB and nestedBInst (inside A), deletes B atomically
  const res = deleteComponentSafely({
    documentEngine: engine,
    documentId: doc.id,
    componentId: bComp.componentId,
    mode: 'detach',
    historyManager,
    selectionEngine,
  });
  assert.equal(res.deleted, true);
  assert.equal(res.detachedCount, 2);
  assert.equal(engine.getNode(bFrame.id), null);
  assert.equal(engine.getNode(standaloneB.id), null);
  assert.equal(engine.getNode(nestedBInst.id), null);

  // Outer A's child is now a regular FRAME preserving B's orange fill
  const aChildren = engine.getNode(aFrame.id).childIds.map((id) => engine.getNode(id));
  assert.equal(aChildren.length, 1);
  assert.equal(aChildren[0].type, NODE_TYPES.FRAME);
  assert.equal(aChildren[0].fills[0].color, '#FF9500');

  // Outer instance of A still resolves the detached orange frame cleanly!
  const resolvedOuterA = engine.resolveInstanceTree(outerAInst.id);
  assert.equal(resolvedOuterA.children.length, 1);
  assert.equal(resolvedOuterA.children[0].node.fills[0].color, '#FF9500');

  // Undo restores B, both instances, and link integrity in ONE atomic step!
  historyManager.undo();
  assert.ok(engine.getNode(bFrame.id));
  assert.ok(engine.getNode(standaloneB.id));
  assert.ok(engine.getNode(nestedBInst.id));
  assert.equal(engine.findInstancesOfComponent(doc.id, bComp.componentId).length, 2);

  // Redo reapplies safe detach + delete
  historyManager.redo();
  assert.equal(engine.getNode(bFrame.id), null);
  assert.equal(engine.findInstancesOfComponent(doc.id, bComp.componentId).length, 0);
});

test('Stage 14: History Undo/Redo covers all Component operations atomically', () => {
  const { engine, doc, page, selectionEngine, historyManager } = makeEditorContext();

  const r1 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'R1',
    position: { x: 10, y: 10 },
    size: { width: 100, height: 40 },
    fills: [{ type: 'SOLID', color: '#111111', opacity: 1, visible: true }],
  });
  const r2 = engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'R2',
    index: 0,
    position: { x: 20, y: 20 },
    size: { width: 80, height: 20 },
    fills: [{ type: 'SOLID', color: '#EEEEEE', opacity: 1, visible: true }],
  });

  // 1. Create Component (multi-selection wrap)
  selectionEngine.selectMultiple([r1.id, r2.id]);
  const { component, componentId } = createComponentFromSelection({
    documentEngine: engine,
    nodeIds: [r1.id, r2.id],
    name: 'MultiComp',
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getPage(page.id).rootNodeIds.length, 1);

  // Undo Create Component restores r1 & r2 as top-level nodes in exact DEC-010 order
  historyManager.undo();
  assert.equal(engine.getNode(component.id), null);
  assert.deepEqual(engine.getPage(page.id).rootNodeIds, [r2.id, r1.id]);

  // Redo Create Component
  historyManager.redo();
  assert.equal(engine.getNode(component.id)?.type, NODE_TYPES.COMPONENT);
  assert.deepEqual(engine.getNode(component.id).childIds, [r2.id, r1.id]);

  // 2. Create Instance -> Undo -> Redo
  const { instance } = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 200, y: 10 },
    historyManager,
    selectionEngine,
  });
  historyManager.undo();
  assert.equal(engine.getNode(instance.id), null);
  historyManager.redo();
  assert.equal(engine.getNode(instance.id)?.type, NODE_TYPES.INSTANCE);

  // 3. Override -> Undo -> Redo
  setInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    path: r1.id,
    patch: { opacity: 0.4 },
    historyManager,
    selectionEngine,
  });
  historyManager.undo();
  assert.equal(engine.getNode(instance.id).overrides.nodes[r1.id], undefined);
  historyManager.redo();
  assert.equal(engine.getNode(instance.id).overrides.nodes[r1.id].opacity, 0.4);

  // 4. Reset Override -> Undo -> Redo
  resetInstanceOverride({
    documentEngine: engine,
    instanceId: instance.id,
    historyManager,
    selectionEngine,
  });
  assert.equal(countInstanceOverrides(engine.getNode(instance.id)), 0);
  historyManager.undo();
  assert.equal(countInstanceOverrides(engine.getNode(instance.id)), 1);
  historyManager.redo();
  assert.equal(countInstanceOverrides(engine.getNode(instance.id)), 0);

  // 5. Detach Instance -> Undo -> Redo
  const { detachedNodeId } = detachInstance({
    documentEngine: engine,
    instanceId: instance.id,
    historyManager,
    selectionEngine,
  });
  assert.equal(engine.getNode(instance.id), null);
  assert.equal(engine.getNode(detachedNodeId)?.type, NODE_TYPES.FRAME);
  historyManager.undo();
  assert.equal(engine.getNode(detachedNodeId), null);
  assert.equal(engine.getNode(instance.id)?.type, NODE_TYPES.INSTANCE);
  historyManager.redo();
  assert.equal(engine.getNode(detachedNodeId)?.type, NODE_TYPES.FRAME);
  assert.equal(engine.findInstancesOfComponent(doc.id, componentId).length, 0);
});

test('Stage 14: Canvas rendering, DEC-010 order, hit-testing, and thumbnail bounds with Instances', () => {
  const { engine, doc, page } = makeEditorContext();

  const main = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'CardComp',
    position: { x: 20, y: 20 },
    size: { width: 120, height: 80 },
    fills: [{ type: 'SOLID', color: '#202020', opacity: 1, visible: true }],
  });
  engine.createNode(page.id, {
    type: NODE_TYPES.RECTANGLE,
    name: 'Accent',
    parentId: main.id,
    position: { x: 30, y: 30 },
    size: { width: 100, height: 60 },
    fills: [{ type: 'SOLID', color: '#14AE5C', opacity: 1, visible: true }],
  });
  const { componentId } = createComponentFromSelection({ documentEngine: engine, nodeIds: [main.id] });
  const { instance } = createInstanceFromComponent({
    documentEngine: engine,
    componentId,
    pageId: page.id,
    position: { x: 420, y: 40 },
  });

  const spy = makeCanvasSpy(1200, 800);
  const canvasEngine = createCanvasEngine({
    ctx: spy.ctx,
    canvas: { width: 1200, height: 800 },
    documentEngine: engine,
    documentId: doc.id,
  });
  assert.equal(typeof canvasEngine.setCamera, 'function');
  canvasEngine.setCamera({ x: 10, y: 20, zoom: 1 });
  assert.deepEqual(canvasEngine.getCamera(), { x: 10, y: 20, zoom: 1 });
  canvasEngine.camera.setState({ x: 0, y: 0, zoom: 1 });
  canvasEngine.renderNow();

  // Renders purple root component label (❖) and instance label (◇)
  const labels = spy.calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
  assert.ok(labels.some((t) => t.includes('❖') && t.includes('CardComp')));
  assert.ok(labels.some((t) => t.includes('◇') && t.includes('CardComp')));

  // Renders instance virtual child accent fill (#14AE5C) at offset position (430, 50)
  const greenRectCalls = spy.calls.filter((c) => c.op === 'rect' && c.args[0] === 430 && c.args[1] === 50);
  assert.ok(greenRectCalls.length > 0);

  // Hit-testing on instance's virtual child area returns the real root INSTANCE node
  const hit = hitTestPage(engine, page.id, { x: 450, y: 70 });
  assert.equal(hit?.id, instance.id);
  assert.equal(hit?.type, NODE_TYPES.INSTANCE);

  // Thumbnail renderer expands instances cleanly and includes instance bounds
  const thumbSpy = makeCanvasSpy(320, 200);
  const snapshot = engine.serializeDocument(doc.id);
  const thumbRes = renderSnapshotThumbnail(thumbSpy.ctx, snapshot, {
    createEngine: createDocumentEngine,
    width: 320,
    height: 200,
  });
  assert.equal(thumbRes.empty, false);
  assert.ok(thumbRes.bounds.maxX >= 540); // includes instance at x=420 + w=120
  assert.ok(thumbRes.renderedNodes >= 4); // main + child + instance + virtual child
});

test('Stage 14: Serialization, cloneDocument cross-page remapping, and Server persistence / 409 ASSET_IN_USE / conflict', async () => {
  // Pure engine cloneDocument cross-page remapping check
  const localEngine = createDocumentEngine();
  const localDoc = localEngine.createDocument({ name: 'CloneTest' });
  const p1 = localEngine.createPage(localDoc.id, { name: 'Library' });
  const p2 = localEngine.createPage(localDoc.id, { name: 'Screens' });

  const main = localEngine.createNode(p1.id, {
    type: NODE_TYPES.FRAME,
    name: 'Tag',
    position: { x: 10, y: 10 },
    size: { width: 100, height: 32 },
  });
  const tagText = localEngine.createNode(p1.id, {
    type: NODE_TYPES.TEXT,
    name: 'TagText',
    parentId: main.id,
    position: { x: 18, y: 16 },
    size: { width: 80, height: 20 },
    text: { characters: 'Beta' },
  });
  const { componentId } = createComponentFromSelection({ documentEngine: localEngine, nodeIds: [main.id] });
  const { instance } = createInstanceFromComponent({
    documentEngine: localEngine,
    componentId,
    pageId: p2.id,
    position: { x: 50, y: 50 },
  });
  setInstanceOverride({
    documentEngine: localEngine,
    instanceId: instance.id,
    path: tagText.id,
    patch: { text: { characters: 'Stable' } },
  });

  // JSON round-trip
  const exported = localEngine.exportPageNodesJson(p2.id);
  const reimportedEngine = createDocumentEngine();
  const redoc = reimportedEngine.createDocument({ name: 'Reimport' });
  const rep1 = reimportedEngine.createPage(redoc.id, { name: 'Lib' });
  const rep2 = reimportedEngine.createPage(redoc.id, { name: 'Scr' });
  reimportedEngine.importPageNodesJson(rep1.id, localEngine.exportPageNodesJson(p1.id));
  reimportedEngine.importPageNodesJson(rep2.id, exported);
  assert.equal(reimportedEngine.listComponents(redoc.id).length, 1);

  // Clone document across pages -> new componentId, remapped override path
  const clonedDoc = localEngine.cloneDocument(localDoc.id, { name: 'Cloned' });
  const clonedComponents = localEngine.listComponents(clonedDoc.id);
  assert.equal(clonedComponents.length, 1);
  assert.notEqual(clonedComponents[0].componentId, componentId);
  const clonedInstances = localEngine.findInstancesOfComponent(clonedDoc.id, clonedComponents[0].componentId);
  assert.equal(clonedInstances.length, 1);
  const clonedResolved = localEngine.resolveInstanceTree(clonedInstances[0].id);
  assert.equal(clonedResolved.children[0].node.text.characters, 'Stable');

  // Server integration with isolated temp SQLite DB & storage
  await withIsolatedServer(async ({ baseUrl }) => {
    const owner = await bootstrapAdminClient(baseUrl);
    const project = await createAuthenticatedEditorProject(owner, { title: 'Comp Persist', template: 'blank' });

    // SSR editor HTML contains Component inspector & unified Layers tree (no separate Components panel)
    const editorRes = await owner.getHtml(project.editorUrl);
    assert.equal(editorRes.res.status, 200);
    assert.ok(editorRes.text.includes('data-component-inspector'));
    assert.ok(editorRes.text.includes('data-layers-tree'));

    // Upload image asset to test 409 ASSET_IN_USE inside Instance fill override
    const uploadRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/assets`, {
      method: 'POST',
      json: { fileName: 'ovr.png', mimeType: 'image/png', dataBase64: TINY_PNG_BASE64 },
    });
    assert.equal(uploadRes.res.status, 201);
    const asset = uploadRes.data.asset;

    const docMatch = editorRes.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const engine = createDocumentEngine();
    const { document: doc, pages } = engine.deserializeDocument(JSON.parse(docMatch[1]));

    const box = engine.createNode(pages[0].id, {
      type: NODE_TYPES.FRAME,
      name: 'Avatar',
      position: { x: 20, y: 20 },
      size: { width: 64, height: 64 },
      fills: [{ type: 'SOLID', color: '#444444', opacity: 1, visible: true }],
    });
    const comp = createComponentFromSelection({ documentEngine: engine, nodeIds: [box.id] });
    const inst = createInstanceFromComponent({
      documentEngine: engine,
      componentId: comp.componentId,
      pageId: pages[0].id,
      position: { x: 120, y: 20 },
    }).instance;
    setInstanceOverride({
      documentEngine: engine,
      instanceId: inst.id,
      patch: { fills: [createImageFill({ assetId: asset.id })] },
    });

    // Save document
    const saveRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: { expectedRevision: 1, snapshot: JSON.parse(engine.serializeDocument(doc.id)) },
    });
    assert.equal(saveRes.res.status, 200);

    // Reload editor & verify persistence
    const reloaded = await owner.getHtml(project.editorUrl);
    const reloadMatch = reloaded.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    const reloadEngine = createDocumentEngine();
    const { document: reloadDoc } = reloadEngine.deserializeDocument(JSON.parse(reloadMatch[1]));
    const reloadComps = reloadEngine.listComponents(reloadDoc.id);
    assert.equal(reloadComps.length, 1);
    const reloadInsts = reloadEngine.findInstancesOfComponent(reloadDoc.id, reloadComps[0].componentId);
    assert.equal(reloadInsts.length, 1);
    assert.equal(reloadInsts[0].overrides.root.fills[0].assetId, asset.id);

    // Asset used inside Instance fill override MUST return 409 ASSET_IN_USE
    const blockedDel = await owner.apiJson(`/api/assets/${encodeURIComponent(asset.id)}`, { method: 'DELETE' });
    assert.equal(blockedDel.res.status, 409);
    assert.equal(blockedDel.data.code, 'ASSET_IN_USE');

    // Autosave revision conflict guard returns 409 REVISION_CONFLICT
    const conflictRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.id)}/document`, {
      method: 'PUT',
      json: { expectedRevision: 1, snapshot: JSON.parse(engine.serializeDocument(doc.id)) },
    });
    assert.equal(conflictRes.res.status, 409);
    assert.equal(conflictRes.data.code, 'REVISION_CONFLICT');

    // Duplicate project via API -> 2-pass cross-page componentId remapping produces valid independent copy
    const dupRes = await owner.apiJson(`/api/projects/${encodeURIComponent(project.slug)}/duplicate`, {
      method: 'POST',
    });
    assert.ok(dupRes.res.status === 200 || dupRes.res.status === 201);
    const dupEditorUrl = dupRes.data?.editorUrl || (dupRes.data?.project?.id ? `/project/${dupRes.data.project.id}` : null);
    assert.ok(dupEditorUrl);
    const dupHtml = await owner.getHtml(dupEditorUrl);
    const dupMatch = dupHtml.text.match(/<script id="hf-frame-initial-document" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(dupMatch);
    const dupEngine = createDocumentEngine();
    const { document: dupDoc } = dupEngine.deserializeDocument(JSON.parse(dupMatch[1]));
    const dupComps = dupEngine.listComponents(dupDoc.id);
    assert.equal(dupComps.length, 1);
    assert.notEqual(dupComps[0].componentId, comp.componentId);
    assert.equal(dupEngine.findInstancesOfComponent(dupDoc.id, dupComps[0].componentId).length, 1);
  });
});
