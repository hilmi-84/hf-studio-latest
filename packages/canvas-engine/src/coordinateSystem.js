import { assertFiniteNumber } from './utils.js';

function validatePoint(point, label) {
  if (!point || typeof point !== 'object') {
    assertFiniteNumber(undefined, `${label}.x`);
  }
  return {
    x: assertFiniteNumber(point.x, `${label}.x`),
    y: assertFiniteNumber(point.y, `${label}.y`),
  };
}

function validateCamera(camera) {
  return {
    x: assertFiniteNumber(camera?.x, 'camera.x'),
    y: assertFiniteNumber(camera?.y, 'camera.y'),
    zoom: assertFiniteNumber(camera?.zoom, 'camera.zoom', { exclusiveMin: 0 }),
  };
}

function validateViewportDpr(viewport) {
  return assertFiniteNumber(viewport?.dpr ?? 1, 'viewport.dpr', { exclusiveMin: 0 });
}

/**
 * Convert a point from document coordinates to CSS viewport coordinates.
 * @param {{ x: number, y: number }} docPoint
 * @param {{ x: number, y: number, zoom: number }} camera
 * @returns {{ x: number, y: number }}
 */
export function documentToViewport(docPoint, camera) {
  const pt = validatePoint(docPoint, 'docPoint');
  const cam = validateCamera(camera);
  return {
    x: (pt.x - cam.x) * cam.zoom,
    y: (pt.y - cam.y) * cam.zoom,
  };
}

/**
 * Convert a point from CSS viewport coordinates to document coordinates.
 * @param {{ x: number, y: number }} viewportPoint
 * @param {{ x: number, y: number, zoom: number }} camera
 * @returns {{ x: number, y: number }}
 */
export function viewportToDocument(viewportPoint, camera) {
  const pt = validatePoint(viewportPoint, 'viewportPoint');
  const cam = validateCamera(camera);
  return {
    x: pt.x / cam.zoom + cam.x,
    y: pt.y / cam.zoom + cam.y,
  };
}

/**
 * Convert a point from document coordinates to Canvas backing-store pixel coordinates.
 * @param {{ x: number, y: number }} docPoint
 * @param {{ x: number, y: number, zoom: number }} camera
 * @param {{ dpr?: number }} viewport
 * @returns {{ x: number, y: number }}
 */
export function documentToCanvasPixels(docPoint, camera, viewport = { dpr: 1 }) {
  const pt = validatePoint(docPoint, 'docPoint');
  const cam = validateCamera(camera);
  const dpr = validateViewportDpr(viewport);
  const scale = cam.zoom * dpr;
  return {
    x: (pt.x - cam.x) * scale,
    y: (pt.y - cam.y) * scale,
  };
}

/**
 * Convert a point from Canvas backing-store pixel coordinates to document coordinates.
 * @param {{ x: number, y: number }} pixelPoint
 * @param {{ x: number, y: number, zoom: number }} camera
 * @param {{ dpr?: number }} viewport
 * @returns {{ x: number, y: number }}
 */
export function canvasPixelsToDocument(pixelPoint, camera, viewport = { dpr: 1 }) {
  const pt = validatePoint(pixelPoint, 'pixelPoint');
  const cam = validateCamera(camera);
  const dpr = validateViewportDpr(viewport);
  const scale = cam.zoom * dpr;
  return {
    x: pt.x / scale + cam.x,
    y: pt.y / scale + cam.y,
  };
}

/**
 * Compute the 2D affine transform arguments `[a, b, c, d, e, f]` for CanvasRenderingContext2D.setTransform
 * mapping document coordinates directly into backing-store pixels.
 * @param {{ x: number, y: number, zoom: number }} camera
 * @param {{ dpr?: number }} viewport
 * @returns {[number, number, number, number, number, number]}
 */
export function getCanvasTransformMatrix(camera, viewport = { dpr: 1 }) {
  const cam = validateCamera(camera);
  const dpr = validateViewportDpr(viewport);
  const scale = cam.zoom * dpr;
  return [
    scale,
    0,
    0,
    scale,
    -cam.x * scale,
    -cam.y * scale,
  ];
}

/**
 * Compute the currently visible rectangle in document coordinates.
 * @param {{ x: number, y: number, zoom: number }} camera
 * @param {{ width: number, height: number }} viewport
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function getVisibleDocumentBounds(camera, viewport) {
  const cam = validateCamera(camera);
  const width = assertFiniteNumber(viewport?.width ?? 0, 'viewport.width', { min: 0 });
  const height = assertFiniteNumber(viewport?.height ?? 0, 'viewport.height', { min: 0 });
  return {
    x: cam.x,
    y: cam.y,
    width: width / cam.zoom,
    height: height / cam.zoom,
  };
}
