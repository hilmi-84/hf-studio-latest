export function initPan({ state, bus, viewportEl, canvasEngine }) {
  if (!viewportEl) {
    return { destroy() {} };
  }

  let isPanning = false;
  let lastX = 0;
  let lastY = 0;
  let pendingDx = 0;
  let pendingDy = 0;
  let panRafId = null;

  function flushPan() {
    if (panRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(panRafId);
    }
    panRafId = null;
    if (pendingDx !== 0 || pendingDy !== 0) {
      const dx = pendingDx;
      const dy = pendingDy;
      pendingDx = 0;
      pendingDy = 0;
      canvasEngine.camera.panBy(dx, dy);
    }
  }

  function canPanStart(event) {
    if (state.textEditor?.isEditing?.() && event.target?.closest?.('[data-text-editor-overlay]')) {
      return false;
    }
    if (event.button === 1) return true;
    if (event.button === 0 && (state.activeTool === 'hand' || state.isSpacePanning)) {
      return true;
    }
    return false;
  }

  const onMouseDown = (event) => {
    if (!canPanStart(event)) return;
    event.preventDefault();
    isPanning = true;
    lastX = event.clientX;
    lastY = event.clientY;
    pendingDx = 0;
    pendingDy = 0;
    viewportEl.classList.add('is-panning');
  };

  const onMouseMove = (event) => {
    if (!isPanning) return;
    pendingDx += event.clientX - lastX;
    pendingDy += event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    if (typeof window?.requestAnimationFrame === 'function') {
      if (panRafId === null) {
        panRafId = window.requestAnimationFrame(() => {
          panRafId = null;
          flushPan();
        });
      }
      return;
    }
    flushPan();
  };

  const onMouseUp = () => {
    if (!isPanning) return;
    flushPan();
    isPanning = false;
    viewportEl.classList.remove('is-panning');
  };

  viewportEl.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('pointercancel', onMouseUp);
  window.addEventListener('blur', onMouseUp);

  const unsubscribeSpace = bus.on('pan:space-toggle', ({ active }) => {
    viewportEl.classList.toggle('is-space-ready', active);
  });

  return {
    destroy() {
      flushPan();
      viewportEl.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('pointercancel', onMouseUp);
      window.removeEventListener('blur', onMouseUp);
      if (typeof unsubscribeSpace === 'function') unsubscribeSpace();
    },
  };
}
