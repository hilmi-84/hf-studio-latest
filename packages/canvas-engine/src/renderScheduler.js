import { CanvasEngineError } from './errors.js';

function createDefaultFrameAdapter() {
  if (
    typeof globalThis.requestAnimationFrame === 'function' &&
    typeof globalThis.cancelAnimationFrame === 'function'
  ) {
    return {
      requestFrame: (cb) => globalThis.requestAnimationFrame(cb),
      cancelFrame: (id) => globalThis.cancelAnimationFrame(id),
    };
  }
  return {
    requestFrame: (cb) => setTimeout(() => cb(Date.now()), 16),
    cancelFrame: (id) => clearTimeout(id),
  };
}

/**
 * Create a coalescing render scheduler with dependency-injected frame scheduling.
 * Ensures at most one animation frame is queued at a time and cleans up completely on destroy().
 * @param {() => void} onRender
 * @param {{
 *   requestFrame?: (cb: (ts: number) => void) => unknown,
 *   cancelFrame?: (handle: unknown) => void
 * }} [adapter]
 */
export function createRenderScheduler(onRender, adapter) {
  if (typeof onRender !== 'function') {
    throw new CanvasEngineError('INVALID_RENDER_CALLBACK', 'Render scheduler requires an onRender callback.');
  }

  const frameAdapter = adapter?.requestFrame && adapter?.cancelFrame
    ? adapter
    : createDefaultFrameAdapter();

  let running = true;
  let destroyed = false;
  let pendingHandle = null;
  let renderCount = 0;

  function cancelPending() {
    if (pendingHandle !== null) {
      frameAdapter.cancelFrame(pendingHandle);
      pendingHandle = null;
    }
  }

  function flushFrame() {
    if (destroyed) {
      pendingHandle = null;
      return;
    }
    pendingHandle = null;
    if (!running) return;
    renderCount += 1;
    onRender();
  }

  function requestRender() {
    if (destroyed || !running) return false;
    if (pendingHandle !== null) return true;
    pendingHandle = frameAdapter.requestFrame(flushFrame);
    return true;
  }

  function renderNow() {
    if (destroyed) return false;
    cancelPending();
    renderCount += 1;
    onRender();
    return true;
  }

  function start() {
    if (destroyed) return false;
    running = true;
    return true;
  }

  function stop() {
    running = false;
    cancelPending();
  }

  function destroy() {
    destroyed = true;
    running = false;
    cancelPending();
  }

  return {
    requestRender,
    renderNow,
    start,
    stop,
    destroy,
    isRunning: () => running,
    isDestroyed: () => destroyed,
    hasPendingFrame: () => pendingHandle !== null,
    getRenderCount: () => renderCount,
  };
}
