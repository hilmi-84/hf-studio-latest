export const STAGE_STATUSES = [
  'Planned',
  'In Progress',
  'Ready for Review',
  'Approved',
  'Rejected',
];

export const APP_INFO = {
  name: 'HF Fig',
  stack: 'Express + EJS + Vanilla JS ESM + SQLite + Drizzle ORM',
};

export {
  EDITOR_TOOLS,
  EDITOR_TOOL_GROUPS,
  TOOLBAR_GROUPS,
  TOOL_CATEGORIES,
  computeToolbarGroupOverflowSplit,
  computeToolbarOverflowSplit,
  getToolById,
  getToolbarGroupForTool,
  isPlaceholderTool,
  matchToolShortcut,
} from './tools.js';

export {
  DEFAULT_PRODUCT_ID,
  HF_STUDIO_BRAND,
  STUDIO_PRODUCTS,
  STUDIO_PRODUCT_IDS,
  STUDIO_PRODUCT_MAP,
  getProductById,
  isProductAvailable,
  isValidProductId,
  normalizeProductId,
  parseExplicitProductId,
} from './products.js';

export {
  extractSvgDimensions,
  isLikelySvgText,
  sanitizeSvgContent,
} from './svgSanitizer.js';

