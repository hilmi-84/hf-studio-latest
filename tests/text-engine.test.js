import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_RESIZE_MODES,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  applyTextTransform,
  buildCssFontString,
  buildTextNodeInput,
  computeAutoResizedSize,
  computeTextLayout,
  createClickTextNode,
  createDragTextNode,
  createFallbackTextMeasurer,
  createTextMeasurementCache,
  deriveTextLayerName,
  getNodeTextData,
  normalizeTextData,
  resolveFontStack,
  resolveTextFill,
  serializeTextNodeData,
  deserializeTextNodeData,
  updateTextCharacters,
  updateTextStyle,
  validateTextData,
} from '../packages/text-engine/src/index.js';
import { createDocumentEngine } from '../packages/document-engine/src/index.js';

test('Text Engine: pure module validation, font stacks, transforms, and zero DOM/Canvas globals', () => {
  assert.equal(FONT_FAMILIES.length, 16);
  assert.deepEqual(FONT_WEIGHTS, [100, 200, 300, 400, 500, 600, 700, 800, 900]);
  assert.deepEqual(AUTO_RESIZE_MODES, ['width', 'height', 'none']);

  const normalized = normalizeTextData({
    characters: 'hello\r\nhf fig',
    fontFamily: 'UnknownFont',
    fontSize: 2000,
    fontWeight: 635,
    fontStyle: 'italic',
    textAlign: 'justify',
    verticalAlign: 'center',
    lineHeight: 1.5,
    letterSpacing: -100,
    paragraphSpacing: 20,
    textDecoration: 'underline',
    textTransform: 'capitalize',
    autoResize: 'height',
    fills: [{ color: '#0d99ff', opacity: 0.75 }],
  });

  assert.equal(normalized.characters, 'hello\nhf fig');
  assert.equal(normalized.fontFamily, 'Inter');
  assert.equal(normalized.fontSize, 1000);
  assert.equal(normalized.fontWeight, 600);
  assert.equal(normalized.letterSpacing, -50);
  assert.equal(normalized.fills[0].color, '#0D99FF');
  assert.equal(normalized.fills[0].opacity, 0.75);
  assert.equal(validateTextData(normalized).valid, true);

  assert.match(resolveFontStack('Inter'), /sans-serif/);
  assert.match(resolveFontStack('Georgia'), /serif/);
  assert.match(buildCssFontString(normalized), /^italic 600 1000px /);

  assert.equal(applyTextTransform('hello hf fig', 'uppercase'), 'HELLO HF FIG');
  assert.equal(applyTextTransform('Hello HF FIG', 'lowercase'), 'hello hf fig');
  assert.equal(applyTextTransform('hello hf fig', 'capitalize'), 'Hello Hf Fig');
});

test('Text Engine: layout wrapping, paragraph spacing, vertical alignment, and autoResize modes', () => {
  const measurer = createFallbackTextMeasurer();
  const baseText = normalizeTextData({
    characters: 'Alpha Beta Gamma Delta\nSecond Paragraph Line',
    fontFamily: 'Courier New',
    fontSize: 16,
    fontWeight: 400,
    lineHeight: 1.25,
    letterSpacing: 0,
    paragraphSpacing: 12,
    autoResize: 'height',
  });

  // Auto Height wraps inside constrained width and accumulates paragraph spacing
  const wrappedLayout = computeTextLayout({ text: baseText }, { width: 120, height: 40 }, { measurer });
  assert.ok(wrappedLayout.lines.length >= 3, `Expected wrapped lines >= 3, got ${wrappedLayout.lines.length}`);
  assert.equal(wrappedLayout.width, 120);
  assert.ok(wrappedLayout.height > 40);

  // Auto Width does not wrap words across lines except explicit \n paragraphs
  const autoWidthLayout = computeTextLayout(
    { text: { ...baseText, autoResize: 'width' } },
    { width: 60, height: 24 },
    { measurer },
  );
  assert.equal(autoWidthLayout.lines.length, 2);
  assert.ok(autoWidthLayout.width > 120);

  // Fixed Size preserves configured box width/height and supports vertical alignment offsets
  const fixedCenter = computeTextLayout(
    { text: { ...baseText, characters: 'Single', autoResize: 'none', verticalAlign: 'center', textAlign: 'center' } },
    { width: 200, height: 160 },
    { measurer },
  );
  assert.equal(fixedCenter.width, 200);
  assert.equal(fixedCenter.height, 160);
  assert.ok(fixedCenter.verticalOffset > 40);
  assert.ok(fixedCenter.lines[0].x > 40);

  const fixedBottom = computeTextLayout(
    { text: { ...baseText, characters: 'Single', autoResize: 'none', verticalAlign: 'bottom' } },
    { width: 200, height: 160 },
    { measurer },
  );
  assert.ok(fixedBottom.verticalOffset > fixedCenter.verticalOffset);
});

test('Text Engine: measurement caching, click/drag creation, live character/style ops, and layer name derivation', () => {
  let calls = 0;
  const spyMeasurer = {
    id: 'spy',
    measureTextWidth(str) {
      calls += 1;
      return String(str).length * 10;
    },
  };
  const layoutCache = createTextMeasurementCache(20);
  const sampleNode = { text: { characters: 'Hello Cache', fontFamily: 'Inter', fontSize: 16, autoResize: 'width' } };
  const firstLayout = computeTextLayout(sampleNode, { width: 120, height: 30 }, { measurer: spyMeasurer, cache: layoutCache });
  const callsAfterFirst = calls;
  const secondLayout = computeTextLayout(sampleNode, { width: 120, height: 30 }, { measurer: spyMeasurer, cache: layoutCache });
  assert.equal(calls, callsAfterFirst, 'Repeated layout computation with identical cache key should hit cache');
  assert.equal(secondLayout.width, firstLayout.width);

  assert.equal(deriveTextLayerName('   Hello   World\nSecond  '), 'Hello World Second');
  assert.equal(deriveTextLayerName(''), 'Text');
  assert.ok(deriveTextLayerName('A'.repeat(80)).length <= 36);

  const engine = createDocumentEngine();
  const doc = engine.createDocument({ name: 'Text Ops' });
  const page = engine.createPage(doc.id, { name: 'Page 1', setActive: true });

  const clickNode = createClickTextNode(engine, page.id, { x: 40, y: 60 }, { measurer: spyMeasurer });
  assert.equal(clickNode.type, 'TEXT');
  assert.equal(clickNode.text.autoResize, 'width');
  assert.equal(clickNode.text.characters, 'Text');
  assert.equal(clickNode.position.x, 40);

  const dragNode = createDragTextNode(engine, page.id, { x: 100, y: 200, width: 180, height: 48 }, { measurer: spyMeasurer });
  assert.equal(dragNode.type, 'TEXT');
  assert.equal(dragNode.text.autoResize, 'height');
  assert.equal(dragNode.size.width, 180);

  const updated = updateTextCharacters(engine, dragNode.id, 'Updated multiline\ncontent for layer', { measurer: spyMeasurer });
  assert.equal(updated.name, 'Updated multiline content for layer');
  assert.equal(updated.metadata.text, 'Updated multiline\ncontent for layer');
  assert.ok(updated.size.height > 24);

  const styled = updateTextStyle(engine, dragNode.id, {
    fontSize: 32,
    letterSpacing: 2,
    fills: [{ color: '#0D99FF', opacity: 0.5 }],
  }, { measurer: spyMeasurer });
  assert.equal(styled.text.fontSize, 32);
  assert.equal(styled.fills[0].color, '#0D99FF');
  assert.equal(resolveTextFill(styled).opacity, 0.5);

  const clonedSize = computeAutoResizedSize(styled, styled.size, { measurer: spyMeasurer });
  assert.equal(clonedSize.width, 180);

  const serialized = serializeTextNodeData(styled);
  const restored = deserializeTextNodeData(serialized);
  assert.deepEqual(restored, getNodeTextData(styled));

  const customInput = buildTextNodeInput({
    name: 'Manual Title',
    metadata: { customName: true },
    text: { characters: 'Body copy' },
  });
  const manualNode = engine.createNode(page.id, customInput);
  const afterEdit = updateTextCharacters(engine, manualNode.id, 'Different copy', { measurer: spyMeasurer });
  assert.equal(afterEdit.name, 'Manual Title', 'Explicit customName must not be overwritten by inline text updates');
});
