import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEngine, NODE_TYPES } from '../packages/document-engine/src/index.js';
import {
  createCanvasEngine,
  renderNodeBranch,
  renderTextNode,
} from '../packages/canvas-engine/src/index.js';

function createRecordingCtx() {
  const fills = [];
  const fillRects = [];
  const strokes = [];
  const transforms = [];
  let currentPath = [];
  let state = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '16px sans-serif',
    textBaseline: 'top',
    textAlign: 'left',
  };
  const stack = [];

  return {
    fills,
    fillRects,
    strokes,
    transforms,
    setTransform(...args) {
      transforms.push(args);
    },
    clearRect() {},
    save() {
      stack.push({ ...state });
    },
    restore() {
      if (stack.length > 0) state = stack.pop();
    },
    translate() {},
    rotate() {},
    beginPath() { currentPath = []; },
    rect() {},
    moveTo(x, y) { currentPath.push({ op: 'moveTo', x, y }); },
    lineTo(x, y) { currentPath.push({ op: 'lineTo', x, y }); },
    closePath() {},
    clip() {},
    fill() {},
    stroke() {
      strokes.push({
        path: [...currentPath],
        strokeStyle: state.strokeStyle,
        lineWidth: state.lineWidth,
        globalAlpha: state.globalAlpha,
      });
    },
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
    },
    measureText(str) {
      const sizeMatch = String(state.font).match(/(\d+(?:\.\d+)?)px/);
      const px = sizeMatch ? Number(sizeMatch[1]) : 16;
      return { width: String(str).length * px * 0.55 };
    },
    fillText(text, x, y) {
      fills.push({
        text,
        x,
        y,
        font: state.font,
        fillStyle: state.fillStyle,
        globalAlpha: state.globalAlpha,
      });
    },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
  };
}

test('Canvas Text Rendering: renders multiline, transformed, letter-spaced, decorated TEXT and suppresses glyphs while editing', () => {
  const ctx = createRecordingCtx();
  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Render Test' });
  const page = engine.createPage(doc.id, { name: 'Page 1', setActive: true });

  const textNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Title',
    position: { x: 100, y: 80 },
    size: { width: 240, height: 96 },
    rotation: 12,
    opacity: 0.8,
    fills: [{ type: 'SOLID', color: '#38B6FF', visible: true, opacity: 0.5 }],
    text: {
      characters: 'hello\nworld',
      fontFamily: 'Georgia',
      fontSize: 20,
      fontWeight: 700,
      fontStyle: 'italic',
      textAlign: 'center',
      verticalAlign: 'center',
      lineHeight: 1.4,
      letterSpacing: 0,
      paragraphSpacing: 8,
      textDecoration: 'underline',
      textTransform: 'uppercase',
      autoResize: 'none',
    },
  });

  renderTextNode(ctx, textNode);
  assert.equal(ctx.fills.length, 2);
  assert.equal(ctx.fills[0].text, 'HELLO');
  assert.equal(ctx.fills[1].text, 'WORLD');
  assert.match(ctx.fills[0].font, /^italic 700 20px Georgia/);
  assert.match(ctx.fills[0].fillStyle, /rgba\(56, 182, 255, 0\.5\)/);
  // Underline draws 1 stroke line per text line
  assert.equal(ctx.strokes.length, 2);

  // Letter spacing != 0 draws glyphs with explicit per-char spacing
  const spacedCtx = createRecordingCtx();
  const spacedNode = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Spaced',
    position: { x: 10, y: 10 },
    size: { width: 200, height: 40 },
    text: { characters: 'ABC', letterSpacing: 4, textDecoration: 'strikethrough' },
  });
  renderTextNode(spacedCtx, spacedNode);
  assert.equal(spacedCtx.fills.map((f) => f.text).join(''), 'ABC');
  assert.ok(spacedCtx.fills[1].x > spacedCtx.fills[0].x);
  assert.equal(spacedCtx.strokes.length, 1);

  // renderNodeBranch suppresses TEXT glyph drawing when editingTextNodeId === node.id
  const suppressedCtx = createRecordingCtx();
  renderNodeBranch(suppressedCtx, { node: textNode, children: [] }, { editingTextNodeId: textNode.id });
  assert.equal(suppressedCtx.fills.length, 0);

  // Normal renderNodeBranch renders TEXT when not actively editing
  renderNodeBranch(suppressedCtx, { node: textNode, children: [] }, { editingTextNodeId: null });
  assert.equal(suppressedCtx.fills.length, 2);

  // Canvas Engine editingTextNodeId + hitTestDocumentPoint + Frame clip integration
  const clipFrame = engine.createNode(page.id, {
    type: NODE_TYPES.FRAME,
    name: 'Clip',
    position: { x: 300, y: 300 },
    size: { width: 100, height: 100 },
    metadata: { clipContent: true },
  });
  const clippedText = engine.createNode(page.id, {
    type: NODE_TYPES.TEXT,
    name: 'Clipped Text',
    parentId: clipFrame.id,
    position: { x: 320, y: 320 },
    size: { width: 180, height: 40 },
    text: { characters: 'Overflow clip test', autoResize: 'none' },
  });

  const ceCtx = createRecordingCtx();
  const canvasEngine = createCanvasEngine({
    ctx: ceCtx,
    documentEngine: engine,
    documentId: doc.id,
    schedulerAdapter: { requestFrame: (fn) => { fn(); return 1; }, cancelFrame() {} },
  });
  canvasEngine.setEditingTextNodeId(textNode.id);
  assert.equal(canvasEngine.getEditingTextNodeId(), textNode.id);
  assert.ok(canvasEngine.getContext() === ceCtx);

  const hitInsideClip = canvasEngine.hitTestDocumentPoint({ x: 350, y: 340 });
  assert.equal(hitInsideClip?.id, clippedText.id);
  const hitOutsideClip = canvasEngine.hitTestDocumentPoint({ x: 450, y: 340 });
  assert.equal(hitOutsideClip, null, 'Clipped portion of TEXT outside parent Frame must not hit-test');
});
