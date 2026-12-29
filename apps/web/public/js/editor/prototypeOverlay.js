import {
  HISTORY_COMMAND_TYPES,
  PROTOTYPE_ACTIONS,
  PROTOTYPE_TRIGGERS,
  addInteractionToNode,
  captureNodePatchSnapshots,
  collectPagePrototypeConnections,
  computeConnectionCurve,
  findEnclosingTopLevelFrame,
  listPageFrames,
  recordNodePatchIfChanged,
  resolvePreviewFlows,
  updateNodeInteraction,
} from '/packages/editor-core/src/index.js';
import { getActivePage } from '../core/state.js';
import {
  buildProtoUrlFromMeta,
  openUrlInNewTab,
  resolvePresentContext,
} from '../core/shareUrls.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function setAttrsIfChanged(el, attrs) {
  for (const [key, value] of Object.entries(attrs)) {
    const str = String(value);
    if (el.getAttribute?.(key) !== str) {
      el.setAttribute(key, str);
    }
  }
}

function setStyleIfChanged(el, prop, value) {
  if (el && el.style[prop] !== value) {
    el.style[prop] = value;
  }
}

function removeChildSafe(parent, child) {
  if (!child) return;
  if (typeof child.remove === 'function') {
    child.remove();
  } else if (parent && typeof parent.removeChild === 'function') {
    parent.removeChild(child);
  }
}

function getNodeBounds(node) {
  return {
    x: Number(node?.position?.x ?? 0),
    y: Number(node?.position?.y ?? 0),
    width: Math.max(1, Number(node?.size?.width ?? 1)),
    height: Math.max(1, Number(node?.size?.height ?? 1)),
  };
}

function arrowHeadPoints(tipX, tipY, angleRad, size = 8) {
  const backX = tipX - Math.cos(angleRad) * size;
  const backY = tipY - Math.sin(angleRad) * size;
  const perpX = -Math.sin(angleRad) * (size * 0.55);
  const perpY = Math.cos(angleRad) * (size * 0.55);
  return [
    `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
    `${(backX + perpX).toFixed(1)},${(backY + perpY).toFixed(1)}`,
    `${(backX - perpX).toFixed(1)},${(backY - perpY).toFixed(1)}`,
  ].join(' ');
}

export function initPrototypeOverlay({ state, bus, historyOps = null }) {
  const svgEl = document.querySelector('[data-prototype-overlay]');
  const badgesEl = document.querySelector('[data-prototype-flow-badges]');
  if (!svgEl) return null;

  const captureNodeSnap = historyOps?.captureNodePatchSnapshots || captureNodePatchSnapshots;
  const recordNodePatch = historyOps?.recordNodePatchIfChanged || recordNodePatchIfChanged;
  const PROTO_CMD_TYPE = historyOps?.HISTORY_COMMAND_TYPES?.PROTOTYPE_CHANGE || HISTORY_COMMAND_TYPES.PROTOTYPE_CHANGE;

  const viewportEl = svgEl.closest?.('[data-component="canvas-viewport"]') || svgEl.parentNode || null;
  let dragSession = null;
  let hoveredInteractionId = null;
  let hoveredFrameId = null;
  let pendingDragEvent = null;
  let dragRafId = null;
  let lastViewBox = '';
  let lastHiddenState = null;

  // Revision-keyed page geometry cache (eliminates per-camera-frame graph traversal)
  let pageCache = null;

  // Incremental DOM/SVG element pools
  const noodleEntries = new Map(); // interactionId -> { group, hitPath, mainPath, originCircle, arrowPoly, destCircle }
  const handleEntries = new Map(); // nodeId -> { circle, plus }
  const badgeEntries = new Map(); // flowId -> { btn, flowRef }
  let dropRingEl = null;
  let draftLineEl = null;
  let draftArrowEl = null;

  function resolveNodeRO(nodeId) {
    if (!nodeId || !state.engine) return null;
    return typeof state.engine.getReadonlyNode === 'function'
      ? state.engine.getReadonlyNode(nodeId)
      : state.engine.getNode(nodeId);
  }

  function getCachedPageData(activePage) {
    const engine = state.engine;
    const docId = state.documentId;
    const pageId = activePage.id;
    const pageRev = typeof engine.getPageRevision === 'function' ? engine.getPageRevision(pageId) : null;
    const docRev = typeof engine.getDocumentRevision === 'function' ? engine.getDocumentRevision(docId) : null;

    if (
      pageCache
      && pageCache.engine === engine
      && pageCache.docId === docId
      && pageCache.pageId === pageId
      && pageRev !== null
      && docRev !== null
      && pageCache.pageRev === pageRev
      && pageCache.docRev === docRev
    ) {
      return pageCache;
    }

    const connections = collectPagePrototypeConnections(engine, pageId);
    const frames = listPageFrames(engine, pageId);
    const flows = resolvePreviewFlows(engine, docId);
    const curvesByConnId = new Map();

    for (let i = 0; i < connections.length; i += 1) {
      const conn = connections[i];
      const srcNode = resolveNodeRO(conn.sourceNodeId);
      if (!srcNode) continue;
      const srcBounds = getNodeBounds(srcNode);
      const destNode = conn.destinationId ? resolveNodeRO(conn.destinationId) : null;
      if (!destNode || !conn.valid) {
        curvesByConnId.set(conn.interactionId, { valid: false, srcBounds, curve: null });
      } else {
        const dstBounds = getNodeBounds(destNode);
        const curve = computeConnectionCurve(srcBounds, dstBounds, {
          offsetIndex: conn.siblingIndex || 0,
          totalSiblings: conn.siblingCount || 1,
          isSelfLoop: Boolean(conn.isSelfLoop),
        });
        curvesByConnId.set(conn.interactionId, { valid: true, srcBounds, curve });
      }
    }

    const entry = {
      engine,
      docId,
      pageId,
      pageRev,
      docRev,
      connections,
      frames,
      flows,
      curvesByConnId,
      orderedConnections: null,
      orderedSelectedId: undefined,
    };

    if (pageRev !== null && docRev !== null) {
      pageCache = entry;
    }
    return entry;
  }

  function clearOverlayDom() {
    noodleEntries.clear();
    handleEntries.clear();
    dropRingEl = null;
    draftLineEl = null;
    draftArrowEl = null;
    if (svgEl.children?.length > 0 || typeof svgEl.replaceChildren === 'function') {
      svgEl.replaceChildren();
    }
    badgeEntries.clear();
    if (badgesEl && (badgesEl.children?.length > 0 || typeof badgesEl.replaceChildren === 'function')) {
      badgesEl.replaceChildren();
    }
  }

  function setHidden(el, shouldHide) {
    if (!el) return;
    const hide = Boolean(shouldHide);
    if (hide) {
      el.setAttribute?.('hidden', '');
    } else {
      el.removeAttribute?.('hidden');
    }
    el.setAttribute?.('aria-hidden', String(hide));
    el.hidden = hide;
  }

  function isPrototypeMode() {
    return state.activeEditorMode === 'prototype';
  }

  function docToVp(x, y) {
    const ce = state.canvasEngine;
    if (!ce) return { x, y };
    return ce.documentToViewport({ x, y });
  }

  function vpToDoc(clientX, clientY) {
    const ce = state.canvasEngine;
    const rect = svgEl.getBoundingClientRect();
    const vpPt = { x: clientX - rect.left, y: clientY - rect.top };
    if (!ce) return vpPt;
    return ce.viewportToDocument(vpPt);
  }

  function cancelPendingDragMove() {
    if (dragRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(dragRafId);
    }
    dragRafId = null;
    pendingDragEvent = null;
  }

  function releaseSessionCapture(session) {
    if (!session) return;
    const el = session.captureEl;
    if (el && typeof el.releasePointerCapture === 'function') {
      try {
        if (!el.hasPointerCapture || el.hasPointerCapture(session.pointerId)) {
          el.releasePointerCapture(session.pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    }
  }

  function cancelDrag() {
    cancelPendingDragMove();
    if (!dragSession) return false;
    const session = dragSession;
    dragSession = null;
    releaseSessionCapture(session);
    render();
    return true;
  }

  function findDropFrameAtDocPoint(docPt, sourceNodeId, { allowEnclosingFrame = false } = {}) {
    const activePage = getActivePage(state);
    if (!activePage) return null;
    const enclosing = allowEnclosingFrame ? null : findEnclosingTopLevelFrame(state.engine, sourceNodeId);
    const frames = getCachedPageData(activePage).frames;
    // Iterate in visual front-to-back order (index 0 is visually frontmost)
    for (const frame of frames) {
      if (frame.id === sourceNodeId) continue;
      if (enclosing && frame.id === enclosing.id) continue;
      const b = getNodeBounds(frame);
      if (docPt.x >= b.x && docPt.x <= b.x + b.width && docPt.y >= b.y && docPt.y <= b.y + b.height) {
        return frame;
      }
    }
    return null;
  }

  function recordNodeInteractionHistory(nodeId, beforeSnap, description) {
    if (!state.historyManager || !beforeSnap) return;
    const afterSnap = captureNodeSnap(state.engine, [nodeId], ['metadata']);
    const sel = state.selectionEngine?.getSelectedNodeIds?.() || [];
    recordNodePatch({
      historyManager: state.historyManager,
      documentEngine: state.engine,
      type: PROTO_CMD_TYPE,
      description,
      before: beforeSnap,
      after: afterSnap,
      selectionBefore: sel,
      selectionAfter: sel,
      metadata: { prototypeChanged: true },
    });
  }

  function syncHoverClass() {
    for (const [id, entry] of noodleEntries.entries()) {
      entry.group.classList.toggle('is-hovered', Boolean(hoveredInteractionId && id === hoveredInteractionId));
    }
  }

  function syncFrameHoverClass() {
    for (const [id, entry] of handleEntries.entries()) {
      entry.circle.classList.toggle('is-hovered', Boolean(hoveredFrameId && id === hoveredFrameId));
    }
  }

  function findVisibleTopLevelFrameAtDocPoint(docPt) {
    const activePage = getActivePage(state);
    if (!activePage) return null;
    const frames = getCachedPageData(activePage).frames;
    for (const frame of frames) {
      if (frame.visible === false) continue;
      const b = getNodeBounds(frame);
      if (docPt.x >= b.x && docPt.x <= b.x + b.width && docPt.y >= b.y && docPt.y <= b.y + b.height) {
        return frame;
      }
    }
    return null;
  }

  function syncDragVisuals() {
    // Update drop ring
    if (dragSession && dragSession.targetFrameId) {
      const targetNode = resolveNodeRO(dragSession.targetFrameId);
      if (targetNode) {
        const b = getNodeBounds(targetNode);
        const tl = docToVp(b.x, b.y);
        const br = docToVp(b.x + b.width, b.y + b.height);
        const attrs = {
          x: tl.x.toFixed(1),
          y: tl.y.toFixed(1),
          width: Math.max(1, br.x - tl.x).toFixed(1),
          height: Math.max(1, br.y - tl.y).toFixed(1),
          rx: 4,
          class: 'proto-drop-ring',
        };
        if (!dropRingEl) {
          dropRingEl = createSvgEl('rect', attrs);
          svgEl.appendChild(dropRingEl);
        } else {
          setAttrsIfChanged(dropRingEl, attrs);
          svgEl.appendChild(dropRingEl);
        }
      } else if (dropRingEl) {
        removeChildSafe(svgEl, dropRingEl);
        dropRingEl = null;
      }
    } else if (dropRingEl) {
      removeChildSafe(svgEl, dropRingEl);
      dropRingEl = null;
    }

    // Update active drag preview line & arrowhead
    if (dragSession) {
      const srcNode = resolveNodeRO(dragSession.sourceNodeId);
      if (srcNode) {
        const b = getNodeBounds(srcNode);
        let targetDoc = dragSession.currentDoc;
        let isLeft = targetDoc.x < b.x;
        if (dragSession.targetFrameId) {
          const destFrame = resolveNodeRO(dragSession.targetFrameId);
          if (destFrame) {
            const db = getNodeBounds(destFrame);
            isLeft = db.x + db.width < b.x;
            targetDoc = {
              x: isLeft ? db.x + db.width : db.x,
              y: db.y + db.height / 2,
            };
          }
        }
        const p0 = docToVp(isLeft ? b.x : b.x + b.width, b.y + b.height / 2);
        const p3 = docToVp(targetDoc.x, targetDoc.y);
        const dx = Math.max(40, Math.abs(p3.x - p0.x) * 0.45);
        const c1x = isLeft ? p0.x - dx : p0.x + dx;
        const c2x = isLeft ? p3.x + dx : p3.x - dx;
        const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${c1x.toFixed(1)} ${p0.y.toFixed(1)}, ${c2x.toFixed(1)} ${p3.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
        const angle = Math.atan2(0, p3.x - c2x);
        const lineAttrs = { d, class: 'proto-noodle-path is-draft' };
        const arrowAttrs = { points: arrowHeadPoints(p3.x, p3.y, angle, 8), class: 'proto-noodle-arrowhead is-draft' };
        if (!draftLineEl) {
          draftLineEl = createSvgEl('path', lineAttrs);
          svgEl.appendChild(draftLineEl);
        } else {
          setAttrsIfChanged(draftLineEl, lineAttrs);
        }
        if (!draftArrowEl) {
          draftArrowEl = createSvgEl('polygon', arrowAttrs);
          svgEl.appendChild(draftArrowEl);
        } else {
          setAttrsIfChanged(draftArrowEl, arrowAttrs);
        }
        return;
      }
    }

    if (draftLineEl) {
      removeChildSafe(svgEl, draftLineEl);
      draftLineEl = null;
    }
    if (draftArrowEl) {
      removeChildSafe(svgEl, draftArrowEl);
      draftArrowEl = null;
    }
  }

  function handleFlowBadgeClick(flowId, event) {
    event.stopPropagation();
    state.selectedFlowId = flowId;
    if (state.autosave?.flushIfNeeded) {
      void state.autosave.flushIfNeeded({ keepalive: true });
    }
    let meta = null;
    try {
      const el = document.getElementById('hf-frame-project-meta');
      if (el?.textContent) meta = JSON.parse(el.textContent);
    } catch {
      meta = null;
    }
    const ctx = resolvePresentContext({ meta, state, flowId });
    const protoUrl = buildProtoUrlFromMeta(meta, ctx);
    if (protoUrl) {
      openUrlInNewTab(protoUrl);
    } else {
      bus.emit('prototype:preview', { flowId });
    }
  }

  function syncFlowBadges(pageData, activePage) {
    if (!badgesEl) return;
    const flows = pageData.flows || [];
    const seenFlowIds = new Set();
    let needsAppend = false;
    const newFrag = document.createDocumentFragment();

    for (let i = 0; i < flows.length; i += 1) {
      const flow = flows[i];
      const startFrame = flow.startFrameId ? resolveNodeRO(flow.startFrameId) : null;
      if (!startFrame || startFrame.pageId !== activePage.id) continue;
      seenFlowIds.add(flow.id);

      const b = getNodeBounds(startFrame);
      const topLeft = docToVp(b.x, b.y);
      const nextClass = `proto-flow-badge${flow.valid ? '' : ' is-invalid'}`;
      const nextTitle = `Play flow: ${flow.name}`;
      const nextText = `▶ ${flow.name}`;
      const nextLeft = `${Math.round(topLeft.x)}px`;
      const nextTop = `${Math.round(topLeft.y)}px`;

      let entry = badgeEntries.get(flow.id);
      if (!entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.flowId = flow.id;
        btn.addEventListener('click', (event) => handleFlowBadgeClick(flow.id, event));
        entry = { btn };
        badgeEntries.set(flow.id, entry);
        newFrag.appendChild(btn);
        needsAppend = true;
      }
      if (entry.btn.className !== nextClass) entry.btn.className = nextClass;
      if (entry.btn.title !== nextTitle) entry.btn.title = nextTitle;
      if (entry.btn.textContent !== nextText) entry.btn.textContent = nextText;
      setStyleIfChanged(entry.btn, 'left', nextLeft);
      setStyleIfChanged(entry.btn, 'top', nextTop);
    }

    for (const [flowId, entry] of badgeEntries.entries()) {
      if (!seenFlowIds.has(flowId)) {
        badgeEntries.delete(flowId);
        removeChildSafe(badgesEl, entry.btn);
      }
    }

    if (needsAppend) {
      badgesEl.appendChild(newFrag);
    }
  }

  function render() {
    const active = isPrototypeMode() && !state.prototypePreviewOpen;
    if (lastHiddenState !== !active) {
      setHidden(svgEl, !active);
      setHidden(badgesEl, !active);
      lastHiddenState = !active;
    } else if (!active) {
      // Ensure Stage 15.8 hidden attribute contract always stays satisfied
      if (svgEl.getAttribute?.('hidden') !== '') setHidden(svgEl, true);
    }

    if (!active) {
      hoveredFrameId = null;
      hoveredInteractionId = null;
      clearOverlayDom();
      return;
    }

    const vp = state.canvasEngine?.getViewport?.();
    if (vp && vp.width > 0 && vp.height > 0) {
      const vb = `0 0 ${vp.width} ${vp.height}`;
      if (vb !== lastViewBox) {
        svgEl.setAttribute?.('viewBox', vb);
        lastViewBox = vb;
      }
    }

    const activePage = getActivePage(state);
    if (!activePage) {
      clearOverlayDom();
      return;
    }

    const pageData = getCachedPageData(activePage);
    if (pageData.orderedSelectedId !== state.selectedInteractionId || !pageData.orderedConnections) {
      pageData.orderedSelectedId = state.selectedInteractionId;
      pageData.orderedConnections = [...pageData.connections].sort((a, b) => {
        const aSel = state.selectedInteractionId === a.interactionId ? 1 : 0;
        const bSel = state.selectedInteractionId === b.interactionId ? 1 : 0;
        return aSel - bSel;
      });
    }

    const orderedConnections = pageData.orderedConnections;
    const seenConnIds = new Set();
    const desiredOrder = [];

    for (let i = 0; i < orderedConnections.length; i += 1) {
      const conn = orderedConnections[i];
      const geom = pageData.curvesByConnId.get(conn.interactionId);
      if (!geom) continue;
      seenConnIds.add(conn.interactionId);

      const isSelected = state.selectedInteractionId === conn.interactionId;
      const isHovered = hoveredInteractionId === conn.interactionId;
      const groupClass = `proto-noodle-group${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}`;

      let entry = noodleEntries.get(conn.interactionId);
      if (!entry) {
        const group = createSvgEl('g', {
          class: groupClass,
          'data-noodle-interaction-id': conn.interactionId,
        });
        const hitPath = createSvgEl('path', {
          class: 'proto-noodle-hit',
          'data-proto-select-node': conn.sourceNodeId,
          'data-proto-select-interaction': conn.interactionId,
        });
        const mainPath = createSvgEl('path', {});
        const originCircle = createSvgEl('circle', {});
        const arrowPoly = createSvgEl('polygon', {});
        group.append(hitPath, mainPath, originCircle, arrowPoly);
        entry = { group, hitPath, mainPath, originCircle, arrowPoly, destCircle: null };
        noodleEntries.set(conn.interactionId, entry);
      }

      setAttrsIfChanged(entry.group, { class: groupClass });
      setAttrsIfChanged(entry.hitPath, {
        'data-proto-select-node': conn.sourceNodeId,
        'data-proto-select-interaction': conn.interactionId,
      });

      if (!geom.valid || !geom.curve) {
        const startVp = docToVp(geom.srcBounds.x + geom.srcBounds.width, geom.srcBounds.y + geom.srcBounds.height / 2);
        const endVp = { x: startVp.x + 42, y: startVp.y };
        const d = `M ${startVp.x.toFixed(1)} ${startVp.y.toFixed(1)} L ${endVp.x.toFixed(1)} ${endVp.y.toFixed(1)}`;
        setAttrsIfChanged(entry.hitPath, { d });
        setAttrsIfChanged(entry.mainPath, { d, class: `proto-noodle-path is-invalid${isSelected ? ' is-selected' : ''}` });
        setAttrsIfChanged(entry.originCircle, {
          cx: startVp.x.toFixed(1),
          cy: startVp.y.toFixed(1),
          r: 4,
          class: `proto-noodle-origin${isSelected ? ' is-selected' : ''}`,
        });
        setAttrsIfChanged(entry.arrowPoly, {
          points: arrowHeadPoints(endVp.x, endVp.y, 0, 7),
          class: `proto-noodle-arrowhead is-invalid${isSelected ? ' is-selected' : ''}`,
        });
        if (entry.destCircle) {
          removeChildSafe(entry.group, entry.destCircle);
          entry.destCircle = null;
        }
      } else {
        const curve = geom.curve;
        const p0 = docToVp(curve.startX, curve.startY);
        const p1 = docToVp(curve.c1x, curve.c1y);
        const p2 = docToVp(curve.c2x, curve.c2y);
        const p3 = docToVp(curve.endX, curve.endY);
        const d = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
        const angle = Math.atan2(p3.y - p2.y, p3.x - p2.x);

        setAttrsIfChanged(entry.hitPath, { d });
        setAttrsIfChanged(entry.mainPath, { d, class: `proto-noodle-path${isSelected ? ' is-selected' : ''}` });
        setAttrsIfChanged(entry.originCircle, {
          cx: p0.x.toFixed(1),
          cy: p0.y.toFixed(1),
          r: isSelected ? 4.5 : 3.5,
          class: `proto-noodle-origin${isSelected ? ' is-selected' : ''}`,
        });
        setAttrsIfChanged(entry.arrowPoly, {
          points: arrowHeadPoints(p3.x, p3.y, angle, isSelected ? 9 : 8),
          class: `proto-noodle-arrowhead${isSelected ? ' is-selected' : ''}`,
        });

        const showRetarget = isSelected
          && !state.isReadOnly
          && (conn.action === PROTOTYPE_ACTIONS.NAVIGATE_TO || conn.action === PROTOTYPE_ACTIONS.OPEN_OVERLAY);
        if (showRetarget) {
          const destAttrs = {
            cx: p3.x.toFixed(1),
            cy: p3.y.toFixed(1),
            r: 6,
            class: 'proto-noodle-dest',
            'data-proto-retarget-interaction': conn.interactionId,
            'data-proto-retarget-node': conn.sourceNodeId,
          };
          if (!entry.destCircle) {
            entry.destCircle = createSvgEl('circle', destAttrs);
            entry.group.appendChild(entry.destCircle);
          } else {
            setAttrsIfChanged(entry.destCircle, destAttrs);
          }
        } else if (entry.destCircle) {
          removeChildSafe(entry.group, entry.destCircle);
          entry.destCircle = null;
        }
      }

      desiredOrder.push(entry.group);
    }

    for (const [id, entry] of noodleEntries.entries()) {
      if (!seenConnIds.has(id)) {
        noodleEntries.delete(id);
        removeChildSafe(svgEl, entry.group);
      }
    }

    // Draw drag-to-connect "+" handles on frames and selected layers (preserving Stage 15.8 +16px offset and >24 hover rule)
    const seenHandleIds = new Set();
    if (!state.isReadOnly) {
      const selectedIds = new Set(state.selectionEngine?.getSelectedNodeIds?.() || []);
      const frames = pageData.frames;
      const handleNodes = [];
      for (const frame of frames) {
        if (selectedIds.has(frame.id) || hoveredFrameId === frame.id || frames.length <= 24) {
          handleNodes.push(frame);
        }
      }
      for (const id of selectedIds) {
        const node = resolveNodeRO(id);
        if (node && !handleNodes.some((n) => n.id === node.id)) {
          handleNodes.push(node);
        }
      }

      for (const node of handleNodes) {
        if (node.visible === false) continue;
        seenHandleIds.add(node.id);
        const b = getNodeBounds(node);
        const handleVp = docToVp(b.x + b.width, b.y + b.height / 2);
        const cx = handleVp.x + 16;
        const cy = handleVp.y;
        const isSelected = selectedIds.has(node.id);
        const isHovered = hoveredFrameId === node.id;
        const circleAttrs = {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          r: 8,
          class: `proto-connect-handle${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}`,
          'data-proto-connect-source': node.id,
        };
        const plusAttrs = {
          d: `M ${(cx - 3.5).toFixed(1)} ${cy.toFixed(1)} H ${(cx + 3.5).toFixed(1)} M ${cx.toFixed(1)} ${(cy - 3.5).toFixed(1)} V ${(cy + 3.5).toFixed(1)}`,
          class: 'proto-connect-handle-plus',
        };

        let entry = handleEntries.get(node.id);
        if (!entry) {
          const circle = createSvgEl('circle', circleAttrs);
          const plus = createSvgEl('path', plusAttrs);
          entry = { circle, plus };
          handleEntries.set(node.id, entry);
        } else {
          setAttrsIfChanged(entry.circle, circleAttrs);
          setAttrsIfChanged(entry.plus, plusAttrs);
        }
        desiredOrder.push(entry.circle, entry.plus);
      }
    }

    for (const [id, entry] of handleEntries.entries()) {
      if (!seenHandleIds.has(id)) {
        handleEntries.delete(id);
        removeChildSafe(svgEl, entry.circle);
        removeChildSafe(svgEl, entry.plus);
      }
    }

    // Reconcile svgEl child ordering only when elements were added, removed, or z-reordered
    if (dropRingEl) desiredOrder.push(dropRingEl);
    if (draftLineEl) desiredOrder.push(draftLineEl);
    if (draftArrowEl) desiredOrder.push(draftArrowEl);

    const curChildren = svgEl.children;
    let needsChildSync = !curChildren || curChildren.length !== desiredOrder.length;
    if (!needsChildSync) {
      for (let i = 0; i < desiredOrder.length; i += 1) {
        if (curChildren[i] !== desiredOrder[i]) {
          needsChildSync = true;
          break;
        }
      }
    }
    if (needsChildSync) {
      if (typeof svgEl.replaceChildren === 'function') {
        svgEl.replaceChildren(...desiredOrder);
      } else {
        for (const el of desiredOrder) svgEl.appendChild(el);
      }
    }

    syncDragVisuals();
    syncFlowBadges(pageData, activePage);
  }

  function onSvgPointerOver(event) {
    if (!isPrototypeMode() || dragSession) return;
    const target = event.target instanceof Element ? event.target : null;
    const noodle = target?.closest?.('[data-proto-select-interaction]');
    const nextHoverId = noodle ? noodle.getAttribute('data-proto-select-interaction') : null;
    if (nextHoverId !== hoveredInteractionId) {
      hoveredInteractionId = nextHoverId;
      syncHoverClass();
    }
  }

  function onSvgPointerOut(event) {
    if (!hoveredInteractionId) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    const stillOnNoodle = related?.closest?.('[data-proto-select-interaction]');
    const nextHoverId = stillOnNoodle ? stillOnNoodle.getAttribute('data-proto-select-interaction') : null;
    if (nextHoverId !== hoveredInteractionId) {
      hoveredInteractionId = nextHoverId;
      syncHoverClass();
    }
  }

  function onSvgPointerDown(event) {
    if (!isPrototypeMode()) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    if (!state.isReadOnly) {
      const retargetHandle = target.closest('[data-proto-retarget-interaction]');
      if (retargetHandle) {
        event.preventDefault();
        event.stopPropagation();
        const interactionId = retargetHandle.getAttribute('data-proto-retarget-interaction');
        const sourceNodeId = retargetHandle.getAttribute('data-proto-retarget-node');
        if (!sourceNodeId || !interactionId) return;
        const startDoc = vpToDoc(event.clientX, event.clientY);
        dragSession = {
          mode: 'retarget',
          sourceNodeId,
          interactionId,
          currentDoc: startDoc,
          targetFrameId: null,
          pointerId: event.pointerId,
          captureEl: svgEl,
        };
        try {
          svgEl.setPointerCapture?.(event.pointerId);
        } catch {
          // Safe fallback to window listeners
        }
        render();
        return;
      }

      const handle = target.closest('[data-proto-connect-source]');
      if (handle) {
        event.preventDefault();
        event.stopPropagation();
        const sourceNodeId = handle.getAttribute('data-proto-connect-source');
        if (!sourceNodeId) return;
        const startDoc = vpToDoc(event.clientX, event.clientY);
        hoveredFrameId = null;
        dragSession = {
          mode: 'create',
          sourceNodeId,
          interactionId: null,
          currentDoc: startDoc,
          targetFrameId: null,
          pointerId: event.pointerId,
          captureEl: svgEl,
        };
        try {
          svgEl.setPointerCapture?.(event.pointerId);
        } catch {
          // Safe fallback to window listeners
        }
        render();
        return;
      }
    }

    const noodle = target.closest('[data-proto-select-interaction]');
    if (noodle) {
      event.preventDefault();
      event.stopPropagation();
      const nodeId = noodle.getAttribute('data-proto-select-node');
      const interactionId = noodle.getAttribute('data-proto-select-interaction');
      state.selectedInteractionId = interactionId;
      state.selectedConnectionSource = 'canvas-noodle';

      const currentSelected = state.selectionEngine?.getSelectedNodeIds?.() || [];
      const alreadyPrimary = currentSelected.length === 1 && currentSelected[0] === nodeId;
      if (nodeId && !alreadyPrimary) {
        state._selectingNoodle = true;
        try {
          state.selectionEngine?.select?.(nodeId);
        } finally {
          state._selectingNoodle = false;
        }
      } else {
        // Node unchanged: sync highlight cleanly without triggering destructive panel rebuild
        bus.emit('prototype:selection-changed', {
          interactionId,
          nodeId,
          source: 'canvas-noodle',
        });
      }
      render();
    }
  }

  function applyPendingDragMove() {
    const pt = pendingDragEvent;
    pendingDragEvent = null;
    if (!pt || !dragSession || pt.pointerId !== dragSession.pointerId) return;
    const docPt = vpToDoc(pt.clientX, pt.clientY);
    dragSession.currentDoc = docPt;
    const destFrame = findDropFrameAtDocPoint(docPt, dragSession.sourceNodeId);
    dragSession.targetFrameId = destFrame ? destFrame.id : null;
    syncDragVisuals();
  }

  function onWindowPointerMove(event) {
    if (!dragSession || event.pointerId !== dragSession.pointerId) return;
    pendingDragEvent = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
    };
    if (typeof window?.requestAnimationFrame === 'function') {
      if (dragRafId === null) {
        dragRafId = window.requestAnimationFrame(() => {
          dragRafId = null;
          applyPendingDragMove();
        });
      }
      return;
    }
    applyPendingDragMove();
  }

  function finishDrag(event, cancelled = false) {
    if (!dragSession || (event && event.pointerId !== undefined && event.pointerId !== dragSession.pointerId)) {
      return;
    }
    const hadPending = pendingDragEvent !== null || dragRafId !== null;
    if (dragRafId !== null && typeof window?.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(dragRafId);
    }
    dragRafId = null;
    if (!cancelled) {
      if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) {
        const docPt = vpToDoc(event.clientX, event.clientY);
        dragSession.currentDoc = docPt;
        const destFrame = findDropFrameAtDocPoint(docPt, dragSession.sourceNodeId);
        dragSession.targetFrameId = destFrame ? destFrame.id : null;
        pendingDragEvent = null;
      } else if (hadPending) {
        applyPendingDragMove();
      } else {
        pendingDragEvent = null;
      }
    } else {
      pendingDragEvent = null;
    }
    const session = dragSession;
    dragSession = null;
    releaseSessionCapture(session);

    if (!cancelled && session.targetFrameId) {
      if (session.mode === 'retarget' && session.interactionId) {
        const beforeSnap = captureNodeSnap(state.engine, [session.sourceNodeId], ['metadata']);
        const result = updateNodeInteraction(state.engine, session.sourceNodeId, session.interactionId, {
          destinationId: session.targetFrameId,
        });
        if (result.ok) {
          recordNodeInteractionHistory(session.sourceNodeId, beforeSnap, 'Update connection destination');
          state.selectedInteractionId = result.interaction.id;
          state.selectedConnectionSource = 'canvas-noodle';
          state.autosave?.markDirty?.();
          bus.emit('prototype:changed', { source: 'retarget-connection', nodeId: session.sourceNodeId, interactionId: result.interaction.id });
          bus.emit('toast:show', { message: 'Connection destination updated' });
        } else {
          bus.emit('toast:show', { message: result.error || 'Could not update connection' });
        }
      } else {
        const beforeSnap = captureNodeSnap(state.engine, [session.sourceNodeId], ['metadata']);
        const result = addInteractionToNode(state.engine, session.sourceNodeId, {
          trigger: PROTOTYPE_TRIGGERS.ON_CLICK,
          action: PROTOTYPE_ACTIONS.NAVIGATE_TO,
          destinationId: session.targetFrameId,
          transition: { type: 'dissolve', direction: 'left', durationMs: 300 },
        });
        if (result.ok) {
          recordNodeInteractionHistory(session.sourceNodeId, beforeSnap, 'Create prototype connection');
          state.selectedInteractionId = result.interaction.id;
          state.selectedConnectionSource = 'canvas-noodle';
          state._selectingNoodle = true;
          try {
            state.selectionEngine?.select?.(session.sourceNodeId);
          } finally {
            state._selectingNoodle = false;
          }
          state.autosave?.markDirty?.();
          bus.emit('prototype:changed', { source: 'create-connection', nodeId: session.sourceNodeId, interactionId: result.interaction.id });
          bus.emit('toast:show', { message: 'Prototype connection created' });
        } else {
          bus.emit('toast:show', { message: result.error || 'Could not create connection' });
        }
      }
    }
    render();
  }

  function setHoveredFrame(nextFrameId) {
    if (nextFrameId === hoveredFrameId) return;
    const prevFrameId = hoveredFrameId;
    hoveredFrameId = nextFrameId;
    const activePage = getActivePage(state);
    if (!activePage) return;
    const frames = getCachedPageData(activePage).frames;
    if (frames.length <= 24) {
      // Avoid DOM churn while hovering existing handles
      syncFrameHoverClass();
      return;
    }
    const selectedIds = new Set(state.selectionEngine?.getSelectedNodeIds?.() || []);
    const needsRender =
      (nextFrameId && !selectedIds.has(nextFrameId)) ||
      (prevFrameId && !selectedIds.has(prevFrameId));
    if (needsRender) {
      render();
    } else {
      syncFrameHoverClass();
    }
  }

  function onViewportPointerMove(event) {
    if (!isPrototypeMode() || state.prototypePreviewOpen || state.isReadOnly || dragSession) return;
    const target = event.target instanceof Element ? event.target : null;
    const handle = target?.closest?.('[data-proto-connect-source]');
    if (handle) {
      setHoveredFrame(handle.getAttribute('data-proto-connect-source'));
      return;
    }
    const docPt = vpToDoc(event.clientX, event.clientY);
    const frame = findVisibleTopLevelFrameAtDocPoint(docPt);
    setHoveredFrame(frame ? frame.id : null);
  }

  function onViewportPointerLeave() {
    if (!hoveredFrameId) return;
    setHoveredFrame(null);
  }

  const onPointerUp = (event) => finishDrag(event, false);
  const onPointerCancel = (event) => finishDrag(event, true);
  const onLostPointerCapture = (event) => {
    if (dragSession && event.pointerId === dragSession.pointerId) {
      finishDrag(event, true);
    }
  };
  const onWindowBlur = () => cancelDrag();

  svgEl.addEventListener('pointerover', onSvgPointerOver);
  svgEl.addEventListener('pointerout', onSvgPointerOut);
  svgEl.addEventListener('pointerdown', onSvgPointerDown);
  svgEl.addEventListener('lostpointercapture', onLostPointerCapture);
  viewportEl?.addEventListener?.('pointermove', onViewportPointerMove);
  viewportEl?.addEventListener?.('pointerleave', onViewportPointerLeave);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('blur', onWindowBlur);

  let unsubCamera = null;
  if (state.canvasEngine?.camera?.onChange) {
    unsubCamera = state.canvasEngine.camera.onChange(render);
  }

  const onCancelAndRender = () => {
    if (!cancelDrag()) {
      render();
    }
  };

  const unsubscribers = [
    bus.on('mode:changed', onCancelAndRender),
    bus.on('selection:changed', render),
    bus.on('page:changed', onCancelAndRender),
    bus.on('layer:updated', render),
    bus.on('layer:structure-changed', onCancelAndRender),
    bus.on('node:preview-updated', render),
    bus.on('history:applied', onCancelAndRender),
    bus.on('prototype:changed', render),
    bus.on('prototype:selection-changed', render),
    bus.on('workspace:layout-changed', render),
    bus.on('prototype:preview-state', onCancelAndRender),
  ];

  render();

  function destroy() {
    cancelPendingDragMove();
    cancelDrag();
    hoveredFrameId = null;
    hoveredInteractionId = null;
    svgEl.removeEventListener('pointerover', onSvgPointerOver);
    svgEl.removeEventListener('pointerout', onSvgPointerOut);
    svgEl.removeEventListener('pointerdown', onSvgPointerDown);
    svgEl.removeEventListener('lostpointercapture', onLostPointerCapture);
    viewportEl?.removeEventListener?.('pointermove', onViewportPointerMove);
    viewportEl?.removeEventListener?.('pointerleave', onViewportPointerLeave);
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('blur', onWindowBlur);
    if (typeof unsubCamera === 'function') unsubCamera();
    for (const unsub of unsubscribers) {
      if (typeof unsub === 'function') unsub();
    }
  }

  return {
    render,
    cancelDrag,
    isDragging: () => Boolean(dragSession),
    destroy,
  };
}
