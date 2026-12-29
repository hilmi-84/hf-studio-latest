export {
  CANVAS_ENGINE_INFO,
  DEFAULT_CAMERA,
  DEFAULT_GRID_OPTIONS,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  DEFAULT_VIEWPORT,
  DEFAULT_WORKSPACE_BACKGROUND,
  SUPPORTED_NODE_TYPES,
} from './constants.js';

export { CanvasEngineError } from './errors.js';

export {
  assertFiniteNumber,
  clamp,
  degToRad,
  parseHexColor,
  resolveColorWithOpacity,
} from './utils.js';

export {
  canvasPixelsToDocument,
  documentToCanvasPixels,
  documentToViewport,
  getCanvasTransformMatrix,
  getVisibleDocumentBounds,
  viewportToDocument,
} from './coordinateSystem.js';

export { createCamera } from './camera.js';
export { createViewport, getVisibleDocumentRect } from './viewport.js';
export { createRenderScheduler } from './renderScheduler.js';

export {
  resolveCornerRadius,
  resolveNodeFills,
  resolveNodeOpacity,
  resolveNodeStrokes,
} from './styleResolver.js';

export {
  applyFrameClip,
  traceRoundedRectPath,
} from './clipping.js';

export {
  clearGridPatternCache,
  computeAdaptiveGridStep,
  renderGrid,
} from './gridRenderer.js';

export {
  renderEllipseShape,
  renderFrameShape,
  renderGroupShape,
  renderLineShape,
  renderRectangleShape,
  renderTextNode,
  renderTextPreview,
  renderUnsupportedNodeFallback,
} from './shapeRenderer.js';

export {
  computeNodeVisualBounds,
  getBranchVisualBounds,
  renderNodeBranch,
} from './nodeRenderer.js';
export { renderPageTree } from './pageRenderer.js';
export { createRenderer } from './renderer.js';

export {
  distancePointToSegment,
  hitTestPage,
  isPointInEllipse,
  isPointInNode,
  isPointInRect,
  toNodeUnrotatedPoint,
} from './hitTest.js';

export {
  THUMBNAIL_DEFAULT_BACKGROUND,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_PADDING_PX,
  THUMBNAIL_WEBP_QUALITY,
  THUMBNAIL_WIDTH,
  cloneDocumentSnapshot,
  computeNodeGeometryBounds,
  computeThumbnailCamera,
  computeTreeBounds,
  createThumbnailScheduler,
  renderEmptyThumbnailScene,
  renderSnapshotThumbnail,
  resolveThumbnailBackground,
} from './thumbnailRenderer.js';

export { createCanvasEngine } from './canvasEngine.js';
