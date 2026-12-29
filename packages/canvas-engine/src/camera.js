import {
  DEFAULT_CAMERA,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
} from './constants.js';
import { CanvasEngineError } from './errors.js';
import { assertFiniteNumber, clamp } from './utils.js';

/**
 * Create an isolated Camera controller managing document-space camera translation and zoom.
 * `(x, y)` represents the document coordinate mapped to the top-left corner of the viewport.
 * @param {{
 *   x?: number,
 *   y?: number,
 *   zoom?: number,
 *   minZoom?: number,
 *   maxZoom?: number,
 *   onChange?: (state: { x: number, y: number, zoom: number }) => void
 * }} [options]
 */
export function createCamera(options = {}) {
  const minZoom = assertFiniteNumber(options.minZoom ?? DEFAULT_MIN_ZOOM, 'camera.minZoom', {
    exclusiveMin: 0,
  });
  const maxZoom = assertFiniteNumber(options.maxZoom ?? DEFAULT_MAX_ZOOM, 'camera.maxZoom', {
    min: minZoom,
  });

  const initialX = assertFiniteNumber(options.x ?? DEFAULT_CAMERA.x, 'camera.x');
  const initialY = assertFiniteNumber(options.y ?? DEFAULT_CAMERA.y, 'camera.y');
  const initialZoom = clamp(
    assertFiniteNumber(options.zoom ?? DEFAULT_CAMERA.zoom, 'camera.zoom', { exclusiveMin: 0 }),
    minZoom,
    maxZoom,
  );

  let state = {
    x: initialX,
    y: initialY,
    zoom: initialZoom,
  };

  const listeners = new Set();
  if (typeof options.onChange === 'function') {
    listeners.add(options.onChange);
  }

  function emitChange() {
    const snapshot = getState();
    for (const listener of listeners) {
      listener(snapshot);
    }
  }

  function getState() {
    return { x: state.x, y: state.y, zoom: state.zoom };
  }

  function clampZoom(value) {
    const num = assertFiniteNumber(value, 'camera.zoom', { exclusiveMin: 0 });
    return clamp(num, minZoom, maxZoom);
  }

  function setState(nextState = {}) {
    if (!nextState || typeof nextState !== 'object' || Array.isArray(nextState)) {
      throw new CanvasEngineError('INVALID_CAMERA_STATE', 'Camera state patch must be a plain object.');
    }

    const nextX = nextState.x !== undefined ? assertFiniteNumber(nextState.x, 'camera.x') : state.x;
    const nextY = nextState.y !== undefined ? assertFiniteNumber(nextState.y, 'camera.y') : state.y;
    const nextZoom = nextState.zoom !== undefined ? clampZoom(nextState.zoom) : state.zoom;

    state = { x: nextX, y: nextY, zoom: nextZoom };
    emitChange();
    return getState();
  }

  function panBy(deltaScreenX, deltaScreenY) {
    const dx = assertFiniteNumber(deltaScreenX, 'deltaScreenX');
    const dy = assertFiniteNumber(deltaScreenY, 'deltaScreenY');

    state = {
      x: state.x - dx / state.zoom,
      y: state.y - dy / state.zoom,
      zoom: state.zoom,
    };
    emitChange();
    return getState();
  }

  /**
   * Zoom keeping the document point under `(screenX, screenY)` fixed on screen.
   * @param {number} screenX
   * @param {number} screenY
   * @param {number} factor Multiplicative zoom factor (> 0)
   */
  function zoomAt(screenX, screenY, factor) {
    const sx = assertFiniteNumber(screenX, 'screenX');
    const sy = assertFiniteNumber(screenY, 'screenY');
    const scaleFactor = assertFiniteNumber(factor, 'zoomFactor', { exclusiveMin: 0 });
    return setZoomAt(state.zoom * scaleFactor, sx, sy);
  }

  /**
   * Set an explicit target zoom while anchoring at viewport point `(screenX, screenY)`.
   * @param {number} nextZoom
   * @param {number} screenX
   * @param {number} screenY
   */
  function setZoomAt(nextZoom, screenX, screenY) {
    const sx = assertFiniteNumber(screenX, 'screenX');
    const sy = assertFiniteNumber(screenY, 'screenY');
    const clampedZoom = clampZoom(nextZoom);

    const docAnchorX = sx / state.zoom + state.x;
    const docAnchorY = sy / state.zoom + state.y;

    state = {
      x: docAnchorX - sx / clampedZoom,
      y: docAnchorY - sy / clampedZoom,
      zoom: clampedZoom,
    };
    emitChange();
    return getState();
  }

  function zoomToCenter(nextZoom, viewport = { width: 0, height: 0 }) {
    const width = assertFiniteNumber(viewport?.width ?? 0, 'viewport.width', { min: 0 });
    const height = assertFiniteNumber(viewport?.height ?? 0, 'viewport.height', { min: 0 });
    return setZoomAt(nextZoom, width / 2, height / 2);
  }

  function zoomIn(viewportOrPoint = { width: 0, height: 0 }, factor = 1.25) {
    const scaleFactor = assertFiniteNumber(factor, 'zoomFactor', { exclusiveMin: 0 });
    if (typeof viewportOrPoint?.x === 'number' && typeof viewportOrPoint?.y === 'number') {
      return zoomAt(viewportOrPoint.x, viewportOrPoint.y, scaleFactor);
    }
    const width = assertFiniteNumber(viewportOrPoint?.width ?? 0, 'viewport.width', { min: 0 });
    const height = assertFiniteNumber(viewportOrPoint?.height ?? 0, 'viewport.height', { min: 0 });
    return zoomAt(width / 2, height / 2, scaleFactor);
  }

  function zoomOut(viewportOrPoint = { width: 0, height: 0 }, factor = 0.8) {
    const scaleFactor = assertFiniteNumber(factor, 'zoomFactor', { exclusiveMin: 0 });
    if (typeof viewportOrPoint?.x === 'number' && typeof viewportOrPoint?.y === 'number') {
      return zoomAt(viewportOrPoint.x, viewportOrPoint.y, scaleFactor);
    }
    const width = assertFiniteNumber(viewportOrPoint?.width ?? 0, 'viewport.width', { min: 0 });
    const height = assertFiniteNumber(viewportOrPoint?.height ?? 0, 'viewport.height', { min: 0 });
    return zoomAt(width / 2, height / 2, scaleFactor);
  }

  /**
   * Fit target document bounds inside the viewport with optional padding and maxZoom cap.
   * @param {{ x: number, y: number, width: number, height: number }} bounds
   * @param {{ width: number, height: number }} viewport
   * @param {{ padding?: number, maxZoom?: number }} [fitOptions]
   */
  function zoomToFit(bounds, viewport, fitOptions = {}) {
    if (!bounds || typeof bounds !== 'object') {
      throw new CanvasEngineError('INVALID_BOUNDS', 'zoomToFit requires a bounds object.');
    }
    const bx = assertFiniteNumber(bounds.x ?? 0, 'bounds.x');
    const by = assertFiniteNumber(bounds.y ?? 0, 'bounds.y');
    const bw = assertFiniteNumber(bounds.width, 'bounds.width', { exclusiveMin: 0 });
    const bh = assertFiniteNumber(bounds.height, 'bounds.height', { exclusiveMin: 0 });

    const vw = assertFiniteNumber(viewport?.width, 'viewport.width', { exclusiveMin: 0 });
    const vh = assertFiniteNumber(viewport?.height, 'viewport.height', { exclusiveMin: 0 });

    const padding = assertFiniteNumber(fitOptions.padding ?? 96, 'fitOptions.padding', { min: 0 });
    const maxCap = fitOptions.maxZoom !== undefined
      ? assertFiniteNumber(fitOptions.maxZoom, 'fitOptions.maxZoom', { exclusiveMin: 0 })
      : 1;

    const availableW = Math.max(1, vw - padding);
    const availableH = Math.max(1, vh - padding);
    const targetZoom = clampZoom(Math.min(availableW / bw, availableH / bh, maxCap));

    const centerX = bx + bw / 2;
    const centerY = by + bh / 2;

    state = {
      x: centerX - vw / (2 * targetZoom),
      y: centerY - vh / (2 * targetZoom),
      zoom: targetZoom,
    };
    emitChange();
    return getState();
  }

  function reset() {
    state = {
      x: DEFAULT_CAMERA.x,
      y: DEFAULT_CAMERA.y,
      zoom: clampZoom(DEFAULT_CAMERA.zoom),
    };
    emitChange();
    return getState();
  }

  function onChange(listener) {
    if (typeof listener !== 'function') {
      throw new CanvasEngineError('INVALID_LISTENER', 'Camera listener must be a function.');
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function clearListeners() {
    listeners.clear();
  }

  return {
    getState,
    setState,
    panBy,
    zoomAt,
    setZoomAt,
    zoomToCenter,
    zoomIn,
    zoomOut,
    zoomToFit,
    reset,
    clampZoom,
    onChange,
    clearListeners,
    getBounds: () => ({ minZoom, maxZoom }),
  };
}
