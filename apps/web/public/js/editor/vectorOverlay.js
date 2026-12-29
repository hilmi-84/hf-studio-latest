const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

function rotatePointAround(point, center, rotationDeg) {
  if (!rotationDeg) return point;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function nodeLocalToDocPoint(node, localPt) {
  const pos = node.position || { x: 0, y: 0 };
  const size = node.size || { width: 0, height: 0 };
  const center = { x: pos.x + size.width / 2, y: pos.y + size.height / 2 };
  const unrotated = { x: pos.x + localPt.x, y: pos.y + localPt.y };
  return rotatePointAround(unrotated, center, node.rotation || 0);
}

export function docToNodeLocalPoint(node, docPt) {
  const pos = node.position || { x: 0, y: 0 };
  const size = node.size || { width: 0, height: 0 };
  const center = { x: pos.x + size.width / 2, y: pos.y + size.height / 2 };
  const unrotated = rotatePointAround(docPt, center, -(node.rotation || 0));
  return {
    x: unrotated.x - pos.x,
    y: unrotated.y - pos.y,
  };
}

function isDistinctHandle(anchor, handle) {
  return Boolean(
    handle
    && Number.isFinite(handle.x)
    && Number.isFinite(handle.y)
    && Math.hypot(handle.x - anchor.x, handle.y - anchor.y) > 0.01,
  );
}

function setAttrsIfChanged(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    const str = String(v);
    if (el.getAttribute?.(k) !== str) {
      el.setAttribute(k, str);
    }
  }
}

function createKeyedPool(svgEl) {
  const map = new Map();
  let order = [];
  let used = new Set();

  return {
    begin() {
      used = new Set();
      order = [];
    },
    put(key, tag, attrs) {
      used.add(key);
      let entry = map.get(key);
      if (!entry || entry.tag !== tag) {
        const el = createSvgEl(tag, attrs);
        entry = { key, tag, el };
        map.set(key, entry);
      } else {
        setAttrsIfChanged(entry.el, attrs);
      }
      order.push(entry);
      return entry.el;
    },
    commit() {
      if (!svgEl) return;
      let removedAny = false;
      for (const [key, entry] of map.entries()) {
        if (!used.has(key)) {
          map.delete(key);
          if (typeof entry.el.remove === 'function') {
            entry.el.remove();
          } else if (typeof svgEl.removeChild === 'function') {
            svgEl.removeChild(entry.el);
          } else {
            removedAny = true;
          }
        }
      }
      if (order.length === 0) {
        if (svgEl.children?.length > 0) svgEl.replaceChildren();
        return;
      }
      const curChildren = svgEl.children;
      let needsReorder = removedAny || !curChildren || curChildren.length !== order.length;
      if (!needsReorder) {
        for (let i = 0; i < order.length; i += 1) {
          if (curChildren[i] !== order[i].el) {
            needsReorder = true;
            break;
          }
        }
      }
      if (needsReorder) {
        const nodes = order.map((entry) => entry.el);
        if (typeof svgEl.replaceChildren === 'function') {
          svgEl.replaceChildren(...nodes);
        } else {
          for (const node of nodes) svgEl.appendChild(node);
        }
      }
    },
    clear() {
      if (map.size === 0 && (!svgEl?.children || svgEl.children.length === 0)) return;
      map.clear();
      order = [];
      used.clear();
      svgEl?.replaceChildren?.();
    },
  };
}

/**
 * Renders Bézier handle stems and knobs into the keyed SVG pool.
 */
function renderHandlePair(pool, keyPrefix, canvasEngine, toDoc, segment, metaAttrs, isActiveAnchor) {
  const anchor = { x: segment.x, y: segment.y };
  const anchorVp = canvasEngine.documentToViewport(toDoc(anchor));

  if (isDistinctHandle(anchor, segment.handleIn)) {
    const inVp = canvasEngine.documentToViewport(toDoc(segment.handleIn));
    pool.put(`${keyPrefix}:in-stem`, 'line', {
      x1: anchorVp.x,
      y1: anchorVp.y,
      x2: inVp.x,
      y2: inVp.y,
      class: 'vec-handle-stem',
    });
    pool.put(`${keyPrefix}:in-knob`, 'circle', {
      cx: inVp.x,
      cy: inVp.y,
      r: 4,
      class: `vec-handle-knob${isActiveAnchor ? ' is-active' : ''}`,
      ...metaAttrs,
      'data-vec-handle': 'handleIn',
    });
  }

  if (isDistinctHandle(anchor, segment.handleOut)) {
    const outVp = canvasEngine.documentToViewport(toDoc(segment.handleOut));
    pool.put(`${keyPrefix}:out-stem`, 'line', {
      x1: anchorVp.x,
      y1: anchorVp.y,
      x2: outVp.x,
      y2: outVp.y,
      class: 'vec-handle-stem',
    });
    pool.put(`${keyPrefix}:out-knob`, 'circle', {
      cx: outVp.x,
      cy: outVp.y,
      r: 4,
      class: `vec-handle-knob${isActiveAnchor ? ' is-active' : ''}`,
      ...metaAttrs,
      'data-vec-handle': 'handleOut',
    });
  }
}

/**
 * SVG overlay controller for:
 * - Active Pen tool anchor/handle preview & close-path snap ring
 * - Vector path editing mode (anchors, Bézier handles, active selection)
 * - On-canvas Linear/Radial gradient handles for single-selected nodes
 */
export function createVectorOverlay({
  svgEl,
  state,
  canvasEngine,
  selectionEngine,
  getPenOverlayState = null,
}) {
  const pool = createKeyedPool(svgEl);
  let lastViewBox = '';

  function clear() {
    pool.clear();
  }

  function renderPenDraft(overlay) {
    if (!overlay || !Array.isArray(overlay.segments) || overlay.segments.length === 0) return;
    const toDoc = (pt) => pt;

    for (let i = 0; i < overlay.segments.length; i += 1) {
      const seg = overlay.segments[i];
      const isLast = i === overlay.segments.length - 1;
      renderHandlePair(pool, `pen:${i}`, canvasEngine, toDoc, seg, {}, isLast);
    }

    for (let i = 0; i < overlay.segments.length; i += 1) {
      const seg = overlay.segments[i];
      const vp = canvasEngine.documentToViewport({ x: seg.x, y: seg.y });
      const isFirst = i === 0;
      const isSnapClose = Boolean(isFirst && overlay.snapClose);

      if (isSnapClose) {
        pool.put('pen:snap-close', 'circle', {
          cx: vp.x,
          cy: vp.y,
          r: 9,
          class: 'vec-close-snap-ring',
        });
      }

      pool.put(`pen:${i}:anchor`, 'circle', {
        cx: vp.x,
        cy: vp.y,
        r: isSnapClose ? 5 : 4,
        class: `vec-anchor-node is-pen-draft${isFirst ? ' is-origin' : ''}`,
      });
    }
  }

  function renderVectorEditor(node) {
    const vectorPath = node?.vectorPath;
    if (!vectorPath || !Array.isArray(vectorPath.contours)) return;
    const toDoc = (localPt) => nodeLocalToDocPoint(node, localPt);
    const activeSel = state.selectedAnchor;

    for (let ci = 0; ci < vectorPath.contours.length; ci += 1) {
      const contour = vectorPath.contours[ci];
      const segs = contour.segments || [];
      for (let si = 0; si < segs.length; si += 1) {
        const seg = segs[si];
        const isActive = Boolean(activeSel && activeSel.contourIndex === ci && activeSel.segmentIndex === si);
        renderHandlePair(
          pool,
          `vec:${node.id}:${ci}:${si}`,
          canvasEngine,
          toDoc,
          seg,
          {
            'data-vec-contour': ci,
            'data-vec-segment': si,
          },
          isActive,
        );
      }

      for (let si = 0; si < segs.length; si += 1) {
        const seg = segs[si];
        const vp = canvasEngine.documentToViewport(toDoc({ x: seg.x, y: seg.y }));
        const isActive = Boolean(activeSel && activeSel.contourIndex === ci && activeSel.segmentIndex === si);
        const pointType = seg.pointType || 'CORNER';
        const attrs = {
          class: `vec-anchor-node${isActive ? ' is-selected' : ''}${pointType === 'CORNER' ? ' is-corner' : ''}`,
          'data-vec-anchor': 'true',
          'data-vec-contour': ci,
          'data-vec-segment': si,
          'data-point-type': pointType,
        };

        if (pointType === 'CORNER') {
          const half = isActive ? 5 : 4;
          pool.put(`vec:${node.id}:${ci}:${si}:anchor`, 'rect', {
            x: vp.x - half,
            y: vp.y - half,
            width: half * 2,
            height: half * 2,
            ...attrs,
          });
        } else {
          pool.put(`vec:${node.id}:${ci}:${si}:anchor`, 'circle', {
            cx: vp.x,
            cy: vp.y,
            r: isActive ? 5.5 : 4.5,
            ...attrs,
          });
        }
      }
    }
  }

  function renderGradientHandles(node) {
    if (!node || !Array.isArray(node.fills) || node.fills.length === 0) return;
    const fill = node.fills.find((f) => f && f.visible !== false);
    if (!fill) return;
    const size = node.size || { width: 0, height: 0 };
    if (size.width <= 0 || size.height <= 0) return;

    if (fill.type === 'GRADIENT_LINEAR') {
      const startPt = fill.start || { x: 0, y: 0.5 };
      const endPt = fill.end || { x: 1, y: 0.5 };
      const startVp = canvasEngine.documentToViewport(
        nodeLocalToDocPoint(node, { x: startPt.x * size.width, y: startPt.y * size.height }),
      );
      const endVp = canvasEngine.documentToViewport(
        nodeLocalToDocPoint(node, { x: endPt.x * size.width, y: endPt.y * size.height }),
      );

      pool.put(`grad:${node.id}:line`, 'line', {
        x1: startVp.x,
        y1: startVp.y,
        x2: endVp.x,
        y2: endVp.y,
        class: 'grad-handle-line',
      });
      pool.put(`grad:${node.id}:start`, 'circle', {
        cx: startVp.x,
        cy: startVp.y,
        r: 5.5,
        fill: fill.stops?.[0]?.color || '#0D99FF',
        class: 'grad-handle-knob',
        'data-grad-handle': 'start',
        'data-grad-node': node.id,
      });
      pool.put(`grad:${node.id}:end`, 'circle', {
        cx: endVp.x,
        cy: endVp.y,
        r: 5.5,
        fill: fill.stops?.[fill.stops.length - 1]?.color || '#FFFFFF',
        class: 'grad-handle-knob',
        'data-grad-handle': 'end',
        'data-grad-node': node.id,
      });
    } else if (fill.type === 'GRADIENT_RADIAL') {
      const center = fill.center || { x: 0.5, y: 0.5 };
      const radius = Number.isFinite(fill.radius) ? fill.radius : 0.5;
      const baseDim = Math.max(size.width, size.height, 1);
      const centerVp = canvasEngine.documentToViewport(
        nodeLocalToDocPoint(node, { x: center.x * size.width, y: center.y * size.height }),
      );
      const edgeVp = canvasEngine.documentToViewport(
        nodeLocalToDocPoint(node, {
          x: center.x * size.width + radius * baseDim,
          y: center.y * size.height,
        }),
      );

      pool.put(`grad:${node.id}:rline`, 'line', {
        x1: centerVp.x,
        y1: centerVp.y,
        x2: edgeVp.x,
        y2: edgeVp.y,
        class: 'grad-handle-line',
      });
      pool.put(`grad:${node.id}:center`, 'circle', {
        cx: centerVp.x,
        cy: centerVp.y,
        r: 5.5,
        fill: fill.stops?.[0]?.color || '#0D99FF',
        class: 'grad-handle-knob',
        'data-grad-handle': 'center',
        'data-grad-node': node.id,
      });
      pool.put(`grad:${node.id}:radius`, 'circle', {
        cx: edgeVp.x,
        cy: edgeVp.y,
        r: 5,
        fill: fill.stops?.[fill.stops.length - 1]?.color || '#FFFFFF',
        class: 'grad-handle-knob is-radius',
        'data-grad-handle': 'radius',
        'data-grad-node': node.id,
      });
    }
  }

  function resolveNodeRO(nodeId) {
    if (!nodeId || !state?.engine) return null;
    return typeof state.engine.getReadonlyNode === 'function'
      ? state.engine.getReadonlyNode(nodeId)
      : state.engine.getNode(nodeId);
  }

  function sync() {
    if (!svgEl) return;

    const vp = canvasEngine.getViewport();
    if (vp && vp.width > 0 && vp.height > 0) {
      const vb = `0 0 ${vp.width} ${vp.height}`;
      if (vb !== lastViewBox) {
        svgEl.setAttribute('viewBox', vb);
        lastViewBox = vb;
      }
    }

    pool.begin();

    if (state.activeTool === 'pen' && typeof getPenOverlayState === 'function') {
      renderPenDraft(getPenOverlayState());
      pool.commit();
      return;
    }

    if (state.editingVectorNodeId) {
      const node = resolveNodeRO(state.editingVectorNodeId);
      if (node && node.type === 'VECTOR' && node.vectorPath) {
        renderVectorEditor(node);
        pool.commit();
        return;
      }
      state.editingVectorNodeId = null;
      state.selectedAnchor = null;
    }

    if (selectionEngine && selectionEngine.getCount() === 1) {
      const primary = selectionEngine.getPrimarySelectedNode();
      if (primary && !primary.locked) {
        renderGradientHandles(primary);
      }
    }

    pool.commit();
  }

  return { sync, clear };
}
