export function initZoom({ bus, viewportEl, canvasEngine }) {
  const zoomLabels = document.querySelectorAll('[data-field="zoom-percent"]');
  const zoomPresetButtons = document.querySelectorAll('[data-zoom-preset]');

  let lastZoomText = '';
  let wheelRafId = null;
  let pendingPanX = 0;
  let pendingPanY = 0;
  let pendingZoomFactor = 1;
  let pendingZoomPoint = null;

  function updateZoomReadouts() {
    const cam = canvasEngine.getCamera();
    const pct = `${Math.round(cam.zoom * 100)}%`;
    if (pct === lastZoomText) return;
    lastZoomText = pct;
    for (const el of zoomLabels) {
      el.textContent = pct;
    }
  }

  function flushWheel() {
    if (wheelRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(wheelRafId);
    }
    wheelRafId = null;

    if (pendingZoomFactor !== 1 && pendingZoomPoint) {
      const factor = pendingZoomFactor;
      const pt = pendingZoomPoint;
      pendingZoomFactor = 1;
      pendingZoomPoint = null;
      canvasEngine.camera.zoomAt(pt.x, pt.y, factor);
    }
    if (pendingPanX !== 0 || pendingPanY !== 0) {
      const dx = pendingPanX;
      const dy = pendingPanY;
      pendingPanX = 0;
      pendingPanY = 0;
      canvasEngine.camera.panBy(dx, dy);
    }
  }

  function scheduleWheelFlush() {
    if (typeof window?.requestAnimationFrame === 'function') {
      if (wheelRafId === null) {
        wheelRafId = window.requestAnimationFrame(() => {
          wheelRafId = null;
          flushWheel();
        });
      }
      return;
    }
    flushWheel();
  }

  function setZoomAtPoint(nextZoom, clientX, clientY) {
    if (!viewportEl || typeof clientX !== 'number' || typeof clientY !== 'number') {
      canvasEngine.camera.zoomToCenter(nextZoom, canvasEngine.getViewport());
      return;
    }

    const rect = viewportEl.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;
    canvasEngine.camera.setZoomAt(nextZoom, screenX, screenY);
  }

  function fitToScreen() {
    const vp = canvasEngine.getViewport();
    if (vp.width <= 0 || vp.height <= 0) return;
    canvasEngine.fitActivePage({ padding: 72, maxZoom: 1 });
  }

  for (const btn of zoomPresetButtons) {
    btn.addEventListener('click', () => {
      const preset = btn.dataset.zoomPreset;
      if (preset === 'fit') {
        fitToScreen();
      } else {
        const numeric = Number(preset);
        if (numeric > 0) {
          setZoomAtPoint(numeric);
        }
      }
      bus.emit('overlay:close-all');
    });
  }

  bus.on('zoom:step', ({ direction }) => {
    const vp = canvasEngine.getViewport();
    if (direction > 0) {
      canvasEngine.camera.zoomIn(vp, 1.25);
    } else {
      canvasEngine.camera.zoomOut(vp, 0.8);
    }
  });

  bus.on('zoom:set', ({ zoom }) => {
    if (typeof zoom === 'number' && zoom > 0) {
      canvasEngine.camera.zoomToCenter(zoom, canvasEngine.getViewport());
    }
  });

  bus.on('zoom:fit', fitToScreen);

  const onWheel = (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      const rect = viewportEl.getBoundingClientRect();
      pendingZoomFactor *= factor;
      pendingZoomPoint = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    } else {
      pendingPanX -= event.deltaX;
      pendingPanY -= event.deltaY;
    }
    scheduleWheelFlush();
  };

  if (viewportEl) {
    viewportEl.addEventListener('wheel', onWheel, { passive: false });
  }

  updateZoomReadouts();

  return {
    setZoomAtPoint,
    fitToScreen,
    updateZoomReadouts,
    destroy() {
      if (wheelRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(wheelRafId);
      }
      wheelRafId = null;
      pendingPanX = 0;
      pendingPanY = 0;
      pendingZoomFactor = 1;
      pendingZoomPoint = null;
      if (viewportEl) {
        viewportEl.removeEventListener('wheel', onWheel);
      }
    },
  };
}
