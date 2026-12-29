import { createDocumentEngine } from '/packages/document-engine/src/index.js';
import { createCanvasEngine, hitTestPage } from '/packages/canvas-engine/src/index.js';
import {
  getNodeInteractions,
  resolvePreviewFlows,
  sanitizeExportFileName,
} from '/packages/editor-core/src/index.js';
import { createImageCache } from '../editor/imageCache.js';
import { formatNodeIdParam } from '../core/shareUrls.js';
import { initCustomSelects } from '../components/dropdown.js';
import { loadCustomFonts } from '../core/fontLoader.js';

const NODE_ICON_MAP = Object.freeze({
  frame: 'ico-frame',
  section: 'ico-section',
  group: 'ico-group',
  component: 'ico-component',
  instance: 'ico-instance',
  rectangle: 'ico-rect',
  ellipse: 'ico-ellipse',
  line: 'ico-line',
  text: 'ico-text',
  vector: 'ico-pen',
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

function readCsrfToken() {
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function makeSvgIcon(iconId, className = 'icon icon-sm') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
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

function formatNumber(n) {
  const val = Number(n);
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
}

function formatColorHex(color) {
  if (typeof color === 'string' && color.trim()) return color.trim().toUpperCase();
  return null;
}

function computeNodeWorldBounds(engine, node) {
  if (!node) return null;
  let x = Number(node.position?.x ?? 0);
  let y = Number(node.position?.y ?? 0);
  let parentId = node.parentId;
  while (parentId) {
    const parent = engine.getNode(parentId);
    if (!parent || parent.type === 'page') break;
    x += Number(parent.position?.x ?? 0);
    y += Number(parent.position?.y ?? 0);
    parentId = parent.parentId;
  }
  return {
    x,
    y,
    width: Math.max(0, Number(node.size?.width ?? 0)),
    height: Math.max(0, Number(node.size?.height ?? 0)),
  };
}

function buildProtoViewHref(meta, { nodeId = '', pageId = '', startingPointNodeId = '' } = {}) {
  const base = meta?.shareProtoUrl || meta?.protoViewUrl || `/share/proto/${encodeURIComponent(meta?.urlId || '')}`;
  if (!nodeId && !startingPointNodeId && !pageId) return base;
  const params = new URLSearchParams();
  if (nodeId || startingPointNodeId) {
    params.set('node-id', formatNodeIdParam(nodeId || startingPointNodeId));
  }
  if (pageId) params.set('page-id', String(pageId));
  if (startingPointNodeId || nodeId) {
    params.set('starting-point-node-id', formatNodeIdParam(startingPointNodeId || nodeId));
  }
  params.set('show-proto-sidebar', '1');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

function bootstrapShareView() {
  const initialDoc = readJsonEl('hf-share-initial-document');
  const meta = readJsonEl('hf-share-meta');
  const workspaceEl = document.querySelector('[data-share-workspace]');
  const toggleSidebarBtn = document.querySelector('[data-share-toggle-sidebar]');
  const leftSidebarEl = document.querySelector('[data-share-left-sidebar]');
  const pagesListEl = document.querySelector('[data-share-pages-list]');
  const activePageLabelEl = document.querySelector('[data-share-active-page-label]');
  const layersListEl = document.querySelector('[data-share-layers-list]');
  const layersCountEl = document.querySelector('[data-share-layers-count]');
  const viewportEl = document.querySelector('[data-share-viewport]');
  const canvasEl = document.querySelector('[data-share-canvas]');
  const overlayCanvasEl = document.querySelector('[data-share-overlay-canvas]');
  const zoomLabelEl = document.querySelector('[data-share-zoom-label]');
  const zoomBtns = document.querySelectorAll('[data-share-zoom]');
  const presentLinkEl = document.querySelector('[data-action="share-present"]');
  const exportTopBtn = document.querySelector('[data-action="share-export-page"]');
  const inspectContentEl = document.querySelector('[data-share-inspect-content]');
  const inspectorTabBtns = document.querySelectorAll('[data-share-inspector-tab]');
  const tabPanels = document.querySelectorAll('[data-share-tab-panel]');
  const flowsListEl = document.querySelector('[data-share-flows-list]');
  const flowsCountEl = document.querySelector('[data-share-flows-count]');
  const exportSectionEl = document.querySelector('[data-share-export-section]');
  const exportTargetEl = document.querySelector('[data-share-export-target]');
  const exportFormatEl = document.querySelector('[data-share-export-format]');
  const exportScaleEl = document.querySelector('[data-share-export-scale]');
  const exportInspectBtn = document.querySelector('[data-action="share-export-inspect"]');
  const exportBtnLabelEl = document.querySelector('[data-share-export-btn-label]');
  const toastEl = document.querySelector('[data-share-toast]');

  if (!initialDoc || !viewportEl || !canvasEl) return;

  const ctx = canvasEl.getContext('2d');
  if (!ctx) return;

  const engine = createDocumentEngine();
  const result = engine.deserializeDocument(initialDoc);
  const documentId = result.document.id;

  let selectedNodeId = null;
  let hoveredNodeId = null;
  let sidebarOpen = true;
  let toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2200);
  }

  const canvasEngine = createCanvasEngine({
    ctx,
    canvas: canvasEl,
    documentEngine: engine,
    documentId,
    grid: { visible: false },
    schedulerAdapter: {
      requestFrame: (cb) => window.requestAnimationFrame(cb),
      cancelFrame: (id) => window.cancelAnimationFrame(id),
    },
  });

  const imageCache = createImageCache({
    baseUrl: meta?.assetBaseUrl || '/api/assets',
    onLoad: () => {
      canvasEngine.requestRender();
      renderSelectionOverlay();
    },
  });
  canvasEngine.setImageProvider((assetId) => imageCache.getImageEntry(assetId));
  const sharedDocCustomFonts = engine.getDocument(documentId)?.metadata?.customFonts;
  if (Array.isArray(sharedDocCustomFonts) && sharedDocCustomFonts.length > 0) {
    void loadCustomFonts(sharedDocCustomFonts, {
      baseUrl: meta?.assetBaseUrl || '/api/assets',
      onLoad: () => canvasEngine.requestRender(),
    });
  }

  function getActivePage() {
    const doc = engine.getDocument(documentId);
    return doc?.activePageId ? engine.getPage(doc.activePageId) : null;
  }

  function updatePresentLink() {
    if (!presentLinkEl) return;
    const page = getActivePage();
    let startNodeId = '';
    if (selectedNodeId) {
      const sel = engine.getNode(selectedNodeId);
      if (sel) {
        let cursor = sel;
        while (cursor?.parentId) {
          const parent = engine.getNode(cursor.parentId);
          if (!parent || parent.type === 'page') break;
          cursor = parent;
        }
        startNodeId = cursor?.id || '';
      }
    }
    presentLinkEl.href = buildProtoViewHref(meta, {
      nodeId: startNodeId,
      pageId: page?.id || '',
      startingPointNodeId: startNodeId,
    });
  }

  function renderSelectionOverlay() {
    if (!overlayCanvasEl) return;
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    overlayCanvasEl.width = Math.round(rect.width * dpr);
    overlayCanvasEl.height = Math.round(rect.height * dpr);

    const octx = overlayCanvasEl.getContext('2d');
    if (!octx) return;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, rect.width, rect.height);

    const cam = canvasEngine.getCamera();
    const zoom = cam.zoom || 1;

    const drawOutline = (nodeId, color, width, labelText = '') => {
      const node = nodeId ? engine.getNode(nodeId) : null;
      if (!node || node.visible === false) return;
      const b = computeNodeWorldBounds(engine, node);
      if (!b) return;
      const sx = (b.x - cam.x) * zoom;
      const sy = (b.y - cam.y) * zoom;
      const sw = b.width * zoom;
      const sh = b.height * zoom;

      octx.save();
      octx.strokeStyle = color;
      octx.lineWidth = width;
      octx.strokeRect(sx, sy, sw, sh);

      if (labelText && sw > 24 && sh > 14) {
        octx.font = '500 10px "DM Sans", sans-serif';
        const metrics = octx.measureText(labelText);
        const lw = Math.min(180, metrics.width + 10);
        const lh = 16;
        const lx = sx;
        const ly = sy + sh + 4 + lh < rect.height ? sy + sh + 4 : Math.max(4, sy - lh - 4);
        octx.fillStyle = color;
        octx.fillRect(lx, ly, lw, lh);
        octx.fillStyle = '#ffffff';
        octx.textBaseline = 'middle';
        octx.fillText(labelText, lx + 5, ly + lh / 2, lw - 10);
      }
      octx.restore();
    };

    if (hoveredNodeId && hoveredNodeId !== selectedNodeId) {
      drawOutline(hoveredNodeId, 'rgba(13, 153, 255, 0.65)', 1);
    }
    if (selectedNodeId) {
      const node = engine.getNode(selectedNodeId);
      const dims = node ? `${formatNumber(node.size?.width)} × ${formatNumber(node.size?.height)}` : '';
      drawOutline(selectedNodeId, '#0d99ff', 1.5, dims);
    }
  }

  function renderLayersList() {
    if (!layersListEl) return;
    const page = getActivePage();
    if (!page) {
      layersListEl.replaceChildren();
      if (layersCountEl) layersCountEl.textContent = '0';
      return;
    }
    const flat = engine.flattenNodeTree(page.id);
    if (layersCountEl) layersCountEl.textContent = String(flat.length);

    const frag = document.createDocumentFragment();
    if (flat.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'share-ro-empty';
      empty.textContent = 'No layers on this page.';
      frag.appendChild(empty);
    } else {
      for (const entry of flat) {
        const node = entry.node;
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'share-ro-layer-item';
        if (node.id === selectedNodeId) row.classList.add('is-selected');
        if (node.visible === false) row.classList.add('is-hidden');
        row.setAttribute('role', 'treeitem');
        row.setAttribute('aria-selected', String(node.id === selectedNodeId));
        row.dataset.layerId = node.id;
        row.style.paddingLeft = `${10 + Math.min(8, entry.depth) * 14}px`;

        const iconId = NODE_ICON_MAP[node.type] || 'ico-rect';
        const icon = makeSvgIcon(iconId, 'icon icon-xs share-ro-item-icon');
        const label = document.createElement('span');
        label.className = 'share-ro-item-label';
        label.textContent = node.name || node.type;

        row.append(icon, label);
        row.addEventListener('click', () => {
          selectNode(node.id, { centerIfOffscreen: false });
        });
        row.addEventListener('dblclick', () => {
          focusNodeOnCanvas(node.id);
        });
        frag.appendChild(row);
      }
    }
    layersListEl.replaceChildren(frag);
  }

  function makePropRow(label, value, { copyValue = null } = {}) {
    const row = document.createElement('div');
    row.className = 'share-ro-prop-row';
    const lbl = document.createElement('span');
    lbl.className = 'share-ro-prop-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = 'share-ro-prop-value';
    val.textContent = value;
    row.append(lbl, val);

    if (copyValue) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'share-ro-mini-copy';
      btn.title = `Copy ${label}`;
      btn.setAttribute('aria-label', `Copy ${label}`);
      btn.appendChild(makeSvgIcon('ico-copy', 'icon icon-xs'));
      btn.addEventListener('click', async () => {
        try {
          await copyText(copyValue);
          showToast(`Copied ${label}`);
        } catch {
          showToast('Copy failed');
        }
      });
      row.appendChild(btn);
    }
    return row;
  }

  function makeColorSwatchRow(label, colorHex) {
    const row = document.createElement('div');
    row.className = 'share-ro-color-row';
    const swatch = document.createElement('span');
    swatch.className = 'share-ro-swatch';
    swatch.style.backgroundColor = colorHex;
    const code = document.createElement('span');
    code.className = 'share-ro-prop-value is-mono';
    code.textContent = colorHex;
    const lbl = document.createElement('span');
    lbl.className = 'share-ro-color-meta';
    lbl.textContent = label;
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'share-ro-mini-copy';
    copyBtn.title = `Copy ${colorHex}`;
    copyBtn.setAttribute('aria-label', `Copy ${colorHex}`);
    copyBtn.appendChild(makeSvgIcon('ico-copy', 'icon icon-xs'));
    copyBtn.addEventListener('click', async () => {
      try {
        await copyText(colorHex);
        showToast(`Copied ${colorHex}`);
      } catch {
        showToast('Copy failed');
      }
    });
    row.append(swatch, code, lbl, copyBtn);
    return row;
  }

  function renderInspector() {
    if (!inspectContentEl) return;
    const page = getActivePage();
    const node = selectedNodeId ? engine.getNode(selectedNodeId) : null;
    const frag = document.createDocumentFragment();

    const isFrameSelected = Boolean(node && String(node.type || '').toUpperCase() === 'FRAME');
    if (exportSectionEl) {
      exportSectionEl.hidden = !isFrameSelected;
    }
    if (isFrameSelected) {
      if (exportTargetEl) exportTargetEl.textContent = 'FRAME';
      if (exportBtnLabelEl) exportBtnLabelEl.textContent = `Export ${node.name || 'Frame'}`;
    }

    if (!node) {
      const sec = document.createElement('div');
      sec.className = 'share-ro-section';
      const head = document.createElement('div');
      head.className = 'share-ro-section-head';
      const title = document.createElement('span');
      title.className = 'share-ro-section-title';
      title.textContent = 'Page';
      head.appendChild(title);
      sec.appendChild(head);

      sec.appendChild(makePropRow('Name', page?.name || 'Page 1'));
      const flatCount = page ? engine.flattenNodeTree(page.id).length : 0;
      sec.appendChild(makePropRow('Layers', String(flatCount)));

      const bgHex = formatColorHex(page?.backgroundColor || '#242424');
      if (bgHex) sec.appendChild(makeColorSwatchRow('Canvas', bgHex));

      const note = document.createElement('div');
      note.className = 'share-ro-readonly-note';
      note.textContent = 'Select any frame or layer on the canvas or sidebar to inspect its read-only properties.';
      sec.appendChild(note);
      frag.appendChild(sec);
      inspectContentEl.replaceChildren(frag);
      return;
    }

    // Node header section
    const infoSec = document.createElement('div');
    infoSec.className = 'share-ro-section';
    const infoHead = document.createElement('div');
    infoHead.className = 'share-ro-section-head';
    const infoTitle = document.createElement('span');
    infoTitle.className = 'share-ro-section-title share-ro-truncate';
    infoTitle.textContent = node.name || node.type;
    const typeBadge = document.createElement('span');
    typeBadge.className = 'share-ro-type-badge';
    typeBadge.textContent = node.type;
    infoHead.append(infoTitle, typeBadge);
    infoSec.appendChild(infoHead);

    const grid = document.createElement('div');
    grid.className = 'share-ro-prop-grid';
    grid.append(
      makePropRow('X', formatNumber(node.position?.x)),
      makePropRow('Y', formatNumber(node.position?.y)),
      makePropRow('W', formatNumber(node.size?.width)),
      makePropRow('H', formatNumber(node.size?.height)),
    );
    infoSec.appendChild(grid);

    const opacityPct = `${Math.round((Number(node.opacity ?? 1)) * 100)}%`;
    infoSec.appendChild(makePropRow('Opacity', opacityPct));
    if (Number(node.rotation ?? 0) !== 0) {
      infoSec.appendChild(makePropRow('Rotation', `${formatNumber(node.rotation)}°`));
    }
    if (Number(node.cornerRadius ?? 0) > 0) {
      infoSec.appendChild(makePropRow('Radius', `${formatNumber(node.cornerRadius)}px`));
    }
    frag.appendChild(infoSec);

    // Fills
    const fills = Array.isArray(node.fills) ? node.fills.filter((f) => f && f.visible !== false) : [];
    if (fills.length > 0) {
      const fillSec = document.createElement('div');
      fillSec.className = 'share-ro-section';
      const fh = document.createElement('div');
      fh.className = 'share-ro-section-head';
      const ft = document.createElement('span');
      ft.className = 'share-ro-section-title';
      ft.textContent = 'Fill';
      fh.appendChild(ft);
      fillSec.appendChild(fh);

      for (const fill of fills) {
        if (fill.type === 'image') {
          fillSec.appendChild(makePropRow('Fill', 'Image'));
        } else {
          const hex = formatColorHex(fill.color);
          if (hex) fillSec.appendChild(makeColorSwatchRow(`${Math.round((fill.opacity ?? 1) * 100)}%`, hex));
        }
      }
      frag.appendChild(fillSec);
    }

    // Strokes
    const strokes = Array.isArray(node.strokes) ? node.strokes.filter((s) => s && s.visible !== false) : [];
    if (strokes.length > 0) {
      const strokeSec = document.createElement('div');
      strokeSec.className = 'share-ro-section';
      const sh = document.createElement('div');
      sh.className = 'share-ro-section-head';
      const st = document.createElement('span');
      st.className = 'share-ro-section-title';
      st.textContent = 'Stroke';
      sh.appendChild(st);
      strokeSec.appendChild(sh);
      for (const stroke of strokes) {
        const hex = formatColorHex(stroke.color);
        if (hex) strokeSec.appendChild(makeColorSwatchRow(`${formatNumber(stroke.width ?? 1)}px`, hex));
      }
      frag.appendChild(strokeSec);
    }

    // Typography (read-only copyable content)
    if (node.type === 'text') {
      const textSec = document.createElement('div');
      textSec.className = 'share-ro-section';
      const th = document.createElement('div');
      th.className = 'share-ro-section-head';
      const tt = document.createElement('span');
      tt.className = 'share-ro-section-title';
      tt.textContent = 'Text';
      th.appendChild(tt);
      textSec.appendChild(th);

      const style = node.textStyle || {};
      if (style.fontFamily) textSec.appendChild(makePropRow('Font', style.fontFamily));
      if (style.fontSize) textSec.appendChild(makePropRow('Size', `${formatNumber(style.fontSize)}px`));
      if (style.fontWeight) textSec.appendChild(makePropRow('Weight', String(style.fontWeight)));
      const content = String(node.characters || node.text || '');
      if (content) {
        const box = document.createElement('div');
        box.className = 'share-ro-text-preview';
        box.textContent = content;
        textSec.appendChild(box);
        const copyTextBtn = document.createElement('button');
        copyTextBtn.type = 'button';
        copyTextBtn.className = 'share-ro-copy-full-btn';
        copyTextBtn.append(makeSvgIcon('ico-copy', 'icon icon-xs'), document.createTextNode('Copy text'));
        copyTextBtn.addEventListener('click', async () => {
          try {
            await copyText(content);
            showToast('Text copied');
          } catch {
            showToast('Copy failed');
          }
        });
        textSec.appendChild(copyTextBtn);
      }
      frag.appendChild(textSec);
    }

    // Prototype interactions summary (read-only)
    const interactions = getNodeInteractions(node);
    if (interactions.length > 0) {
      const ixSec = document.createElement('div');
      ixSec.className = 'share-ro-section';
      const ih = document.createElement('div');
      ih.className = 'share-ro-section-head';
      const it = document.createElement('span');
      it.className = 'share-ro-section-title';
      it.textContent = 'Interactions';
      ih.appendChild(it);
      ixSec.appendChild(ih);

      for (const ix of interactions) {
        const dest = ix.action?.destinationId ? engine.getNode(ix.action.destinationId) : null;
        const label = ix.trigger ? ix.trigger.replace(/_/g, ' ') : 'Trigger';
        const val = dest ? dest.name : (ix.action?.type || 'Action');
        ixSec.appendChild(makePropRow(label, val));
      }
      frag.appendChild(ixSec);
    }

    inspectContentEl.replaceChildren(frag);
  }

  function renderFlowsPanel() {
    if (!flowsListEl) return;
    const flows = resolvePreviewFlows(engine, documentId);
    if (flowsCountEl) flowsCountEl.textContent = String(flows.length);

    const frag = document.createDocumentFragment();
    if (flows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'share-ro-empty';
      empty.textContent = 'No prototype flows configured. Open Prototype to preview frames.';
      frag.appendChild(empty);
    } else {
      for (const flow of flows) {
        const startNode = engine.getNode(flow.startFrameId);
        const link = document.createElement('a');
        link.className = 'share-ro-flow-item';
        link.href = buildProtoViewHref(meta, {
          nodeId: flow.startFrameId,
          pageId: startNode?.pageId || '',
          startingPointNodeId: flow.startFrameId,
        });
        link.target = '_blank';
        link.rel = 'noopener noreferrer';

        const icon = makeSvgIcon('ico-play', 'icon icon-xs share-ro-flow-play');
        const metaWrap = document.createElement('span');
        metaWrap.className = 'share-ro-flow-meta';
        const name = document.createElement('span');
        name.className = 'share-ro-flow-name';
        name.textContent = flow.name || 'Flow';
        const sub = document.createElement('span');
        sub.className = 'share-ro-flow-sub';
        sub.textContent = startNode ? startNode.name : 'Frame';
        metaWrap.append(name, sub);
        link.append(icon, metaWrap);
        frag.appendChild(link);
      }
    }
    flowsListEl.replaceChildren(frag);
  }

  function focusNodeOnCanvas(nodeId) {
    const node = engine.getNode(nodeId);
    if (!node) return;
    const b = computeNodeWorldBounds(engine, node);
    if (!b) return;
    const vp = canvasEngine.getViewport();
    const pad = 80;
    const z = Math.min(2, Math.max(0.1, Math.min(
      (vp.width - pad) / Math.max(1, b.width),
      (vp.height - pad) / Math.max(1, b.height),
    )));
    canvasEngine.camera.setState({
      x: b.x + b.width / 2 - vp.width / (2 * z),
      y: b.y + b.height / 2 - vp.height / (2 * z),
      zoom: z,
    });
    renderSelectionOverlay();
  }

  function selectNode(nodeId) {
    selectedNodeId = nodeId && engine.getNode(nodeId) ? nodeId : null;
    renderLayersList();
    renderInspector();
    renderSelectionOverlay();
    updatePresentLink();
  }

  function updateZoomLabel() {
    if (!zoomLabelEl) return;
    const z = canvasEngine.getCamera().zoom || 1;
    zoomLabelEl.textContent = `${Math.round(z * 100)}%`;
  }

  function resize(fit = false) {
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    canvasEngine.setViewportSize(rect.width, rect.height, dpr);
    if (fit) {
      canvasEngine.fitActivePage({ padding: 64, maxZoom: 1 });
    }
    canvasEngine.requestRender();
    renderSelectionOverlay();
    updateZoomLabel();
  }

  canvasEngine.camera.onChange(() => {
    updateZoomLabel();
    renderSelectionOverlay();
  });

  function switchPage(pageId) {
    if (!pageId || !engine.getPage(pageId)) return;
    engine.setActivePage(documentId, pageId);
    selectedNodeId = null;
    hoveredNodeId = null;
    const page = engine.getPage(pageId);
    if (activePageLabelEl) activePageLabelEl.textContent = page?.name || 'Page';
    if (pagesListEl) {
      for (const btn of pagesListEl.querySelectorAll('[data-share-page-id]')) {
        const active = btn.dataset.sharePageId === pageId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      }
    }
    canvasEngine.fitActivePage({ padding: 64, maxZoom: 1 });
    canvasEngine.requestRender();
    renderLayersList();
    renderInspector();
    renderSelectionOverlay();
    updatePresentLink();
    updateZoomLabel();
  }

  // Bind Pages list
  pagesListEl?.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-share-page-id]');
    if (!btn) return;
    switchPage(btn.dataset.sharePageId);
  });

  // Bind Sidebar toggle
  toggleSidebarBtn?.addEventListener('click', () => {
    sidebarOpen = !sidebarOpen;
    if (leftSidebarEl) leftSidebarEl.hidden = !sidebarOpen;
    workspaceEl?.classList.toggle('is-sidebar-collapsed', !sidebarOpen);
    toggleSidebarBtn.setAttribute('aria-expanded', String(sidebarOpen));
    requestAnimationFrame(() => resize(false));
  });

  // Bind Inspector tabs
  for (const tabBtn of inspectorTabBtns) {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.shareInspectorTab;
      for (const b of inspectorTabBtns) {
        const active = b.dataset.shareInspectorTab === target;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      }
      for (const panel of tabPanels) {
        panel.hidden = panel.dataset.shareTabPanel !== target;
      }
    });
  }

  // Read-only pan & click-to-inspect on canvas
  let panState = null;
  let movedDistance = 0;

  viewportEl.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.target.closest('button, a, select')) return;
    movedDistance = 0;
    panState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      camX: canvasEngine.getCamera().x,
      camY: canvasEngine.getCamera().y,
    };
    viewportEl.classList.add('is-panning');
    try { viewportEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  });

  viewportEl.addEventListener('pointermove', (event) => {
    if (panState && event.pointerId === panState.pointerId) {
      const dx = event.clientX - panState.startX;
      const dy = event.clientY - panState.startY;
      movedDistance = Math.hypot(dx, dy);
      if (movedDistance > 2) {
        const zoom = canvasEngine.getCamera().zoom || 1;
        canvasEngine.camera.setState({
          x: panState.camX - dx / zoom,
          y: panState.camY - dy / zoom,
          zoom,
        });
      }
      return;
    }

    // Hover inspect outline
    const page = getActivePage();
    if (!page) return;
    const rect = canvasEl.getBoundingClientRect();
    const cam = canvasEngine.getCamera();
    const worldX = cam.x + (event.clientX - rect.left) / (cam.zoom || 1);
    const worldY = cam.y + (event.clientY - rect.top) / (cam.zoom || 1);
    const hit = hitTestPage(engine, page.id, { x: worldX, y: worldY });
    const nextHover = hit?.id || null;
    if (nextHover !== hoveredNodeId) {
      hoveredNodeId = nextHover;
      renderSelectionOverlay();
    }
  });

  const endPan = (event) => {
    const wasClick = panState && movedDistance < 4 && event?.button === 0;
    panState = null;
    viewportEl.classList.remove('is-panning');
    if (wasClick) {
      const page = getActivePage();
      if (!page) return;
      const rect = canvasEl.getBoundingClientRect();
      const cam = canvasEngine.getCamera();
      const worldX = cam.x + (event.clientX - rect.left) / (cam.zoom || 1);
      const worldY = cam.y + (event.clientY - rect.top) / (cam.zoom || 1);
      const hit = hitTestPage(engine, page.id, { x: worldX, y: worldY });
      selectNode(hit?.id || null);
    }
  };
  viewportEl.addEventListener('pointerup', endPan);
  viewportEl.addEventListener('pointercancel', () => {
    panState = null;
    viewportEl.classList.remove('is-panning');
  });
  viewportEl.addEventListener('pointerleave', () => {
    if (hoveredNodeId) {
      hoveredNodeId = null;
      renderSelectionOverlay();
    }
  });

  // Wheel pan & Ctrl/Cmd+wheel zoom
  viewportEl.addEventListener('wheel', (event) => {
    event.preventDefault();
    const cam = canvasEngine.getCamera();
    if (event.ctrlKey || event.metaKey) {
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      const rect = canvasEl.getBoundingClientRect();
      const focal = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const nextZoom = Math.max(0.05, Math.min(8, cam.zoom * factor));
      canvasEngine.zoomAtPoint(nextZoom, focal);
    } else {
      canvasEngine.camera.setState({
        x: cam.x + event.deltaX / cam.zoom,
        y: cam.y + event.deltaY / cam.zoom,
        zoom: cam.zoom,
      });
    }
  }, { passive: false });

  for (const btn of zoomBtns) {
    btn.addEventListener('click', () => {
      const action = btn.dataset.shareZoom;
      const cam = canvasEngine.getCamera();
      const vp = canvasEngine.getViewport();
      if (action === 'in') {
        canvasEngine.zoomAtPoint(Math.min(8, cam.zoom * 1.25), { x: vp.width / 2, y: vp.height / 2 });
      } else if (action === 'out') {
        canvasEngine.zoomAtPoint(Math.max(0.05, cam.zoom / 1.25), { x: vp.width / 2, y: vp.height / 2 });
      } else if (action === 'fit') {
        canvasEngine.fitActivePage({ padding: 64, maxZoom: 1 });
      }
      updateZoomLabel();
      renderSelectionOverlay();
    });
  }

  // Real read-only export (never mutates server document)
  async function performExport({ format = 'svg', scale = 1, nodeIds = [] } = {}) {
    if (!meta?.exportUrl) return;
    const page = getActivePage();
    const targetName = nodeIds.length === 1
      ? (engine.getNode(nodeIds[0])?.name || meta.title || 'export')
      : (meta.title || 'shared-design');

    try {
      const response = await fetch(meta.exportUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify({
          pageId: page?.id || null,
          nodeIds,
          fileName: targetName,
          setting: {
            format,
            scale: Number(scale) || 1,
            transparent: format === 'png',
            backgroundColor: '#FFFFFF',
          },
        }),
      });
      if (!response.ok) throw new Error('Export failed.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = sanitizeExportFileName(targetName, { extension: format });
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`${format.toUpperCase()} exported`);
    } catch {
      showToast(`Could not export ${format.toUpperCase()}`);
    }
  }

  exportTopBtn?.addEventListener('click', async () => {
    exportTopBtn.disabled = true;
    await performExport({ format: 'svg', scale: 1, nodeIds: [] });
    exportTopBtn.disabled = false;
  });

  exportInspectBtn?.addEventListener('click', async () => {
    exportInspectBtn.disabled = true;
    const fmt = exportFormatEl?.value || 'png';
    const scale = Number(exportScaleEl?.value || 1);
    await performExport({
      format: fmt,
      scale,
      nodeIds: selectedNodeId ? [selectedNodeId] : [],
    });
    exportInspectBtn.disabled = false;
  });

  window.addEventListener('resize', () => resize(false));

  // Initial render
  initCustomSelects();
  resize(true);
  renderLayersList();
  renderInspector();
  renderFlowsPanel();
  updatePresentLink();
}

document.addEventListener('DOMContentLoaded', bootstrapShareView);
