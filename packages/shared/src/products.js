export const HF_STUDIO_BRAND = Object.freeze({
  name: 'HF Studio',
  logoUrl: '/assets/hf-studio-logo.png',
  workspaceUrl: '/files',
});

export const DEFAULT_PRODUCT_ID = 'frame';

export const STUDIO_PRODUCTS = Object.freeze([
  Object.freeze({
    id: 'frame',
    name: 'HF Frame',
    shortName: 'Frame',
    category: 'Design Editor',
    status: 'available',
    isAvailable: true,
    workspaceUrl: '/files/frame/',
    logoUrl: '/assets/aistudio/Glossy_Gradient_Ribbon_Emblem_5668a563.png',
    logoAlt: 'HF Frame',
    description: 'Interface design, vector drawing, components, and multi-page canvas projects.',
  }),
  Object.freeze({
    id: 'cut',
    name: 'HF Cut',
    shortName: 'Cut',
    category: 'Video Editor',
    status: 'coming_soon',
    isAvailable: false,
    workspaceUrl: '/files/cut/',
    logoUrl: null,
    logoAlt: 'HF Cut',
    description: 'Timeline-based video editing and sequencing inside HF Studio.',
  }),
  Object.freeze({
    id: 'deck',
    name: 'HF Deck',
    shortName: 'Deck',
    category: 'Presentations',
    status: 'coming_soon',
    isAvailable: false,
    workspaceUrl: '/files/deck/',
    logoUrl: null,
    logoAlt: 'HF Deck',
    description: 'Presentation decks and structured slide creation for teams.',
  }),
  Object.freeze({
    id: 'sketch',
    name: 'HF Sketch',
    shortName: 'Sketch',
    category: 'Drawing & Painting',
    status: 'coming_soon',
    isAvailable: false,
    workspaceUrl: '/files/sketch/',
    logoUrl: null,
    logoAlt: 'HF Sketch',
    description: 'Digital drawing, brushes, and freehand illustration canvases.',
  }),
  Object.freeze({
    id: 'doc',
    name: 'HF Doc',
    shortName: 'Doc',
    category: 'Notes & Documents',
    status: 'coming_soon',
    isAvailable: false,
    workspaceUrl: '/files/doc/',
    logoUrl: null,
    logoAlt: 'HF Doc',
    description: 'Long-form notes, technical specifications, and linked documents.',
  }),
]);

export const STUDIO_PRODUCT_MAP = new Map(
  STUDIO_PRODUCTS.map((product) => [product.id, product]),
);

export const STUDIO_PRODUCT_IDS = Object.freeze(STUDIO_PRODUCTS.map((product) => product.id));

export function isValidProductId(value) {
  if (typeof value !== 'string') return false;
  return STUDIO_PRODUCT_MAP.has(value.trim().toLowerCase());
}

export function parseExplicitProductId(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  return STUDIO_PRODUCT_MAP.has(normalized) ? normalized : null;
}

export function normalizeProductId(value, fallback = DEFAULT_PRODUCT_ID) {
  const parsed = parseExplicitProductId(value);
  return parsed || fallback;
}

export function getProductById(value, { fallbackToDefault = false } = {}) {
  const parsed = parseExplicitProductId(value);
  if (parsed) {
    return STUDIO_PRODUCT_MAP.get(parsed) || null;
  }
  return fallbackToDefault ? (STUDIO_PRODUCT_MAP.get(DEFAULT_PRODUCT_ID) || null) : null;
}

export function isProductAvailable(value) {
  const product = getProductById(value);
  return Boolean(product && product.isAvailable);
}
