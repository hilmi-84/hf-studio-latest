import {
  hitTestPage,
  renderNodeBranch,
  renderPageTree,
} from '/packages/canvas-engine/src/index.js';
import {
  PROTOTYPE_ACTIONS,
  PROTOTYPE_TRIGGERS,
  computeFrameScrollBounds,
  getFramePrototypeScroll,
  getNodeInteractions,
  listDocumentFrames,
  resolvePreviewFlows,
  sanitizeExternalUrl,
} from '/packages/editor-core/src/index.js';
import { initCustomSelects, syncCustomSelect } from '../components/dropdown.js';
import { awaitPendingCustomFonts } from '../core/fontLoader.js';

const VIEWPORT_PRESETS = Object.freeze({
  fit: null,
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
});

function computeFrameTransitionKeyframes(transition, width, height) {
  const type = transition?.type || 'instant';
  const dir = transition?.direction || 'left';
  if (type === 'dissolve') {
    return {
      incoming: [{ opacity: 0 }, { opacity: 1 }],
      outgoing: [{ opacity: 1 }, { opacity: 0 }],
    };
  }
  let dx = width;
  let dy = 0;
  if (dir === 'right') { dx = -width; dy = 0; }
  else if (dir === 'top') { dx = 0; dy = height; }
  else if (dir === 'bottom') { dx = 0; dy = -height; }

  if (type === 'move_in' || type === 'slide_in') {
    return {
      incoming: [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
      outgoing: [{ transform: 'translate(0px, 0px)', opacity: 1 }, { transform: 'translate(0px, 0px)', opacity: 0.7 }],
    };
  }
  if (type === 'move_out' || type === 'slide_out') {
    return {
      incoming: [{ opacity: 0.8 }, { opacity: 1 }],
      outgoing: [{ transform: 'translate(0px, 0px)' }, { transform: `translate(${-dx}px, ${-dy}px)` }],
    };
  }
  if (type === 'push') {
    return {
      incoming: [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
      outgoing: [{ transform: 'translate(0px, 0px)' }, { transform: `translate(${-dx}px, ${-dy}px)` }],
    };
  }
  return null;
}

const OPPOSITE_DIRECTION = Object.freeze({
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
});

function reverseTransition(transition) {
  if (!transition || typeof transition !== 'object') {
    return { type: 'dissolve', direction: 'right', durationMs: 220 };
  }
  const typeMap = {
    move_in: 'move_out',
    move_out: 'move_in',
    slide_in: 'slide_out',
    slide_out: 'slide_in',
  };
  return {
    type: typeMap[transition.type] || transition.type || 'dissolve',
    direction: OPPOSITE_DIRECTION[transition.direction] || 'right',
    durationMs: transition.durationMs ?? 220,
  };
}

export function initPrototypePreview({ state, bus, getEngine, getDocumentId, getImageProvider = null }) {
  const overlayEl = document.querySelector('[data-component="prototype-preview"]');
  const flowSelectEl = document.querySelector('[data-preview-flow-select]');
  const frameNameEl = document.querySelector('[data-preview-frame-name]');
  const backBtn = document.querySelector('[data-action="preview-back"]');
  const restartBtn = document.querySelector('[data-action="preview-restart"]');
  const closeBtn = document.querySelector('[data-action="preview-close"]');
  const viewportSelectEl = document.querySelector('[data-preview-viewport-select]');
  const stageEl = document.querySelector('[data-preview-stage]');
  const deviceEl = document.querySelector('[data-preview-device]');
  const hostEl = document.querySelector('[data-preview-canvas-host]');
  const currentCanvas = document.querySelector('[data-preview-canvas-current]');
  const outgoingCanvas = document.querySelector('[data-preview-canvas-outgoing]');
  const overlayScrim = document.querySelector('[data-preview-overlay-scrim]');
  const overlayCanvas = document.querySelector('[data-preview-overlay-canvas]');
  const emptyEl = document.querySelector('[data-preview-empty]');
  const toastEl = document.querySelector('[data-preview-toast]');

  if (!overlayEl || !currentCanvas) return null;

  let isOpen = false;
  let currentFrameId = null;
  let historyStack = [];
  let activeOverlay = null;
  let scrollOffsetX = 0;
  let scrollOffsetY = 0;
  let currentScale = 1;
  let viewportPreset = 'fit';
  let activeFlowId = null;
  let activeAnimations = [];
  let hoverNodeId = null;
  let pressNodeId = null;
  let dragState = null;
  let suppressNextClick = false;
  let toastTimer = null;
  let branchCache = null;
  let scrollBoundsCache = null;
  let pendingMoveEvent = null;
  let moveRafId = null;
  let wheelRafId = null;

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2200);
  }

  function cancelAnimations() {
    for (const anim of activeAnimations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    activeAnimations = [];
    if (outgoingCanvas) {
      outgoingCanvas.hidden = true;
    }
  }

  function resolveEngine() {
    return typeof getEngine === 'function' ? getEngine() : state?.engine;
  }

  function resolveDocId() {
    return typeof getDocumentId === 'function' ? getDocumentId() : state?.documentId;
  }

  function getImageProviderFn() {
    if (typeof getImageProvider === 'function') return getImageProvider();
    if (state?.imageCache) return (id) => state.imageCache.getImageEntry(id);
    return null;
  }

  function resolveNodeRO(engine, nodeId) {
    if (!engine || !nodeId) return null;
    return typeof engine.getReadonlyNode === 'function'
      ? engine.getReadonlyNode(nodeId)
      : engine.getNode(nodeId);
  }

  function resolvePageRO(engine, pageId) {
    if (!engine || !pageId) return null;
    return typeof engine.getReadonlyPage === 'function'
      ? engine.getReadonlyPage(pageId)
      : engine.getPage(pageId);
  }

  function resolveTreeRO(engine, pageId) {
    if (!engine || !pageId) return [];
    return typeof engine.getReadonlyNodeTree === 'function'
      ? engine.getReadonlyNodeTree(pageId)
      : engine.getNodeTree(pageId);
  }

  function findBranch(engine, frameId) {
    const node = resolveNodeRO(engine, frameId);
    if (!node || !node.pageId) return null;
    const pageRev = typeof engine.getPageRevision === 'function'
      ? engine.getPageRevision(node.pageId)
      : null;
    if (
      branchCache
      && branchCache.engine === engine
      && branchCache.frameId === frameId
      && branchCache.pageId === node.pageId
      && pageRev !== null
      && branchCache.pageRev === pageRev
    ) {
      return branchCache.branch;
    }
    const tree = resolveTreeRO(engine, node.pageId);
    const walk = (branches) => {
      for (const b of branches) {
        if (b?.node?.id === frameId) return b;
        const nested = walk(b.children || []);
        if (nested) return nested;
      }
      return null;
    };
    const found = walk(tree);
    if (pageRev !== null) {
      branchCache = {
        engine,
        frameId,
        pageId: node.pageId,
        pageRev,
        branch: found,
      };
    }
    return found;
  }

  function computeDisplayDimensions(frame) {
    const fw = Math.max(1, Number(frame?.size?.width ?? 1280));
    const fh = Math.max(1, Number(frame?.size?.height ?? 800));
    const stageRect = stageEl?.getBoundingClientRect?.() || { width: 1200, height: 760 };
    const maxW = Math.max(240, stageRect.width - 56);
    const maxH = Math.max(200, stageRect.height - 56);

    const preset = VIEWPORT_PRESETS[viewportPreset];
    if (preset) {
      const boxScale = Math.min(1, maxW / preset.width, maxH / preset.height);
      return {
        canvasW: Math.round(preset.width * boxScale),
        canvasH: Math.round(preset.height * boxScale),
        scale: Math.min((preset.width * boxScale) / fw, (preset.height * boxScale) / fh),
      };
    }
    const scale = Math.min(1, maxW / fw, maxH / fh);
    return {
      canvasW: Math.max(1, Math.round(fw * scale)),
      canvasH: Math.max(1, Math.round(fh * scale)),
      scale,
    };
  }

  function renderFrameToCanvas(canvasEl, frame, { canvasW, canvasH, scale, scrollX = 0, scrollY = 0 }) {
    const engine = resolveEngine();
    if (!canvasEl || !engine || !frame) return;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const nextW = Math.max(1, Math.round(canvasW * dpr));
    const nextH = Math.max(1, Math.round(canvasH * dpr));
    if (canvasEl.width !== nextW) canvasEl.width = nextW;
    if (canvasEl.height !== nextH) canvasEl.height = nextH;
    const cssW = `${canvasW}px`;
    const cssH = `${canvasH}px`;
    if (canvasEl.style.width !== cssW) canvasEl.style.width = cssW;
    if (canvasEl.style.height !== cssH) canvasEl.style.height = cssH;

    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasW, canvasH);
    ctx.fillStyle = '#1d1d1d';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const branch = findBranch(engine, frame.id);
    if (!branch) return;

    const fw = Math.max(1, Number(frame.size?.width ?? 1));
    const fh = Math.max(1, Number(frame.size?.height ?? 1));
    const ox = (canvasW - fw * scale) / 2;
    const oy = (canvasH - fh * scale) / 2;

    const page = resolvePageRO(engine, frame.pageId);
    const fx = Number(frame.position?.x ?? 0) + scrollX;
    const fy = Number(frame.position?.y ?? 0) + scrollY;

    renderPageTree(ctx, {
      page,
      tree: [branch],
      documentEngine: engine,
      camera: { x: fx - ox / scale, y: fy - oy / scale, zoom: scale },
      viewport: { width: canvasW, height: canvasH, dpr },
      showFrameLabels: false,
      imageProvider: getImageProviderFn(),
    });
  }

  function renderCurrent({ transition = null, previousFrameId = null } = {}) {
    const engine = resolveEngine();
    if (!engine) return;
    const frame = currentFrameId ? engine.getNode(currentFrameId) : null;

    if (backBtn) backBtn.disabled = historyStack.length === 0 && !activeOverlay;

    if (!frame) {
      if (emptyEl) emptyEl.hidden = false;
      if (deviceEl) deviceEl.hidden = true;
      if (frameNameEl) frameNameEl.textContent = '—';
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (deviceEl) {
      deviceEl.hidden = false;
      deviceEl.dataset.viewportPreset = viewportPreset;
    }
    if (frameNameEl) frameNameEl.textContent = frame.name;

    const dims = computeDisplayDimensions(frame);
    currentScale = dims.scale;
    if (hostEl) {
      hostEl.style.width = `${dims.canvasW}px`;
      hostEl.style.height = `${dims.canvasH}px`;
    }

    cancelAnimations();
    const shouldAnimate = transition && transition.type && transition.type !== 'instant'
      && previousFrameId && previousFrameId !== frame.id
      && typeof currentCanvas.animate === 'function'
      && outgoingCanvas;

    if (shouldAnimate) {
      const prevFrame = engine.getNode(previousFrameId);
      if (prevFrame) {
        renderFrameToCanvas(outgoingCanvas, prevFrame, dims);
        outgoingCanvas.hidden = false;
      }
    }

    renderFrameToCanvas(currentCanvas, frame, { ...dims, scrollX: scrollOffsetX, scrollY: scrollOffsetY });

    if (shouldAnimate) {
      const kf = computeFrameTransitionKeyframes(transition, dims.canvasW, dims.canvasH);
      const duration = Math.max(50, Math.min(2500, Number(transition.durationMs) || 300));
      if (kf) {
        try {
          const inAnim = currentCanvas.animate(kf.incoming, { duration, easing: 'ease-out', fill: 'both' });
          const outAnim = outgoingCanvas.animate(kf.outgoing, { duration, easing: 'ease-out', fill: 'both' });
          activeAnimations.push(inAnim, outAnim);
          inAnim.onfinish = () => {
            if (outgoingCanvas) outgoingCanvas.hidden = true;
          };
        } catch {
          if (outgoingCanvas) outgoingCanvas.hidden = true;
        }
      }
    }

    renderOverlay();
  }

  function renderOverlay() {
    if (!overlayScrim || !overlayCanvas) return;
    if (!activeOverlay) {
      overlayScrim.hidden = true;
      return;
    }
    const engine = resolveEngine();
    const ovFrame = engine?.getNode(activeOverlay.frameId);
    if (!ovFrame) {
      activeOverlay = null;
      overlayScrim.hidden = true;
      return;
    }

    overlayScrim.hidden = false;
    overlayScrim.dataset.overlayPosition = activeOverlay.position || 'center';

    const fw = Math.max(1, Number(ovFrame.size?.width ?? 320));
    const fh = Math.max(1, Number(ovFrame.size?.height ?? 240));
    const maxW = Math.max(160, (hostEl?.clientWidth || 800) * 0.9);
    const maxH = Math.max(120, (hostEl?.clientHeight || 600) * 0.9);
    const scale = Math.min(currentScale || 1, maxW / fw, maxH / fh);
    const cw = Math.max(1, Math.round(fw * scale));
    const ch = Math.max(1, Math.round(fh * scale));

    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const nextOw = Math.max(1, Math.round(cw * dpr));
    const nextOh = Math.max(1, Math.round(ch * dpr));
    if (overlayCanvas.width !== nextOw) overlayCanvas.width = nextOw;
    if (overlayCanvas.height !== nextOh) overlayCanvas.height = nextOh;
    const cssOw = `${cw}px`;
    const cssOh = `${ch}px`;
    if (overlayCanvas.style.width !== cssOw) overlayCanvas.style.width = cssOw;
    if (overlayCanvas.style.height !== cssOh) overlayCanvas.style.height = cssOh;
    const ctx = overlayCanvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const branch = findBranch(engine, ovFrame.id);
      if (branch) {
        ctx.save();
        ctx.scale(scale, scale);
        ctx.translate(-Number(ovFrame.position?.x ?? 0), -Number(ovFrame.position?.y ?? 0));
        renderNodeBranch(ctx, branch, {
          documentEngine: engine,
          imageProvider: getImageProviderFn(),
        });
        ctx.restore();
      }
    }
  }

  function pointerToDocPoint(canvasEl, frame, scale, clientX, clientY, scrollX = 0, scrollY = 0) {
    const rect = canvasEl.getBoundingClientRect();
    const lx = clientX - rect.left;
    const ly = clientY - rect.top;
    const fw = Math.max(1, Number(frame?.size?.width ?? 1));
    const fh = Math.max(1, Number(frame?.size?.height ?? 1));
    const ox = (rect.width - fw * scale) / 2;
    const oy = (rect.height - fh * scale) / 2;
    const fx = Number(frame?.position?.x ?? 0) + scrollX;
    const fy = Number(frame?.position?.y ?? 0) + scrollY;
    return {
      x: fx + (lx - ox) / scale,
      y: fy + (ly - oy) / scale,
    };
  }

  function findInteractiveNodeForTrigger(frameId, docPt, triggerType) {
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, frameId);
    if (!frame || !frame.pageId) return null;
    const branch = findBranch(engine, frame.id);
    if (!branch) return null;
    const hit = hitTestPage(engine, frame.pageId, docPt, { branches: [branch] });
    let cursor = hit;
    while (cursor) {
      const match = getNodeInteractions(cursor).find((i) => i.trigger === triggerType);
      if (match) return { node: cursor, interaction: match };
      if (cursor.id === frameId) break;
      cursor = cursor.parentId ? resolveNodeRO(engine, cursor.parentId) : null;
    }
    return null;
  }

  function inspectPointInteractions(frameId, docPt) {
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, frameId);
    if (!frame || !frame.pageId) return null;
    const branch = findBranch(engine, frame.id);
    if (!branch) return null;
    const hit = hitTestPage(engine, frame.pageId, docPt, { branches: [branch] });
    if (!hit) {
      return {
        hit: null,
        hasInteractive: false,
        onClickMatch: null,
        onDragMatch: null,
        whileHoveringMatch: null,
        whilePressingMatch: null,
      };
    }

    let onClickMatch = null;
    let onDragMatch = null;
    let whileHoveringMatch = null;
    let whilePressingMatch = null;

    let cursor = hit;
    while (cursor) {
      const interactions = getNodeInteractions(cursor);
      for (let i = 0; i < interactions.length; i += 1) {
        const ix = interactions[i];
        if (!onClickMatch && ix.trigger === PROTOTYPE_TRIGGERS.ON_CLICK) {
          onClickMatch = { node: cursor, interaction: ix };
        } else if (!onDragMatch && ix.trigger === PROTOTYPE_TRIGGERS.ON_DRAG) {
          onDragMatch = { node: cursor, interaction: ix };
        } else if (!whileHoveringMatch && ix.trigger === PROTOTYPE_TRIGGERS.WHILE_HOVERING) {
          whileHoveringMatch = { node: cursor, interaction: ix };
        } else if (!whilePressingMatch && ix.trigger === PROTOTYPE_TRIGGERS.WHILE_PRESSING) {
          whilePressingMatch = { node: cursor, interaction: ix };
        }
      }
      if (
        (onClickMatch && onDragMatch && whileHoveringMatch && whilePressingMatch)
        || cursor.id === frameId
      ) {
        break;
      }
      cursor = cursor.parentId ? resolveNodeRO(engine, cursor.parentId) : null;
    }

    return {
      hit,
      hasInteractive: Boolean(onClickMatch || onDragMatch || whileHoveringMatch),
      onClickMatch,
      onDragMatch,
      whileHoveringMatch,
      whilePressingMatch,
    };
  }

  function cancelPendingMove() {
    if (moveRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(moveRafId);
    }
    moveRafId = null;
    pendingMoveEvent = null;
  }

  function cancelPendingWheel() {
    if (wheelRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(wheelRafId);
    }
    wheelRafId = null;
  }

  function getCachedScrollBounds(engine, frame) {
    const pageRev = typeof engine?.getPageRevision === 'function' && frame?.pageId
      ? engine.getPageRevision(frame.pageId)
      : null;
    if (
      scrollBoundsCache
      && scrollBoundsCache.engine === engine
      && scrollBoundsCache.frameId === frame.id
      && pageRev !== null
      && scrollBoundsCache.pageRev === pageRev
    ) {
      return scrollBoundsCache.bounds;
    }
    const bounds = computeFrameScrollBounds(engine, frame);
    if (pageRev !== null) {
      scrollBoundsCache = { engine, frameId: frame.id, pageRev, bounds };
    }
    return bounds;
  }

  function executeInteraction(interaction) {
    if (!interaction) return;
    const engine = resolveEngine();
    if (!engine) return;

    switch (interaction.action) {
      case PROTOTYPE_ACTIONS.NAVIGATE_TO: {
        const dest = interaction.destinationId ? resolveNodeRO(engine, interaction.destinationId) : null;
        if (!dest) {
          showToast('Destination frame is unavailable.');
          return;
        }
        const prev = currentFrameId;
        historyStack.push({
          frameId: currentFrameId,
          scrollX: scrollOffsetX,
          scrollY: scrollOffsetY,
          transition: interaction.transition || null,
        });
        cancelPendingWheel();
        activeOverlay = null;
        currentFrameId = dest.id;
        scrollOffsetX = 0;
        scrollOffsetY = 0;
        renderCurrent({ transition: interaction.transition, previousFrameId: prev });
        break;
      }
      case PROTOTYPE_ACTIONS.OPEN_OVERLAY: {
        const dest = interaction.destinationId ? resolveNodeRO(engine, interaction.destinationId) : null;
        if (!dest) {
          showToast('Overlay frame is unavailable.');
          return;
        }
        activeOverlay = {
          frameId: dest.id,
          position: interaction.overlayPosition || 'center',
          closeOnOutsideClick: interaction.closeOnOutsideClick !== false,
        };
        renderOverlay();
        if (backBtn) backBtn.disabled = false;
        break;
      }
      case PROTOTYPE_ACTIONS.CLOSE_OVERLAY: {
        activeOverlay = null;
        renderOverlay();
        if (backBtn) backBtn.disabled = historyStack.length === 0;
        break;
      }
      case PROTOTYPE_ACTIONS.BACK: {
        if (activeOverlay) {
          activeOverlay = null;
          renderOverlay();
          if (backBtn) backBtn.disabled = historyStack.length === 0;
          return;
        }
        if (historyStack.length > 0) {
          cancelPendingWheel();
          const prev = currentFrameId;
          const entry = historyStack.pop();
          currentFrameId = entry.frameId;
          scrollOffsetX = entry.scrollX || 0;
          scrollOffsetY = entry.scrollY || 0;
          renderCurrent({
            transition: reverseTransition(entry.transition),
            previousFrameId: prev,
          });
        }
        break;
      }
      case PROTOTYPE_ACTIONS.SCROLL_TO: {
        const target = interaction.destinationId ? resolveNodeRO(engine, interaction.destinationId) : null;
        const frame = currentFrameId ? resolveNodeRO(engine, currentFrameId) : null;
        if (!target || !frame) {
          showToast('Scroll target is unavailable.');
          return;
        }
        const fy = Number(frame.position?.y ?? 0);
        const ty = Number(target.position?.y ?? 0);
        cancelPendingWheel();
        scrollOffsetY = Math.max(0, ty - fy - 24);
        renderCurrent();
        break;
      }
      case PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK: {
        const safeUrl = sanitizeExternalUrl(interaction.externalUrl);
        if (!safeUrl) {
          showToast('External link URL is invalid or blocked.');
          return;
        }
        const link = document.createElement('a');
        link.href = safeUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.click();
        break;
      }
      default:
        break;
    }
  }

  function populateFlowSelector() {
    if (!flowSelectEl) return;
    const engine = resolveEngine();
    const docId = resolveDocId();
    const flows = resolvePreviewFlows(engine, docId).filter((f) => f.valid);
    const frames = listDocumentFrames(engine, docId);

    const frag = document.createDocumentFragment();
    if (flows.length > 0) {
      for (const f of flows) {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = f.name;
        if (f.id === activeFlowId) opt.selected = true;
        frag.appendChild(opt);
      }
    } else if (frames.length > 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = `Start: ${frames[0].name}`;
      frag.appendChild(opt);
    } else {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No flows';
      frag.appendChild(opt);
    }
    flowSelectEl.replaceChildren(frag);
    syncCustomSelect(flowSelectEl);
  }

  function startFlow(flowId = null) {
    const engine = resolveEngine();
    const docId = resolveDocId();
    const flows = resolvePreviewFlows(engine, docId).filter((f) => f.valid);
    const frames = listDocumentFrames(engine, docId);

    const chosen = (flowId && flows.find((f) => f.id === flowId)) || flows[0] || null;
    cancelPendingWheel();
    activeFlowId = chosen ? chosen.id : null;
    historyStack = [];
    activeOverlay = null;
    scrollOffsetX = 0;
    scrollOffsetY = 0;

    if (chosen?.startFrameId) {
      currentFrameId = chosen.startFrameId;
    } else if (frames.length > 0) {
      currentFrameId = frames[0].id;
    } else {
      currentFrameId = null;
    }

    populateFlowSelector();
    renderCurrent();
  }

  function open({ flowId = null } = {}) {
    if (isOpen) {
      if (flowId) startFlow(flowId);
      return;
    }
    isOpen = true;
    if (state) state.prototypePreviewOpen = true;
    overlayEl.hidden = false;
    overlayEl.setAttribute('aria-hidden', 'false');
    initCustomSelects({ root: overlayEl, bus });
    syncCustomSelect(viewportSelectEl);
    startFlow(flowId);
    void awaitPendingCustomFonts().then(() => {
      if (isOpen) renderCurrent();
    });
    bus?.emit?.('prototype:preview-state', { open: true });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    cancelPendingMove();
    cancelPendingWheel();
    cancelAnimations();
    branchCache = null;
    scrollBoundsCache = null;
    activeOverlay = null;
    hoverNodeId = null;
    pressNodeId = null;
    dragState = null;
    suppressNextClick = false;
    scrollOffsetX = 0;
    scrollOffsetY = 0;
    if (state) state.prototypePreviewOpen = false;
    overlayEl.hidden = true;
    overlayEl.setAttribute('aria-hidden', 'true');
    bus?.emit?.('prototype:preview-state', { open: false });
  }

  function onCanvasClick(event) {
    if (!isOpen || !currentFrameId) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, currentFrameId);
    if (!frame) return;
    const docPt = pointerToDocPoint(currentCanvas, frame, currentScale, event.clientX, event.clientY, scrollOffsetX, scrollOffsetY);
    const match = findInteractiveNodeForTrigger(currentFrameId, docPt, PROTOTYPE_TRIGGERS.ON_CLICK);
    if (match) executeInteraction(match.interaction);
  }

  function processPendingMove() {
    const pt = pendingMoveEvent;
    pendingMoveEvent = null;
    if (!pt || !isOpen || !currentFrameId) return;
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, currentFrameId);
    if (!frame) return;
    const docPt = pointerToDocPoint(currentCanvas, frame, currentScale, pt.clientX, pt.clientY, scrollOffsetX, scrollOffsetY);
    const inspection = inspectPointInteractions(currentFrameId, docPt);
    currentCanvas.classList.toggle('is-clickable', Boolean(inspection?.hasInteractive));

    const hoverMatch = inspection?.whileHoveringMatch || null;
    if (hoverMatch && hoverMatch.node.id !== hoverNodeId) {
      hoverNodeId = hoverMatch.node.id;
      executeInteraction(hoverMatch.interaction);
    } else if (!hoverMatch) {
      hoverNodeId = null;
    }

    if (dragState && !dragState.triggered) {
      const dist = Math.hypot(pt.clientX - dragState.startX, pt.clientY - dragState.startY);
      if (dist >= 18) {
        dragState.triggered = true;
        suppressNextClick = true;
        executeInteraction(dragState.interaction);
      }
    }
  }

  function onCanvasMove(event) {
    if (!isOpen || !currentFrameId) return;
    if (!Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return;
    pendingMoveEvent = { clientX: event.clientX, clientY: event.clientY };
    if (typeof window?.requestAnimationFrame === 'function') {
      if (moveRafId === null) {
        moveRafId = window.requestAnimationFrame(() => {
          moveRafId = null;
          processPendingMove();
        });
      }
      return;
    }
    processPendingMove();
  }

  function onCanvasPointerDown(event) {
    if (!isOpen || !currentFrameId) return;
    suppressNextClick = false;
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, currentFrameId);
    if (!frame) return;
    const docPt = pointerToDocPoint(currentCanvas, frame, currentScale, event.clientX, event.clientY, scrollOffsetX, scrollOffsetY);
    const inspection = inspectPointInteractions(currentFrameId, docPt);
    const pressMatch = inspection?.whilePressingMatch || null;
    if (pressMatch && pressMatch.node.id !== pressNodeId) {
      pressNodeId = pressMatch.node.id;
      executeInteraction(pressMatch.interaction);
      return;
    }
    const dragMatch = inspection?.onDragMatch || null;
    if (dragMatch) {
      dragState = { startX: event.clientX, startY: event.clientY, interaction: dragMatch.interaction, triggered: false };
    }
  }

  function onCanvasPointerUp(event) {
    const hadPendingRaf = moveRafId !== null;
    if (moveRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(moveRafId);
    }
    moveRafId = null;
    if (isOpen && currentFrameId) {
      if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
        pendingMoveEvent = { clientX: event.clientX, clientY: event.clientY };
        if (dragState && !dragState.triggered) {
          processPendingMove();
        } else if (hadPendingRaf) {
          processPendingMove();
        } else {
          pendingMoveEvent = null;
        }
      } else if (pendingMoveEvent) {
        processPendingMove();
      }
    } else {
      pendingMoveEvent = null;
    }
    pressNodeId = null;
    dragState = null;
  }

  function onCanvasPointerCancel() {
    cancelPendingMove();
    pressNodeId = null;
    dragState = null;
  }

  function onCanvasPointerLeave() {
    cancelPendingMove();
    hoverNodeId = null;
    currentCanvas.classList.remove('is-clickable');
  }

  function onOverlayScrimClick(event) {
    if (!activeOverlay) return;
    if (event.target === overlayScrim && activeOverlay.closeOnOutsideClick) {
      activeOverlay = null;
      renderOverlay();
      if (backBtn) backBtn.disabled = historyStack.length === 0;
      return;
    }
    if (event.target === overlayCanvas) {
      const engine = resolveEngine();
      const ovFrame = resolveNodeRO(engine, activeOverlay.frameId);
      if (!ovFrame) return;
      const rect = overlayCanvas.getBoundingClientRect();
      const fw = Math.max(1, Number(ovFrame.size?.width ?? 1));
      const scale = rect.width / fw;
      const docPt = {
        x: Number(ovFrame.position?.x ?? 0) + (event.clientX - rect.left) / scale,
        y: Number(ovFrame.position?.y ?? 0) + (event.clientY - rect.top) / scale,
      };
      const match = findInteractiveNodeForTrigger(activeOverlay.frameId, docPt, PROTOTYPE_TRIGGERS.ON_CLICK);
      if (match) executeInteraction(match.interaction);
    }
  }

  function onWindowResize() {
    if (isOpen) renderCurrent();
  }

  function onKeyDown(event) {
    if (isOpen && event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  function onCanvasWheel(event) {
    if (!isOpen || !currentFrameId || activeOverlay) return;
    const engine = resolveEngine();
    const frame = resolveNodeRO(engine, currentFrameId);
    if (!frame) return;
    const mode = getFramePrototypeScroll(frame);
    if (mode === 'none') return;
    const allowX = mode === 'horizontal' || mode === 'both';
    const allowY = mode === 'vertical' || mode === 'both';
    const bounds = getCachedScrollBounds(engine, frame);
    let dx = allowX ? event.deltaX : 0;
    let dy = allowY ? event.deltaY : 0;
    // Allow vertical mouse wheel to scroll horizontal-only frames smoothly
    if (mode === 'horizontal' && dx === 0 && event.deltaY !== 0) {
      dx = event.deltaY;
    }
    const nextX = allowX ? Math.max(0, Math.min(bounds.maxX, scrollOffsetX + dx)) : scrollOffsetX;
    const nextY = allowY ? Math.max(0, Math.min(bounds.maxY, scrollOffsetY + dy)) : scrollOffsetY;
    if (nextX !== scrollOffsetX || nextY !== scrollOffsetY) {
      event.preventDefault();
      scrollOffsetX = nextX;
      scrollOffsetY = nextY;
      if (typeof window?.requestAnimationFrame === 'function') {
        if (wheelRafId === null) {
          wheelRafId = window.requestAnimationFrame(() => {
            wheelRafId = null;
            if (isOpen && currentFrameId) renderCurrent();
          });
        }
        return;
      }
      renderCurrent();
    }
  }

  currentCanvas.addEventListener('click', onCanvasClick);
  currentCanvas.addEventListener('pointermove', onCanvasMove);
  currentCanvas.addEventListener('pointerdown', onCanvasPointerDown);
  currentCanvas.addEventListener('pointerleave', onCanvasPointerLeave);
  currentCanvas.addEventListener('wheel', onCanvasWheel, { passive: false });
  window.addEventListener('pointerup', onCanvasPointerUp);
  window.addEventListener('pointercancel', onCanvasPointerCancel);
  window.addEventListener('resize', onWindowResize);
  window.addEventListener('keydown', onKeyDown);

  overlayScrim?.addEventListener('click', onOverlayScrimClick);
  closeBtn?.addEventListener('click', close);
  restartBtn?.addEventListener('click', () => startFlow(activeFlowId));
  backBtn?.addEventListener('click', () => executeInteraction({ action: PROTOTYPE_ACTIONS.BACK }));
  flowSelectEl?.addEventListener('change', () => startFlow(flowSelectEl.value || null));
  viewportSelectEl?.addEventListener('change', () => {
    viewportPreset = viewportSelectEl.value || 'fit';
    renderCurrent();
  });

  if (bus) {
    bus.on('prototype:preview', (payload) => open(payload || {}));
    bus.on('prototype:preview-close', close);
    bus.on('fonts:loaded', () => {
      if (isOpen) renderCurrent();
    });
  }

  initCustomSelects({ root: overlayEl, bus });

  return { open, close, isOpen: () => isOpen };
}
