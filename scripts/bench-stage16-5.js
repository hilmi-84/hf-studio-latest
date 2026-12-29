import { performance } from 'node:perf_hooks';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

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
const { createCanvasEngine, hitTestPage } = await import('../packages/canvas-engine/src/index.js');
const { createSelectionEngine, createHistoryManager, collectReferencedAssetIds } = await import('../packages/editor-core/src/index.js').catch(async () => {
  const ec = await import('../packages/editor-core/src/index.js');
  return ec;
});

function createSpyContext() {
  let ops = 0;
  const noop = () => { ops += 1; };
  const ctx = {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: noop,
    arcTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    setLineDash: noop,
    fillText: noop,
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
    getOps: () => ops,
    resetOps: () => { ops = 0; },
  };
  return ctx;
}

function buildBenchDocument(frameCount, childrenPerFrame) {
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: `Bench ${frameCount}f` });
  const page = engine.createPage(doc.id, { name: 'Page 1' });
  engine.setActivePage(doc.id, page.id);

  const cols = Math.max(1, Math.ceil(Math.sqrt(frameCount)));
  const frameIds = [];
  const childIds = [];

  for (let f = 0; f < frameCount; f += 1) {
    const col = f % cols;
    const row = Math.floor(f / cols);
    const fx = col * 360;
    const fy = row * 320;
    const frame = engine.createNode(page.id, {
      type: NODE_TYPES.FRAME,
      name: `Frame ${f + 1}`,
      position: { x: fx, y: fy },
      size: { width: 300, height: 260 },
      fills: [{ type: 'SOLID', color: '#262626', opacity: 1, visible: true }],
      metadata: { clipContent: true },
    });
    frameIds.push(frame.id);

    for (let c = 0; c < childrenPerFrame; c += 1) {
      const cx = fx + 16 + (c % 4) * 66;
      const cy = fy + 16 + Math.floor(c / 4) * 56;
      const child = engine.createNode(page.id, {
        type: c % 5 === 0 ? NODE_TYPES.ELLIPSE : NODE_TYPES.RECTANGLE,
        parentId: frame.id,
        name: `Layer ${f + 1}-${c + 1}`,
        position: { x: cx, y: cy },
        size: { width: 52, height: 42 },
        fills: [{ type: 'SOLID', color: c % 2 === 0 ? '#0D99FF' : '#8A3FFC', opacity: 1, visible: true }],
      });
      childIds.push(child.id);
    }
  }

  return { engine, docId: doc.id, pageId: page.id, frameIds, childIds };
}

function statsOf(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  return {
    meanMs: Number((sum / sorted.length).toFixed(3)),
    medianMs: Number(median.toFixed(3)),
    p95Ms: Number(p95.toFixed(3)),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
  };
}

function measure(iterations, fn, warmup = 3) {
  for (let i = 0; i < warmup; i += 1) fn(i);
  const samples = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    fn(i);
    samples.push(performance.now() - t0);
  }
  return statsOf(samples);
}

const phase = process.argv[2] || 'BASELINE';
const results = { phase, nodeVersion: process.version, timestamp: new Date().toISOString(), tiers: {} };

const tiers = [
  { name: 'small', frames: 2, children: 9 },       // 20 nodes
  { name: 'medium', frames: 25, children: 10 },    // 275 nodes
  { name: 'large', frames: 100, children: 15 },    // 1,600 nodes
];

const smartGuidesMod = await import('../packages/editor-core/src/selection/smartGuides.js').catch(() => null);
const overlayLayoutMod = await import('../packages/editor-core/src/selection/overlayLayout.js').catch(() => null);

for (const tier of tiers) {
  const heapBefore = process.memoryUsage().heapUsed;
  const tInit0 = performance.now();
  const { engine, docId, pageId, frameIds, childIds } = buildBenchDocument(tier.frames, tier.children);
  const initMs = Number((performance.now() - tInit0).toFixed(3));
  const heapAfterInit = process.memoryUsage().heapUsed;

  const ctx = createSpyContext();
  const canvas = { width: 1280, height: 800 };
  const canvasEngine = createCanvasEngine({
    ctx,
    canvas,
    documentEngine: engine,
    documentId: docId,
    autoStart: false,
  });
  canvasEngine.setViewportSize(1280, 800, 1);
  canvasEngine.setCamera({ x: 0, y: 0, zoom: 1 });

  const historyManager = createHistoryManager({ maxEntries: 100 });
  const selectionEngine = createSelectionEngine({
    documentEngine: engine,
    documentId: docId,
    canvasEngine,
    historyManager,
  });

  // 1. Canvas rendering
  ctx.resetOps();
  const renderStats = measure(30, () => {
    canvasEngine.renderNow();
  });
  const canvasOpsPerFrame = Math.round(ctx.getOps() / 33);

  // 2. Hit-testing (center of first frame, miss at far bottom-right)
  const hitStats = measure(100, () => {
    hitTestPage(engine, pageId, { x: 40, y: 40 });
  });
  const hitMissStats = measure(100, () => {
    hitTestPage(engine, pageId, { x: -200, y: -200 });
  });

  // 3. Single selection drag (60 move updates)
  selectionEngine.select(childIds[0]);
  selectionEngine.startMove({ x: 40, y: 40 });
  const singleDragStats = measure(60, (i) => {
    selectionEngine.updateMove({ x: 40 + (i % 40) * 2, y: 40 + (i % 30) * 2 }, {
      snap: Boolean(smartGuidesMod),
      zoom: 1,
      viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    });
  }, 0);
  selectionEngine.endMove({ x: 80, y: 70 });

  // 4. Multi-selection drag (min(30, childIds.length) nodes)
  const multiPick = childIds.slice(0, Math.min(30, childIds.length));
  selectionEngine.selectMultiple(multiPick);
  selectionEngine.startMove({ x: 100, y: 100 });
  const multiDragStats = measure(40, (i) => {
    selectionEngine.updateMove({ x: 100 + (i % 20) * 3, y: 100 + (i % 20) * 2 }, {
      snap: Boolean(smartGuidesMod),
      zoom: 1,
      viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
    });
  }, 0);
  selectionEngine.endMove({ x: 130, y: 120 });

  // 5. Resize single node (40 updates)
  selectionEngine.select(childIds[0]);
  const cNode = engine.getReadonlyNode(childIds[0]);
  selectionEngine.startResize('se', { x: cNode.position.x + cNode.size.width, y: cNode.position.y + cNode.size.height });
  const resizeStats = measure(40, (i) => {
    selectionEngine.updateResize({
      x: cNode.position.x + cNode.size.width + (i % 25),
      y: cNode.position.y + cNode.size.height + (i % 20),
    });
  }, 0);
  selectionEngine.endResize({ x: cNode.position.x + cNode.size.width + 10, y: cNode.position.y + cNode.size.height + 10 });

  // 6. Undo / Redo roundtrip (20 nudges -> undo all -> redo all)
  const undoIds = [];
  for (let i = 0; i < 20; i += 1) {
    selectionEngine.select(childIds[i % childIds.length]);
    selectionEngine.nudge(2, 1);
    undoIds.push(i);
  }
  const undoStats = measure(20, () => {
    historyManager.undo();
  }, 0);
  const redoStats = measure(20, () => {
    historyManager.redo();
  }, 0);

  // 7. Serialization (autosave payload cost)
  const serializeStats = measure(20, () => {
    engine.serializeDocument(docId);
  });
  const serializedBytes = engine.serializeDocument(docId).length;

  // 8. Smart Guides pure overhead (if implemented)
  let smartGuidesStats = null;
  if (smartGuidesMod?.collectAlignmentCandidates && smartGuidesMod?.computeSmartGuides) {
    const candidates = smartGuidesMod.collectAlignmentCandidates(engine, pageId, [childIds[0]], {
      parentId: frameIds[0],
      viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 },
      zoom: 1,
    });
    const movingRect = { x: 120, y: 110, width: 52, height: 42 };
    smartGuidesStats = {
      candidateCount: candidates.length,
      compute: measure(200, (i) => {
        smartGuidesMod.computeSmartGuides(
          { x: movingRect.x + (i % 20) * 0.5, y: movingRect.y + (i % 15) * 0.5, width: 52, height: 42 },
          candidates,
          { zoom: 1, thresholdPx: 6, viewportDocRect: { x: 0, y: 0, width: 1280, height: 800 } },
        );
      }),
    };
  }

  // 9. Selection Overlay Layout solver overhead (if implemented)
  let overlayLayoutStats = null;
  if (overlayLayoutMod?.computeSelectionOverlayLayout) {
    overlayLayoutStats = measure(500, (i) => {
      overlayLayoutMod.computeSelectionOverlayLayout({
        screenAabb: { left: 100 + (i % 80), top: 80 + (i % 60), right: 360 + (i % 80), bottom: 320 + (i % 60), width: 260, height: 240 },
        viewport: { width: 1280, height: 800 },
        labelSize: { width: 92, height: 18 },
        badgeSize: { width: 64, height: 18 },
        rotateHandleRect: { left: 222 + (i % 80), top: 48 + (i % 60), right: 238 + (i % 80), bottom: 64 + (i % 60) },
      });
    });
  }

  // 10. Repeated interaction stability (heap delta over 200 cycles)
  const heapBeforeStress = process.memoryUsage().heapUsed;
  selectionEngine.select(frameIds[0]);
  for (let i = 0; i < 200; i += 1) {
    selectionEngine.startMove({ x: 50, y: 50 });
    selectionEngine.updateMove({ x: 55 + (i % 10), y: 53 + (i % 10) });
    selectionEngine.cancelMove();
  }
  const heapAfterStress = process.memoryUsage().heapUsed;

  canvasEngine.destroy();

  results.tiers[tier.name] = {
    nodes: tier.frames + tier.frames * tier.children,
    initMs,
    initHeapDeltaKB: Math.round((heapAfterInit - heapBefore) / 1024),
    serializedBytes,
    render: { ...renderStats, canvasOpsPerFrame },
    hitTest: hitStats,
    hitTestMiss: hitMissStats,
    singleDrag: singleDragStats,
    multiDrag: { count: multiPick.length, ...multiDragStats },
    resize: resizeStats,
    undo: undoStats,
    redo: redoStats,
    serialize: serializeStats,
    smartGuides: smartGuidesStats,
    overlayLayout: overlayLayoutStats,
    stress200HeapDeltaKB: Math.round((heapAfterStress - heapBeforeStress) / 1024),
  };
}

console.log(JSON.stringify(results, null, 2));
