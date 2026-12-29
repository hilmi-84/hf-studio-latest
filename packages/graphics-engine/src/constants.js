export const GRAPHICS_ENGINE_INFO = Object.freeze({
  packageName: '@hf-fig/graphics-engine',
  stage: 'STAGE-13',
  status: 'active',
});

export const ANCHOR_POINT_TYPES = Object.freeze({
  CORNER: 'CORNER',
  SMOOTH: 'SMOOTH',
  SYMMETRIC: 'SYMMETRIC',
});

export const BOOLEAN_OPERATIONS = Object.freeze({
  UNION: 'UNION',
  SUBTRACT: 'SUBTRACT',
  INTERSECT: 'INTERSECT',
  EXCLUDE: 'EXCLUDE',
});

export const FILL_TYPES = Object.freeze({
  SOLID: 'SOLID',
  GRADIENT_LINEAR: 'GRADIENT_LINEAR',
  GRADIENT_RADIAL: 'GRADIENT_RADIAL',
  IMAGE: 'IMAGE',
});

export const IMAGE_SCALE_MODES = Object.freeze({
  FILL: 'FILL',
  FIT: 'FIT',
  CROP: 'CROP',
  TILE: 'TILE',
});

export const MASK_TYPES = Object.freeze({
  VECTOR: 'VECTOR',
  ALPHA: 'ALPHA',
});

export const FILL_RULES = Object.freeze({
  NONZERO: 'nonzero',
  EVENODD: 'evenodd',
});

export const MASK_ELIGIBLE_NODE_TYPES = Object.freeze([
  'RECTANGLE',
  'ELLIPSE',
  'VECTOR',
]);

export const BOOLEAN_ELIGIBLE_NODE_TYPES = Object.freeze([
  'RECTANGLE',
  'ELLIPSE',
  'VECTOR',
]);

export const IMAGE_FILL_ELIGIBLE_NODE_TYPES = Object.freeze([
  'RECTANGLE',
  'ELLIPSE',
  'FRAME',
  'SECTION',
  'VECTOR',
]);

export const DEFAULT_GRADIENT_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#0D99FF', opacity: 1 }),
  Object.freeze({ position: 1, color: '#7B61FF', opacity: 1 }),
]);

export const DEFAULT_LINEAR_START = Object.freeze({ x: 0, y: 0.5 });
export const DEFAULT_LINEAR_END = Object.freeze({ x: 1, y: 0.5 });
export const DEFAULT_RADIAL_CENTER = Object.freeze({ x: 0.5, y: 0.5 });
export const DEFAULT_RADIAL_RADIUS = 0.5;
export const DEFAULT_VECTOR_STROKE = Object.freeze({
  type: 'SOLID',
  color: '#E6E6E6',
  width: 2,
  opacity: 1,
  align: 'CENTER',
  visible: true,
});
export const DEFAULT_VECTOR_FILL = Object.freeze({
  type: 'SOLID',
  color: '#0D99FF',
  opacity: 1,
  visible: true,
});
