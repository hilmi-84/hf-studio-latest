import { createDocumentEngine } from '/packages/document-engine/src/index.js';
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
import { createImageCache } from '../editor/imageCache.js';
import { formatNodeIdParam, openUrlInNewTab } from '../core/shareUrls.js';
import { initCustomSelects, syncCustomSelect } from '../components/dropdown.js';
import { awaitPendingCustomFonts, loadCustomFonts } from '../core/fontLoader.js';

const VIEWPORT_PRESETS = Object.freeze({
  'min-zoom': null,
  fit: null,
  actual: 'actual',
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
});

function readJsonEl(id) {
  const el = document.getElementById(id);
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.className = 'sr-only';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  return ok;
}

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
    return { type: 'dissolve', direction: 'right', durationMs: 200 };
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
    durationMs: transition.durationMs ?? 200,
  };
}

function resolveNodeByParam(engine, rawParam) {
  if (!rawParam || !engine) return null;
  const direct = engine.getNode(rawParam);
  if (direct) return direct;
  const colonVariant = rawParam.replace(/-/g, ':');
  if (colonVariant !== rawParam) {
    const match = engine.getNode(colonVariant);
    if (match) return match;
  }
  return null;
}

function resolveTopLevelFrame(engine, node) {
  if (!engine || !node) return null;
  let cursor = node;
  while (cursor?.parentId) {
    const parent = engine.getNode(cursor.parentId);
    if (!parent || parent.type === 'page') break;
    cursor = parent;
  }
  return cursor;
}

function bootstrapPrototypePlayer() {
  const initialDoc = readJsonEl('hf-proto-initial-document');
  const meta = readJsonEl('hf-proto-meta');
  const stageEl = document.querySelector('[data-proto-stage]');
  const deviceEl = document.querySelector('[data-proto-device]');
  const hostEl = document.querySelector('[data-proto-canvas-host]');
  const currentCanvas = document.querySelector('[data-proto-canvas-current]');
  const outgoingCanvas = document.querySelector('[data-proto-canvas-outgoing]');
  const overlayScrim = document.querySelector('[data-proto-overlay-scrim]');
  const overlayCanvas = document.querySelector('[data-proto-overlay-canvas]');
  const emptyEl = document.querySelector('[data-proto-empty]');
  const toastEl = document.querySelector('[data-proto-toast]');
  const frameNameEl = document.querySelector('[data-proto-frame-name]');
  const backBtn = document.querySelector('[data-action="proto-back"]');
  const restartBtn = document.querySelector('[data-action="proto-restart"]');
  const copyBtn = document.querySelector('[data-action="proto-copy-link"]');
  const copyLabelEl = document.querySelector('[data-proto-copy-label]');
  const scalingSelectEl = document.querySelector('[data-proto-scaling-select]');
  const toggleSidebarBtn = document.querySelector('[data-action="proto-toggle-sidebar"]');
  const sidebarEl = document.querySelector('[data-proto-sidebar]');
  const flowListEl = document.querySelector('[data-proto-flow-list]');
  const flowCountEl = document.querySelector('[data-proto-flow-count]');

  if (!initialDoc || !stageEl || !currentCanvas) return;

  const engine = createDocumentEngine();
  const deserialized = engine.deserializeDocument(initialDoc);
  const documentId = deserialized.document.id;

  const query = new URLSearchParams(window.location.search);
  const rawScaling = query.get('scaling') || 'min-zoom';
  let scaling = Object.prototype.hasOwnProperty.call(VIEWPORT_PRESETS, rawScaling) ? rawScaling : 'min-zoom';
  let showSidebar = query.get('show-proto-sidebar') !== '0';

  const requestedPageId = query.get('page-id') || '';
  if (requestedPageId && engine.getPage(requestedPageId)) {
    engine.setActivePage(documentId, requestedPageId);
  }

  let currentFrameId = null;
  let startingFrameId = null;
  let activeFlowId = null;
  let historyStack = [];
  let activeOverlay = null;
  let scrollOffsetX = 0;
  let scrollOffsetY = 0;
  let currentScale = 1;
  let activeAnimations = [];
  let hoverNodeId = null;
  let pressNodeId = null;
  let dragState = null;
  let toastTimer = null;
  let branchCache = null;
  let scrollBoundsCache = null;
  let pendingMoveEvent = null;
  let moveRafId = null;
  let wheelRafId = null;

  function resolveNodeRO(nodeId) {
    if (!nodeId) return null;
    return typeof engine.getReadonlyNode === 'function'
      ? engine.getReadonlyNode(nodeId)
      : engine.getNode(nodeId);
  }

  function resolvePageRO(pageId) {
    if (!pageId) return null;
    return typeof engine.getReadonlyPage === 'function'
      ? engine.getReadonlyPage(pageId)
      : engine.getPage(pageId);
  }

  function resolveTreeRO(pageId) {
    if (!pageId) return [];
    return typeof engine.getReadonlyNodeTree === 'function'
      ? engine.getReadonlyNodeTree(pageId)
      : engine.getNodeTree(pageId);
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

  const imageCache = createImageCache({
    baseUrl: meta?.assetBaseUrl || '/api/assets',
    onLoad: () => renderCurrent(),
  });

  const protoDocMeta = engine.getDocument(documentId)?.metadata;
  if (Array.isArray(protoDocMeta?.customFonts) && protoDocMeta.customFonts.length > 0) {
    void loadCustomFonts(protoDocMeta.customFonts, {
      baseUrl: meta?.assetBaseUrl || '/api/assets',
      onLoad: () => renderCurrent(),
    }).then(() => awaitPendingCustomFonts()).then(() => renderCurrent());
  } else if (typeof document !== 'undefined' && document.fonts?.ready) {
    void Promise.resolve(document.fonts.ready).then(() => renderCurrent()).catch(() => {});
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2200);
  }

  function applySidebarState() {
    if (sidebarEl) sidebarEl.hidden = !showSidebar;
    if (toggleSidebarBtn) {
      toggleSidebarBtn.setAttribute('aria-expanded', String(showSidebar));
      toggleSidebarBtn.classList.toggle('is-active', showSidebar);
    }
  }

  function syncUrlState() {
    const base = meta?.protoBasePath || window.location.pathname;
    const params = new URLSearchParams();
    const frame = currentFrameId ? engine.getNode(currentFrameId) : null;
    const pageId = frame?.pageId || engine.getDocument(documentId)?.activePageId || meta?.activePageId || '';
    const nodeParam = formatNodeIdParam(currentFrameId || pageId || '0-1');
    const startParam = formatNodeIdParam(startingFrameId || currentFrameId || pageId || '0-1');
    params.set('node-id', nodeParam);
    params.set('p', 'f');
    if (meta?.shareToken) params.set('t', String(meta.shareToken));
    params.set('scaling', scaling === 'fit' ? 'min-zoom' : scaling);
    params.set('content-scaling', 'fixed');
    if (pageId) params.set('page-id', pageId);
    params.set('starting-point-node-id', startParam);
    params.set('show-proto-sidebar', showSidebar ? '1' : '0');
    const nextUrl = `${base}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  }

  function cancelAnimations() {
    for (const anim of activeAnimations) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    activeAnimations = [];
    if (outgoingCanvas) outgoingCanvas.hidden = true;
  }

  function findBranch(frameId) {
    const node = resolveNodeRO(frameId);
    if (!node || !node.pageId) return null;
    const pageRev = typeof engine.getPageRevision === 'function'
      ? engine.getPageRevision(node.pageId)
      : null;
    if (
      branchCache
      && branchCache.frameId === frameId
      && branchCache.pageId === node.pageId
      && pageRev !== null
      && branchCache.pageRev === pageRev
    ) {
      return branchCache.branch;
    }
    const tree = resolveTreeRO(node.pageId);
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
      branchCache = { frameId, pageId: node.pageId, pageRev, branch: found };
    }
    return found;
  }

  function getCachedScrollBounds(frame) {
    const pageRev = typeof engine.getPageRevision === 'function' && frame?.pageId
      ? engine.getPageRevision(frame.pageId)
      : null;
    if (
      scrollBoundsCache
      && scrollBoundsCache.frameId === frame.id
      && pageRev !== null
      && scrollBoundsCache.pageRev === pageRev
    ) {
      return scrollBoundsCache.bounds;
    }
    const bounds = computeFrameScrollBounds(engine, frame);
    if (pageRev !== null) {
      scrollBoundsCache = { frameId: frame.id, pageRev, bounds };
    }
    return bounds;
  }

  function computeDisplayDimensions(frame) {
    const fw = Math.max(1, Number(frame?.size?.width ?? 1280));
    const fh = Math.max(1, Number(frame?.size?.height ?? 800));
    const stageRect = stageEl.getBoundingClientRect();
    const maxW = Math.max(240, stageRect.width - 56);
    const maxH = Math.max(200, stageRect.height - 56);

    const preset = VIEWPORT_PRESETS[scaling];
    if (preset === 'actual') {
      return {
        canvasW: Math.round(fw),
        canvasH: Math.round(fh),
        scale: 1,
      };
    }
    if (preset && typeof preset === 'object') {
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
    if (!canvasEl || !frame) return;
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
    ctx.fillStyle = '#181818';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const branch = findBranch(frame.id);
    if (!branch) return;

    const fw = Math.max(1, Number(frame.size?.width ?? 1));
    const fh = Math.max(1, Number(frame.size?.height ?? 1));
    const ox = (canvasW - fw * scale) / 2;
    const oy = (canvasH - fh * scale) / 2;

    const page = resolvePageRO(frame.pageId);
    const fx = Number(frame.position?.x ?? 0) + scrollX;
    const fy = Number(frame.position?.y ?? 0) + scrollY;

    renderPageTree(ctx, {
      page,
      tree: [branch],
      documentEngine: engine,
      camera: { x: fx - ox / scale, y: fy - oy / scale, zoom: scale },
      viewport: { width: canvasW, height: canvasH, dpr },
      showFrameLabels: false,
      imageProvider: (assetId) => imageCache.getImageEntry(assetId),
    });
  }

  function renderOverlay() {
    if (!overlayScrim || !overlayCanvas) return;
    if (!activeOverlay) {
      overlayScrim.hidden = true;
      return;
    }
    const ovFrame = engine.getNode(activeOverlay.frameId);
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
      const branch = findBranch(ovFrame.id);
      if (branch) {
        ctx.save();
        ctx.scale(scale, scale);
        ctx.translate(-Number(ovFrame.position?.x ?? 0), -Number(ovFrame.position?.y ?? 0));
        renderNodeBranch(ctx, branch, {
          documentEngine: engine,
          showFrameLabels: false,
          imageProvider: (assetId) => imageCache.getImageEntry(assetId),
        });
        ctx.restore();
      }
    }
  }

  function renderFlowsSidebar() {
    if (!flowListEl) return;
    const flows = resolvePreviewFlows(engine, documentId);
    const allFrames = listDocumentFrames(engine, documentId);
    const items = flows.length > 0
      ? flows
      : allFrames.map((f) => ({ id: `frame_${f.id}`, name: f.name, startFrameId: f.id, pageId: f.pageId, isImplicit: true }));

    if (flowCountEl) flowCountEl.textContent = String(items.length);

    const frag = document.createDocumentFragment();
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'proto-player-empty-flows';
      empty.textContent = 'No frames in this project yet.';
      frag.appendChild(empty);
    } else {
      for (const flow of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'proto-player-flow-item';
        const isActive = flow.id === activeFlowId || (!activeFlowId && flow.startFrameId === startingFrameId);
        if (isActive) btn.classList.add('is-active');
        btn.setAttribute('role', 'listitem');

        const dot = document.createElement('span');
        dot.className = 'proto-player-flow-dot';
        dot.setAttribute('aria-hidden', 'true');

        const labelWrap = document.createElement('span');
        labelWrap.className = 'proto-player-flow-meta';

        const nameEl = document.createElement('span');
        nameEl.className = 'proto-player-flow-name';
        nameEl.textContent = flow.name || 'Flow';

        const targetNode = engine.getNode(flow.startFrameId);
        const subEl = document.createElement('span');
        subEl.className = 'proto-player-flow-sub';
        subEl.textContent = targetNode ? targetNode.name : 'Frame';

        labelWrap.append(nameEl, subEl);
        btn.append(dot, labelWrap);

        btn.addEventListener('click', () => {
          activeFlowId = flow.id;
          startingFrameId = flow.startFrameId;
          historyStack = [];
          activeOverlay = null;
          scrollOffsetX = 0;
          scrollOffsetY = 0;
          currentFrameId = flow.startFrameId;
          if (targetNode?.pageId) engine.setActivePage(documentId, targetNode.pageId);
          renderFlowsSidebar();
          renderCurrent();
          syncUrlState();
        });

        frag.appendChild(btn);
      }
    }
    flowListEl.replaceChildren(frag);
  }

  function renderCurrent({ transition = null, previousFrameId = null } = {}) {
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
      deviceEl.dataset.viewportPreset = scaling === 'fit' ? 'min-zoom' : scaling;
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

  function goBack() {
    if (activeOverlay) {
      activeOverlay = null;
      renderOverlay();
      if (backBtn) backBtn.disabled = historyStack.length === 0;
      return;
    }
    if (historyStack.length === 0) return;
    const prev = historyStack.pop();
    const leavingFrame = currentFrameId;
    currentFrameId = prev.frameId;
    scrollOffsetX = prev.scrollX || 0;
    scrollOffsetY = prev.scrollY || 0;
    const node = currentFrameId ? engine.getNode(currentFrameId) : null;
    if (node?.pageId) engine.setActivePage(documentId, node.pageId);
    renderCurrent({
      transition: reverseTransition(prev.transition),
      previousFrameId: leavingFrame,
    });
    syncUrlState();
  }

  function executeInteraction(interaction) {
    if (!interaction) return;
    switch (interaction.action) {
      case PROTOTYPE_ACTIONS.NAVIGATE_TO: {
        const dest = interaction.destinationId ? engine.getNode(interaction.destinationId) : null;
        if (!dest) {
          showToast('Destination frame was deleted.');
          return;
        }
        historyStack.push({ frameId: currentFrameId, scrollX: scrollOffsetX, scrollY: scrollOffsetY, transition: interaction.transition || null });
        const prev = currentFrameId;
        activeOverlay = null;
        scrollOffsetX = 0;
        scrollOffsetY = 0;
        currentFrameId = dest.id;
        if (dest.pageId) engine.setActivePage(documentId, dest.pageId);
        renderCurrent({ transition: interaction.transition, previousFrameId: prev });
        syncUrlState();
        break;
      }
      case PROTOTYPE_ACTIONS.OPEN_OVERLAY: {
        const ov = interaction.destinationId ? engine.getNode(interaction.destinationId) : null;
        if (!ov) {
          showToast('Overlay frame not found.');
          return;
        }
        activeOverlay = {
          frameId: ov.id,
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
        goBack();
        break;
      }
      case PROTOTYPE_ACTIONS.SCROLL_TO: {
        const target = interaction.destinationId ? engine.getNode(interaction.destinationId) : null;
        const frame = currentFrameId ? engine.getNode(currentFrameId) : null;
        if (!target || !frame) {
          showToast('Scroll target not found.');
          return;
        }
        scrollOffsetY = Math.max(0, Number(target.position?.y ?? 0) - Number(frame.position?.y ?? 0) - 24);
        renderCurrent();
        break;
      }
      case PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK: {
        const safe = sanitizeExternalUrl(interaction.externalUrl);
        if (!safe) {
          showToast('Blocked unsafe link URL.');
          return;
        }
        openUrlInNewTab(safe);
        showToast(`Opened ${safe}`);
        break;
      }
      default:
        break;
    }
  }

  function hitNodeAtCanvasEvent(canvasEl, frame, event, scrollX = 0, scrollY = 0) {
    if (!canvasEl || !frame) return null;
    const rect = canvasEl.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const fw = Math.max(1, Number(frame.size?.width ?? 1));
    const fh = Math.max(1, Number(frame.size?.height ?? 1));
    const scale = Math.min(rect.width / fw, rect.height / fh) || 1;
    const ox = (rect.width - fw * scale) / 2;
    const oy = (rect.height - fh * scale) / 2;
    const worldX = Number(frame.position?.x ?? 0) + scrollX + (x - ox) / scale;
    const worldY = Number(frame.position?.y ?? 0) + scrollY + (y - oy) / scale;
    const branch = findBranch(frame.id);
    if (!branch) return null;
    return hitTestPage(engine, frame.pageId, { x: worldX, y: worldY }, { branches: [branch] });
  }

  function findMatchingInteraction(nodeId, trigger) {
    let cursorId = nodeId;
    while (cursorId) {
      const node = resolveNodeRO(cursorId);
      if (!node || node.type === 'page') break;
      const list = getNodeInteractions(node);
      const match = list.find((item) => item.trigger === trigger);
      if (match) return match;
      cursorId = node.parentId;
    }
    return null;
  }

  function inspectPointInteractions(hit, frameId) {
    if (!hit) {
      return {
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
    while (cursor && cursor.type !== 'page') {
      const list = getNodeInteractions(cursor);
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!onClickMatch && item.trigger === PROTOTYPE_TRIGGERS.ON_CLICK) onClickMatch = item;
        else if (!onDragMatch && item.trigger === PROTOTYPE_TRIGGERS.ON_DRAG) onDragMatch = item;
        else if (!whileHoveringMatch && item.trigger === PROTOTYPE_TRIGGERS.WHILE_HOVERING) whileHoveringMatch = item;
        else if (!whilePressingMatch && item.trigger === PROTOTYPE_TRIGGERS.WHILE_PRESSING) whilePressingMatch = item;
      }
      if ((onClickMatch && onDragMatch && whileHoveringMatch && whilePressingMatch) || cursor.id === frameId) {
        break;
      }
      cursor = cursor.parentId ? resolveNodeRO(cursor.parentId) : null;
    }
    return {
      hasInteractive: Boolean(onClickMatch || onDragMatch || whileHoveringMatch),
      onClickMatch,
      onDragMatch,
      whileHoveringMatch,
      whilePressingMatch,
    };
  }

  function processPendingMove() {
    const pt = pendingMoveEvent;
    pendingMoveEvent = null;
    if (!pt) return;
    const frame = currentFrameId ? resolveNodeRO(currentFrameId) : null;
    const hit = hitNodeAtCanvasEvent(currentCanvas, frame, pt, scrollOffsetX, scrollOffsetY);
    const inspection = inspectPointInteractions(hit, currentFrameId);
    currentCanvas.classList.toggle('is-interactive', inspection.hasInteractive);

    if (dragState && !dragState.triggered) {
      const dist = Math.hypot(pt.clientX - dragState.x, pt.clientY - dragState.y);
      if (dist >= 16) {
        dragState.triggered = true;
        const dragIx = dragState.dragIx || findMatchingInteraction(dragState.nodeId, PROTOTYPE_TRIGGERS.ON_DRAG);
        if (dragIx) executeInteraction(dragIx);
      }
    }

    const nextHover = hit?.id || null;
    if (nextHover !== hoverNodeId) {
      hoverNodeId = nextHover;
      if (hoverNodeId && inspection.whileHoveringMatch) {
        executeInteraction(inspection.whileHoveringMatch);
      }
    }
  }

  currentCanvas.addEventListener('pointerdown', (event) => {
    const frame = currentFrameId ? resolveNodeRO(currentFrameId) : null;
    const hit = hitNodeAtCanvasEvent(currentCanvas, frame, event, scrollOffsetX, scrollOffsetY);
    if (!hit) return;
    const inspection = inspectPointInteractions(hit, currentFrameId);
    pressNodeId = hit.id;
    dragState = {
      nodeId: hit.id,
      x: event.clientX,
      y: event.clientY,
      triggered: false,
      dragIx: inspection.onDragMatch,
    };
    if (inspection.whilePressingMatch) executeInteraction(inspection.whilePressingMatch);
  });

  currentCanvas.addEventListener('pointermove', (event) => {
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
  });

  currentCanvas.addEventListener('pointerup', (event) => {
    const hadPendingRaf = moveRafId !== null;
    if (moveRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(moveRafId);
    }
    moveRafId = null;
    if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY) && (hadPendingRaf || (dragState && !dragState.triggered))) {
      pendingMoveEvent = { clientX: event.clientX, clientY: event.clientY };
      processPendingMove();
    } else if (pendingMoveEvent) {
      processPendingMove();
    }
    const wasDrag = Boolean(dragState?.triggered);
    dragState = null;
    pressNodeId = null;
    if (wasDrag) return;
    const frame = currentFrameId ? resolveNodeRO(currentFrameId) : null;
    const hit = hitNodeAtCanvasEvent(currentCanvas, frame, event, scrollOffsetX, scrollOffsetY);
    if (!hit) return;
    const clickIx = findMatchingInteraction(hit.id, PROTOTYPE_TRIGGERS.ON_CLICK);
    if (clickIx) executeInteraction(clickIx);
  });

  currentCanvas.addEventListener('wheel', (event) => {
    if (activeOverlay) return;
    const frame = currentFrameId ? resolveNodeRO(currentFrameId) : null;
    if (!frame) return;
    const mode = getFramePrototypeScroll(frame);
    if (mode === 'none') return;
    const allowX = mode === 'horizontal' || mode === 'both';
    const allowY = mode === 'vertical' || mode === 'both';
    const bounds = getCachedScrollBounds(frame);
    let dx = allowX ? event.deltaX : 0;
    let dy = allowY ? event.deltaY : 0;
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
            renderCurrent();
          });
        }
        return;
      }
      renderCurrent();
    }
  }, { passive: false });

  currentCanvas.addEventListener('pointerleave', () => {
    cancelPendingMove();
    cancelPendingWheel();
    hoverNodeId = null;
    pressNodeId = null;
    dragState = null;
  });

  overlayScrim?.addEventListener('click', (event) => {
    if (event.target === overlayScrim && activeOverlay?.closeOnOutsideClick !== false) {
      activeOverlay = null;
      renderOverlay();
      if (backBtn) backBtn.disabled = historyStack.length === 0;
    }
  });

  overlayCanvas?.addEventListener('pointerup', (event) => {
    if (!activeOverlay) return;
    const ovFrame = engine.getNode(activeOverlay.frameId);
    const hit = hitNodeAtCanvasEvent(overlayCanvas, ovFrame, event, 0);
    if (!hit) return;
    const clickIx = findMatchingInteraction(hit.id, PROTOTYPE_TRIGGERS.ON_CLICK);
    if (clickIx) executeInteraction(clickIx);
  });

  backBtn?.addEventListener('click', goBack);

  restartBtn?.addEventListener('click', () => {
    if (!startingFrameId) return;
    historyStack = [];
    activeOverlay = null;
    scrollOffsetX = 0;
    scrollOffsetY = 0;
    currentFrameId = startingFrameId;
    const startNode = engine.getNode(startingFrameId);
    if (startNode?.pageId) engine.setActivePage(documentId, startNode.pageId);
    renderCurrent();
    syncUrlState();
    showToast('Restarted flow');
  });

  if (scalingSelectEl) {
    scalingSelectEl.value = scaling === 'fit' ? 'min-zoom' : scaling;
    initCustomSelects();
    syncCustomSelect(scalingSelectEl);
    scalingSelectEl.addEventListener('change', () => {
      scaling = scalingSelectEl.value || 'min-zoom';
      renderCurrent();
      syncUrlState();
    });
  } else {
    initCustomSelects();
  }

  toggleSidebarBtn?.addEventListener('click', () => {
    showSidebar = !showSidebar;
    applySidebarState();
    syncUrlState();
    renderCurrent();
  });

  copyBtn?.addEventListener('click', async () => {
    syncUrlState();
    try {
      await copyText(window.location.href);
      showToast('Prototype link copied');
      if (copyLabelEl) {
        copyLabelEl.textContent = 'Copied';
        setTimeout(() => {
          copyLabelEl.textContent = 'Copy link';
        }, 1800);
      }
    } catch {
      showToast('Could not copy URL');
    }
  });

  window.addEventListener('resize', () => renderCurrent());

  window.addEventListener('keydown', (event) => {
    if (event.target?.closest?.('input, select, textarea')) return;
    if (event.key === 'Backspace' || event.key === 'ArrowLeft') {
      event.preventDefault();
      goBack();
    } else if (event.key === 'r' || event.key === 'R') {
      restartBtn?.click();
    }
  });

  // Resolve initial frame from URL params -> flows -> first frame
  const requestedStart = resolveNodeByParam(engine, query.get('starting-point-node-id'));
  const requestedNode = resolveNodeByParam(engine, query.get('node-id'));
  const flows = resolvePreviewFlows(engine, documentId);
  const allFrames = listDocumentFrames(engine, documentId);

  const resolvedStartNode = resolveTopLevelFrame(engine, requestedStart);
  const resolvedCurrentNode = resolveTopLevelFrame(engine, requestedNode);

  if (resolvedCurrentNode && resolvedCurrentNode.type !== 'page') {
    currentFrameId = resolvedCurrentNode.id;
    startingFrameId = (resolvedStartNode && resolvedStartNode.type !== 'page')
      ? resolvedStartNode.id
      : resolvedCurrentNode.id;
  } else if (resolvedStartNode && resolvedStartNode.type !== 'page') {
    startingFrameId = resolvedStartNode.id;
    currentFrameId = resolvedStartNode.id;
  } else if (flows.length > 0) {
    activeFlowId = flows[0].id;
    startingFrameId = flows[0].startFrameId;
    currentFrameId = flows[0].startFrameId;
  } else if (allFrames.length > 0) {
    startingFrameId = allFrames[0].id;
    currentFrameId = allFrames[0].id;
  }

  const matchedFlow = flows.find((f) => f.startFrameId === startingFrameId);
  if (matchedFlow) activeFlowId = matchedFlow.id;

  const initNode = currentFrameId ? engine.getNode(currentFrameId) : null;
  if (initNode?.pageId) engine.setActivePage(documentId, initNode.pageId);

  applySidebarState();
  renderFlowsSidebar();
  renderCurrent();
  syncUrlState();
}

document.addEventListener('DOMContentLoaded', bootstrapPrototypePlayer);
