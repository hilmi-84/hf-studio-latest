import { NODE_TYPES } from './constants.js';

/**
 * Create a clean empty in-memory document with a single blank page.
 * @param {ReturnType<import('./engine.js').createDocumentEngine>} engine
 * @param {{ name?: string, folder?: string }} [options]
 */
export function createEmptyDocument(engine, options = {}) {
  const doc = engine.createDocument({
    id: options.id,
    name: options.name || 'Untitled',
    metadata: { folder: options.folder || 'HF Project' },
  });

  engine.createPage(doc.id, {
    id: options.pageId,
    name: 'Page 1',
    backgroundColor: '#3A3A3A',
    setActive: true,
  });

  return engine.getDocument(doc.id);
}

/**
 * Create the authoritative default in-memory HF Fig workspace document.
 * Replaces hardcoded Stage 01 SAMPLE_PAGES / SAMPLE_NODES with a validated normalized model.
 * @param {ReturnType<import('./engine.js').createDocumentEngine>} engine
 */
export function createInitialDocument(engine) {
  const doc = engine.createDocument({
    id: 'doc-hf-fig-content',
    name: 'Content',
    metadata: { folder: 'HF Project' },
  });

  const pageHfPlays = engine.createPage(doc.id, {
    id: 'page-hf-plays',
    name: 'HF Plays',
    backgroundColor: '#2C2C2C',
  });

  const pageNoktura = engine.createPage(doc.id, {
    id: 'page-noktura',
    name: 'Noktura',
    backgroundColor: '#3A3A3A',
    setActive: true,
  });

  const pageTiktok = engine.createPage(doc.id, {
    id: 'page-tiktok',
    name: 'TikTok',
    backgroundColor: '#333333',
  });

  // Page 1 (HF Plays) starter frame
  const playsFrame = engine.createNode(pageHfPlays.id, {
    id: 'node-frame-plays',
    type: NODE_TYPES.FRAME,
    name: 'HF Plays Showcase',
    position: { x: 0, y: 0 },
    size: { width: 1200, height: 760 },
    fills: [{ type: 'SOLID', color: '#181A20', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2E3440', width: 1, visible: true }],
    metadata: { clipContent: true, cornerRadius: 12, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  engine.createNode(pageHfPlays.id, {
    id: 'node-text-plays-title',
    type: NODE_TYPES.TEXT,
    name: 'Plays Header',
    parentId: playsFrame.id,
    position: { x: 64, y: 64 },
    size: { width: 420, height: 48 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    text: {
      characters: 'HF Plays Concept Board',
      fontFamily: 'Inter',
      fontSize: 28,
      fontWeight: 700,
      lineHeight: 1.2,
      autoResize: 'height',
    },
    metadata: { text: 'HF Plays Concept Board', blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  // Page 2 (Noktura - default active page) full Hero Landing hierarchy
  const heroFrame = engine.createNode(pageNoktura.id, {
    id: 'node-frame-hero',
    type: NODE_TYPES.FRAME,
    name: 'Hero Landing',
    position: { x: 0, y: 0 },
    size: { width: 1440, height: 900 },
    fills: [{ type: 'SOLID', color: '#141619', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2A2F36', width: 1, visible: true }],
    metadata: {
      clipContent: true,
      cornerRadius: 0,
      blendMode: 'Normal',
      constraints: { horizontal: 'Left', vertical: 'Top' },
    },
  });

  const navGroup = engine.createNode(pageNoktura.id, {
    id: 'node-group-nav',
    type: NODE_TYPES.GROUP,
    name: 'Top Navigation',
    parentId: heroFrame.id,
    position: { x: 64, y: 36 },
    size: { width: 1312, height: 56 },
    fills: [{ type: 'SOLID', color: '#1D2127', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2E343E', width: 1, visible: true }],
    effects: [{ type: 'DROP_SHADOW', label: 'Drop shadow', visible: true }],
    metadata: { cornerRadius: 10, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left & Right', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-frame-cta',
    type: NODE_TYPES.FRAME,
    name: 'CTA Button',
    parentId: navGroup.id,
    position: { x: 1228, y: 46 },
    size: { width: 124, height: 36 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
    metadata: { text: 'Get Started', cornerRadius: 6, clipContent: true, blendMode: 'Normal', constraints: { horizontal: 'Right', vertical: 'Center' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-text-brand',
    type: NODE_TYPES.TEXT,
    name: 'Brand Wordmark',
    parentId: navGroup.id,
    position: { x: 92, y: 52 },
    size: { width: 140, height: 24 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    text: {
      characters: 'HF Fig Studio',
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 600,
      lineHeight: 1.3,
      autoResize: 'width',
    },
    metadata: { text: 'HF Fig Studio', cornerRadius: 0, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Center' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-rect-navbg',
    type: NODE_TYPES.RECTANGLE,
    name: 'Nav Surface',
    parentId: navGroup.id,
    position: { x: 64, y: 36 },
    size: { width: 1312, height: 56 },
    fills: [{ type: 'SOLID', color: '#1D2127', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2E343E', width: 1, visible: true }],
    metadata: { cornerRadius: 10, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Scale', vertical: 'Top' } },
  });

  const heroGroup = engine.createNode(pageNoktura.id, {
    id: 'node-group-hero',
    type: NODE_TYPES.GROUP,
    name: 'Hero Content',
    parentId: heroFrame.id,
    position: { x: 120, y: 196 },
    size: { width: 620, height: 320 },
    metadata: { cornerRadius: 0, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-text-headline',
    type: NODE_TYPES.TEXT,
    name: 'Display Headline',
    parentId: heroGroup.id,
    position: { x: 120, y: 196 },
    size: { width: 600, height: 132 },
    fills: [{ type: 'SOLID', color: '#F5F7FA', visible: true, opacity: 1 }],
    text: {
      characters: 'Design systems built for speed.',
      fontFamily: 'Inter',
      fontSize: 44,
      fontWeight: 700,
      lineHeight: 1.15,
      letterSpacing: -0.5,
      autoResize: 'height',
    },
    metadata: { text: 'Design systems built for speed.', cornerRadius: 0, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-text-subcopy',
    type: NODE_TYPES.TEXT,
    name: 'Hero Subcopy',
    parentId: heroGroup.id,
    position: { x: 120, y: 348 },
    size: { width: 520, height: 60 },
    opacity: 0.85,
    fills: [{ type: 'SOLID', color: '#9CA3AF', visible: true, opacity: 1 }],
    text: {
      characters: 'HF Fig Document Engine workspace powered by Express, EJS, and native ES Modules.',
      fontFamily: 'Inter',
      fontSize: 16,
      fontWeight: 400,
      lineHeight: 1.45,
      autoResize: 'height',
    },
    metadata: {
      text: 'HF Fig Document Engine workspace powered by Express, EJS, and native ES Modules.',
      cornerRadius: 0,
      clipContent: false,
      blendMode: 'Normal',
      constraints: { horizontal: 'Left', vertical: 'Top' },
    },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-rect-primary-btn',
    type: NODE_TYPES.RECTANGLE,
    name: 'Primary Button',
    parentId: heroGroup.id,
    position: { x: 120, y: 448 },
    size: { width: 184, height: 48 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#38B6FF', width: 1, visible: true }],
    effects: [{ type: 'DROP_SHADOW', label: 'Drop shadow', visible: true }],
    metadata: { text: 'Explore Canvas', cornerRadius: 8, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-vector-curve',
    type: NODE_TYPES.LINE,
    name: 'Grid Flourish',
    parentId: heroFrame.id,
    position: { x: 870, y: 230 },
    size: { width: 380, height: 320 },
    rotation: -8,
    strokes: [{ type: 'SOLID', color: '#38B6FF', width: 2, visible: true }],
    metadata: { variant: 'curve', cornerRadius: 0, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Right', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-ellipse-orb',
    type: NODE_TYPES.ELLIPSE,
    name: 'Accent Orb',
    parentId: heroFrame.id,
    position: { x: 840, y: 170 },
    size: { width: 440, height: 440 },
    opacity: 0.9,
    fills: [{ type: 'SOLID', color: '#1E3A5F', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#0D99FF', width: 1.5, visible: true }],
    effects: [{ type: 'LAYER_BLUR', label: 'Layer blur', visible: true }],
    metadata: { cornerRadius: 220, clipContent: false, blendMode: 'Screen', constraints: { horizontal: 'Right', vertical: 'Top' } },
  });

  const featureCard = engine.createNode(pageNoktura.id, {
    id: 'node-frame-card',
    type: NODE_TYPES.FRAME,
    name: 'Feature Card',
    parentId: heroFrame.id,
    position: { x: 120, y: 590 },
    size: { width: 1200, height: 220 },
    fills: [{ type: 'SOLID', color: '#1B1F24', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2E343E', width: 1, visible: true }],
    effects: [{ type: 'DROP_SHADOW', label: 'Drop shadow', visible: true }],
    metadata: { cornerRadius: 12, clipContent: true, blendMode: 'Normal', constraints: { horizontal: 'Left & Right', vertical: 'Bottom' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-text-card-title',
    type: NODE_TYPES.TEXT,
    name: 'Card Title',
    parentId: featureCard.id,
    position: { x: 168, y: 640 },
    size: { width: 280, height: 28 },
    fills: [{ type: 'SOLID', color: '#FFFFFF', visible: true, opacity: 1 }],
    text: {
      characters: 'Normalized Document Engine',
      fontFamily: 'Inter',
      fontSize: 18,
      fontWeight: 600,
      lineHeight: 1.3,
      autoResize: 'height',
    },
    metadata: { text: 'Normalized Document Engine', cornerRadius: 0, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  engine.createNode(pageNoktura.id, {
    id: 'node-rect-card-bg',
    type: NODE_TYPES.RECTANGLE,
    name: 'Card Surface',
    parentId: featureCard.id,
    position: { x: 144, y: 614 },
    size: { width: 360, height: 172 },
    fills: [{ type: 'SOLID', color: '#232830', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#343B46', width: 1, visible: true }],
    metadata: { cornerRadius: 8, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left', vertical: 'Top' } },
  });

  // Page 3 (TikTok) starter mobile artboard
  const tiktokFrame = engine.createNode(pageTiktok.id, {
    id: 'node-frame-tiktok',
    type: NODE_TYPES.FRAME,
    name: 'Mobile Feed Frame',
    position: { x: 0, y: 0 },
    size: { width: 390, height: 844 },
    fills: [{ type: 'SOLID', color: '#111216', visible: true, opacity: 1 }],
    strokes: [{ type: 'SOLID', color: '#2D313B', width: 1, visible: true }],
    metadata: { clipContent: true, cornerRadius: 24, blendMode: 'Normal', constraints: { horizontal: 'Center', vertical: 'Top' } },
  });

  engine.createNode(pageTiktok.id, {
    id: 'node-rect-tiktok-card',
    type: NODE_TYPES.RECTANGLE,
    name: 'Reel Overlay Card',
    parentId: tiktokFrame.id,
    position: { x: 24, y: 620 },
    size: { width: 342, height: 140 },
    fills: [{ type: 'SOLID', color: '#0D99FF', visible: true, opacity: 1 }],
    metadata: { text: 'HF Fig Mobile Concept', cornerRadius: 12, clipContent: false, blendMode: 'Normal', constraints: { horizontal: 'Left & Right', vertical: 'Bottom' } },
  });

  return engine.getDocument(doc.id);
}
