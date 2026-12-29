export const CANVAS_ENGINE_INFO = Object.freeze({
  packageName: '@hf-fig/canvas-engine',
  stage: 'STAGE-04',
  status: 'active',
});

export const DEFAULT_MIN_ZOOM = 0.05;
export const DEFAULT_MAX_ZOOM = 16;

export const DEFAULT_CAMERA = Object.freeze({
  x: 0,
  y: 0,
  zoom: 1,
});

export const DEFAULT_VIEWPORT = Object.freeze({
  width: 1280,
  height: 720,
  dpr: 1,
});

export const DEFAULT_WORKSPACE_BACKGROUND = '#3A3A3A';

export const DEFAULT_GRID_OPTIONS = Object.freeze({
  visible: true,
  baseStep: 20,
  majorInterval: 5,
  minorColor: 'rgba(255, 255, 255, 0.11)',
  majorColor: 'rgba(255, 255, 255, 0.18)',
  originColor: 'rgba(13, 153, 255, 0.22)',
});

export const SUPPORTED_NODE_TYPES = Object.freeze({
  FRAME: 'FRAME',
  SECTION: 'SECTION',
  GROUP: 'GROUP',
  COMPONENT: 'COMPONENT',
  INSTANCE: 'INSTANCE',
  RECTANGLE: 'RECTANGLE',
  ELLIPSE: 'ELLIPSE',
  LINE: 'LINE',
  TEXT: 'TEXT',
  VECTOR: 'VECTOR',
});
