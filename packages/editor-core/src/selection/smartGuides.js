import { getNodeAABB, roundCoord } from './transformMath.js';

/**
 * Pure Smart Alignment Guides & Centered Item snapping engine for HF Frame.
 * Zero DOM, Canvas, or Express dependencies.
 *
 * Performance model:
 * - `collectAlignmentCandidates()` runs ONCE at the start of a drag/resize gesture,
 *   reading via `getReadonlyFlatNodeTree` / `getReadonlyNode` (zero cloning) and capping
 *   candidate count to the closest relevant siblings + parent container.
 * - `computeSmartGuides()` iterates only that flat numeric candidate array per pointer
 *   frame, guaranteeing sub-millisecond overhead even on 1,500+ node documents.
 */

export const DEFAULT_SNAP_THRESHOLD_PX = 6;
export const DEFAULT_MAX_GUIDE_CANDIDATES = 120;
const GUIDE_MATCH_EPSILON_PX = 0.75;
const SIBLING_GUIDE_OVERHANG_PX = 8;

const ANCHORS_X = [
  { key: 'left', get: (b) => b.minX, isCenter: false },
  { key: 'center', get: (b) => b.centerX, isCenter: true },
  { key: 'right', get: (b) => b.maxX, isCenter: false },
];

const ANCHORS_Y = [
  { key: 'top', get: (b) => b.minY, isCenter: false },
  { key: 'middle', get: (b) => b.centerY, isCenter: true },
  { key: 'bottom', get: (b) => b.maxY, isCenter: false },
];

function getReadonlyNodeSafe(documentEngine, nodeId) {
  if (!documentEngine || !nodeId) return null;
  if (typeof documentEngine.getReadonlyNode === 'function') {
    return documentEngine.getReadonlyNode(nodeId);
  }
  return documentEngine.getNode(nodeId);
}

function getSourcePriority(source) {
  if (source === 'parent') return 3;
  if (source === 'sibling') return 2;
  if (source === 'viewport') return 1;
  return 0;
}

function toCandidateRect(node, source, isParent = false) {
  const aabb = getNodeAABB(node);
  if (!aabb) return null;
  return {
    id: node.id,
    source,
    isParent,
    minX: aabb.minX,
    minY: aabb.minY,
    maxX: aabb.maxX,
    maxY: aabb.maxY,
    width: aabb.width,
    height: aabb.height,
    centerX: aabb.centerX,
    centerY: aabb.centerY,
  };
}

function rectDistanceSq(a, b) {
  const dx = (a.centerX ?? (a.x + a.width / 2)) - b.centerX;
  const dy = (a.centerY ?? (a.y + a.height / 2)) - b.centerY;
  return dx * dx + dy * dy;
}

/**
 * Determine the common direct parent ID of a set of selected node IDs (or `null` if mixed/root).
 */
export function resolveCommonParentId(documentEngine, selectedNodeIds) {
  if (!documentEngine || !Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return null;
  }
  let commonParent = undefined;
  for (const id of selectedNodeIds) {
    const node = getReadonlyNodeSafe(documentEngine, id);
    if (!node) continue;
    const pid = node.parentId ?? null;
    if (commonParent === undefined) {
      commonParent = pid;
    } else if (commonParent !== pid) {
      return null;
    }
  }
  return commonParent ?? null;
}

/**
 * Collect relevant alignment candidate rectangles once at gesture start.
 * Excludes all moving/resizing nodes and their descendants to prevent self-snapping.
 *
 * @param {Record<string, any>} documentEngine
 * @param {string} pageId
 * @param {string[]} excludedNodeIds
 * @param {{
 *   parentId?: string | null,
 *   activeBounds?: { x: number, y: number, width: number, height: number, centerX?: number, centerY?: number } | null,
 *   viewportDocRect?: { x: number, y: number, width: number, height: number } | null,
 *   zoom?: number,
 *   maxCandidates?: number,
 *   includeViewportCenter?: boolean,
 * }} [options]
 * @returns {Array<{
 *   id: string,
 *   source: 'parent'|'sibling'|'viewport',
 *   isParent: boolean,
 *   minX: number, minY: number, maxX: number, maxY: number,
 *   width: number, height: number, centerX: number, centerY: number
 * }>}
 */
export function collectAlignmentCandidates(documentEngine, pageId, excludedNodeIds = [], options = {}) {
  if (!documentEngine || !pageId) return [];

  const excluded = new Set(Array.isArray(excludedNodeIds) ? excludedNodeIds : []);
  const maxCandidates = Math.max(8, Number(options.maxCandidates) || DEFAULT_MAX_GUIDE_CANDIDATES);
  const safeZoom = Math.max(0.05, Number(options.zoom) || 1);
  const activeBounds = options.activeBounds || null;
  const vpRect = options.viewportDocRect || null;
  const pad = 240 / safeZoom;
  const searchArea = vpRect
    ? {
        minX: vpRect.x - pad,
        minY: vpRect.y - pad,
        maxX: vpRect.x + vpRect.width + pad,
        maxY: vpRect.y + vpRect.height + pad,
      }
    : null;

  const parentId = options.parentId !== undefined
    ? options.parentId
    : resolveCommonParentId(documentEngine, Array.from(excluded));

  const candidates = [];
  const addedIds = new Set();

  // 1. Parent container (highest priority for Frame/Component/Group centering & edge snaps)
  if (parentId && !excluded.has(parentId)) {
    const parentNode = getReadonlyNodeSafe(documentEngine, parentId);
    if (parentNode && parentNode.visible !== false) {
      const parentCand = toCandidateRect(parentNode, 'parent', true);
      if (parentCand) {
        candidates.push(parentCand);
        addedIds.add(parentNode.id);
      }
    }
  }

  // 2. Visible siblings & relevant page nodes (via readonly tree, skipping hidden subtrees & excluded branches)
  const rawTree = typeof documentEngine.getReadonlyNodeTree === 'function'
    ? documentEngine.getReadonlyNodeTree(pageId)
    : (typeof documentEngine.getNodeTree === 'function' ? documentEngine.getNodeTree(pageId) : []);

  // Build ancestor chain for parentId (O(depth)) so deeply nested frames (depth >= 3)
  // reliably locate their direct sibling scope without traversing unrelated subtrees.
  const parentAncestorIds = new Set();
  if (parentId) {
    let cursorId = parentId;
    let guard = 0;
    while (cursorId && guard < 64) {
      if (parentAncestorIds.has(cursorId)) break;
      parentAncestorIds.add(cursorId);
      const cursorNode = getReadonlyNodeSafe(documentEngine, cursorId);
      cursorId = cursorNode?.parentId ?? null;
      guard += 1;
    }
  }

  const siblingPool = [];
  const visit = (branches, curParentId, isInsideParentScope) => {
    if (!Array.isArray(branches)) return;
    for (let i = 0; i < branches.length; i += 1) {
      const branch = branches[i];
      const node = branch?.node;
      if (!node || node.visible === false) continue;
      if (excluded.has(node.id)) continue;

      const isDirectSibling = curParentId === (parentId ?? null);
      const shouldCollect = isDirectSibling || (!parentId && curParentId === null);

      if (shouldCollect && !addedIds.has(node.id)) {
        const cand = toCandidateRect(node, 'sibling', false);
        if (cand) {
          const inArea = !searchArea || (
            cand.maxX >= searchArea.minX
            && cand.minX <= searchArea.maxX
            && cand.maxY >= searchArea.minY
            && cand.minY <= searchArea.maxY
          );
          if (inArea) {
            cand._distSq = activeBounds ? rectDistanceSq(activeBounds, cand) : 0;
            siblingPool.push(cand);
            addedIds.add(node.id);
          }
        }
      }

      if (Array.isArray(branch.children) && branch.children.length > 0) {
        // When inside a parent frame, descend strictly along its ancestor chain and into its subtree.
        if (node.id === parentId) {
          visit(branch.children, node.id, true);
        } else if (parentId !== null && !isInsideParentScope && parentAncestorIds.has(node.id)) {
          visit(branch.children, node.id, false);
        }
      }
    }
  };

  visit(rawTree, null, parentId === null);

  if (siblingPool.length > maxCandidates) {
    siblingPool.sort((a, b) => a._distSq - b._distSq);
    siblingPool.length = maxCandidates;
  }

  for (let i = 0; i < siblingPool.length; i += 1) {
    const c = siblingPool[i];
    delete c._distSq;
    candidates.push(c);
  }

  // 3. Canvas viewport / working area center reference (always useful for centering root items)
  if (options.includeViewportCenter !== false && vpRect && vpRect.width > 0 && vpRect.height > 0) {
    candidates.push({
      id: '__viewport_center__',
      source: 'viewport',
      isParent: false,
      minX: vpRect.x,
      minY: vpRect.y,
      maxX: vpRect.x + vpRect.width,
      maxY: vpRect.y + vpRect.height,
      width: vpRect.width,
      height: vpRect.height,
      centerX: vpRect.x + vpRect.width / 2,
      centerY: vpRect.y + vpRect.height / 2,
    });
  }

  return candidates;
}

function getCandidateAnchors(cand, anchors) {
  if (cand.source === 'viewport') {
    // Only snap to viewport CENTER, not arbitrary screen edges.
    return anchors.filter((a) => a.isCenter);
  }
  return anchors;
}

function pickBestAxisSnap(movingRect, candidates, anchors, thresholdDoc, allowedMovingKeys = null, safeZoom = 1) {
  let best = null;
  const tieEpsilon = Math.max(0.05, 0.1 / Math.max(0.05, safeZoom));

  for (let ci = 0; ci < candidates.length; ci += 1) {
    const cand = candidates[ci];
    const candAnchors = getCandidateAnchors(cand, anchors);
    const candPri = getSourcePriority(cand.source);
    const distSq = rectDistanceSq(movingRect, cand);

    for (let mi = 0; mi < anchors.length; mi += 1) {
      const mAnchor = anchors[mi];
      if (allowedMovingKeys && !allowedMovingKeys.includes(mAnchor.key)) continue;
      const mVal = mAnchor.get(movingRect);

      for (let ai = 0; ai < candAnchors.length; ai += 1) {
        const cAnchor = candAnchors[ai];
        const cVal = cAnchor.get(cand);
        const delta = cVal - mVal;
        const absDelta = Math.abs(delta);
        if (absDelta > thresholdDoc) continue;

        const isCenterMatch = mAnchor.isCenter && cAnchor.isCenter;
        let isBetter = false;
        if (!best) {
          isBetter = true;
        } else if (absDelta < best.absDelta - tieEpsilon) {
          isBetter = true;
        } else if (Math.abs(absDelta - best.absDelta) <= tieEpsilon) {
          if (isCenterMatch !== best.isCenterMatch) {
            isBetter = isCenterMatch;
          } else if (candPri !== best.candPri) {
            isBetter = candPri > best.candPri;
          } else if (Math.abs(distSq - best.distSq) > 1) {
            isBetter = distSq < best.distSq;
          } else if (String(cand.id) !== String(best.candidateId)) {
            isBetter = String(cand.id) < String(best.candidateId);
          }
        }
        if (isBetter) {
          best = {
            delta,
            absDelta,
            targetValue: cVal,
            matchType: mAnchor.key,
            candidateMatchType: cAnchor.key,
            source: cand.source,
            candidateId: cand.id,
            isCenterMatch,
            candPri,
            distSq,
          };
        }
      }
    }
  }

  return best;
}

function buildGuidesForAxis(axis, snappedRect, candidates, anchors, epsilonDoc, allowedMovingKeys = null, overhangDoc = 8) {
  const guides = [];
  const byKey = new Map();
  const flags = {
    centeredInParent: false,
    centeredInViewport: false,
    centeredWithSibling: false,
  };

  for (let ci = 0; ci < candidates.length; ci += 1) {
    const cand = candidates[ci];
    const candAnchors = getCandidateAnchors(cand, anchors);
    const candPri = getSourcePriority(cand.source);

    for (let mi = 0; mi < anchors.length; mi += 1) {
      const mAnchor = anchors[mi];
      if (allowedMovingKeys && !allowedMovingKeys.includes(mAnchor.key)) continue;
      const mVal = mAnchor.get(snappedRect);

      for (let ai = 0; ai < candAnchors.length; ai += 1) {
        const cAnchor = candAnchors[ai];
        const cVal = cAnchor.get(cand);
        if (Math.abs(cVal - mVal) > epsilonDoc) continue;

        const isCenter = mAnchor.isCenter && cAnchor.isCenter;
        const isViewportCenter = isCenter && cand.source === 'viewport';
        if (isCenter) {
          if (cand.source === 'parent') flags.centeredInParent = true;
          else if (cand.source === 'viewport') flags.centeredInViewport = true;
          else if (cand.source === 'sibling') flags.centeredWithSibling = true;
        }

        let from;
        let to;
        if (cand.source === 'parent' || cand.source === 'viewport') {
          // Span cleanly across the full parent frame/viewport AND include the moving object
          // so the line always crosses the actual alignment point even if dragged past an edge.
          from = axis === 'x'
            ? Math.min(cand.minY, snappedRect.minY)
            : Math.min(cand.minX, snappedRect.minX);
          to = axis === 'x'
            ? Math.max(cand.maxY, snappedRect.maxY)
            : Math.max(cand.maxX, snappedRect.maxX);
        } else {
          // Span the combined perpendicular range of moving object and reference sibling.
          const minPerp = axis === 'x'
            ? Math.min(snappedRect.minY, cand.minY)
            : Math.min(snappedRect.minX, cand.minX);
          const maxPerp = axis === 'x'
            ? Math.max(snappedRect.maxY, cand.maxY)
            : Math.max(snappedRect.maxX, cand.maxX);
          from = minPerp - overhangDoc;
          to = maxPerp + overhangDoc;
        }

        // Deduplicate strictly by axis + rounded coordinate so overlapping parent/sibling/viewport
        // or center/edge lines collapse cleanly into a single combined guide spanning all matches.
        const dedupeKey = `${axis}|${Math.round(cVal * 10)}`;
        const existing = byKey.get(dedupeKey);
        if (existing) {
          if (from < existing.from) existing.from = from;
          if (to > existing.to) existing.to = to;
          existing.matchCount += 1;
          if (isViewportCenter) {
            existing.isViewportCenter = true;
          }
          const existingPri = getSourcePriority(existing.source);
          if (
            (isCenter && !existing.isCenter)
            || (isCenter === existing.isCenter && candPri > existingPri)
            || (
              isCenter === existing.isCenter
              && candPri === existingPri
              && String(cand.id) < String(existing.candidateId)
            )
          ) {
            existing.source = cand.source;
            existing.candidateId = cand.id;
            existing.matchType = mAnchor.key;
            existing.isCenter = isCenter;
          }
          continue;
        }

        const entry = {
          axis,
          position: roundCoord(cVal),
          from: roundCoord(from),
          to: roundCoord(to),
          matchType: mAnchor.key,
          source: cand.source,
          candidateId: cand.id,
          isCenter,
          isViewportCenter,
          matchCount: 1,
        };
        byKey.set(dedupeKey, entry);
        guides.push(entry);
      }
    }
  }

  for (let i = 0; i < guides.length; i += 1) {
    guides[i].from = roundCoord(guides[i].from);
    guides[i].to = roundCoord(guides[i].to);
  }

  // Keep highest-signal guides first and cap count to prevent visual clutter.
  guides.sort((a, b) => {
    if (a.isCenter !== b.isCenter) return a.isCenter ? -1 : 1;
    const priDiff = getSourcePriority(b.source) - getSourcePriority(a.source);
    if (priDiff !== 0) return priDiff;
    return a.position - b.position;
  });
  const trimmed = guides.slice(0, 6);
  return { guides: trimmed, flags };
}

/**
 * Compute alignment snapping deltas and visual smart guide lines for a moving or resizing rectangle.
 *
 * @param {{ x: number, y: number, width: number, height: number }} rawBounds
 * @param {Array<object>} candidates
 * @param {{
 *   zoom?: number,
 *   thresholdPx?: number,
 *   enabled?: boolean,
 *   movingKeysX?: string[] | null,
 *   movingKeysY?: string[] | null,
 * }} [options]
 * @returns {{
 *   snapDx: number,
 *   snapDy: number,
 *   snappedX: boolean,
 *   snappedY: boolean,
 *   guides: Array<{
 *     axis: 'x'|'y',
 *     position: number,
 *     from: number,
 *     to: number,
 *     matchType: string,
 *     source: 'parent'|'sibling'|'viewport',
 *     candidateId: string,
 *     isCenter: boolean,
 *   }>,
 *   centeredInParentX: boolean,
 *   centeredInParentY: boolean,
 *   centeredInViewportX: boolean,
 *   centeredInViewportY: boolean,
 * }}
 */
export function computeSmartGuides(rawBounds, candidates, options = {}) {
  const empty = {
    snapDx: 0,
    snapDy: 0,
    snappedX: false,
    snappedY: false,
    guides: [],
    centeredInParentX: false,
    centeredInParentY: false,
    centeredInViewportX: false,
    centeredInViewportY: false,
  };

  if (options.enabled === false || !rawBounds || !Array.isArray(candidates) || candidates.length === 0) {
    return empty;
  }

  const safeZoom = Math.max(0.05, Number(options.zoom) || 1);
  const thresholdPx = Number.isFinite(options.thresholdPx) ? options.thresholdPx : DEFAULT_SNAP_THRESHOLD_PX;
  const thresholdDoc = Math.max(0.5, thresholdPx) / safeZoom;
  const epsilonDoc = GUIDE_MATCH_EPSILON_PX / safeZoom;
  const overhangDoc = SIBLING_GUIDE_OVERHANG_PX / safeZoom;

  const movingRect = {
    minX: Number(rawBounds.x) || 0,
    minY: Number(rawBounds.y) || 0,
    maxX: (Number(rawBounds.x) || 0) + Math.max(0, Number(rawBounds.width) || 0),
    maxY: (Number(rawBounds.y) || 0) + Math.max(0, Number(rawBounds.height) || 0),
    width: Math.max(0, Number(rawBounds.width) || 0),
    height: Math.max(0, Number(rawBounds.height) || 0),
    centerX: (Number(rawBounds.x) || 0) + Math.max(0, Number(rawBounds.width) || 0) / 2,
    centerY: (Number(rawBounds.y) || 0) + Math.max(0, Number(rawBounds.height) || 0) / 2,
  };

  const allowX = options.movingKeysX === undefined ? null : options.movingKeysX;
  const allowY = options.movingKeysY === undefined ? null : options.movingKeysY;

  const bestX = allowX !== null && allowX.length === 0
    ? null
    : pickBestAxisSnap(movingRect, candidates, ANCHORS_X, thresholdDoc, allowX, safeZoom);
  const bestY = allowY !== null && allowY.length === 0
    ? null
    : pickBestAxisSnap(movingRect, candidates, ANCHORS_Y, thresholdDoc, allowY, safeZoom);

  const snapDx = bestX ? roundCoord(bestX.delta) : 0;
  const snapDy = bestY ? roundCoord(bestY.delta) : 0;

  const snappedRect = {
    minX: movingRect.minX + snapDx,
    maxX: movingRect.maxX + snapDx,
    centerX: movingRect.centerX + snapDx,
    minY: movingRect.minY + snapDy,
    maxY: movingRect.maxY + snapDy,
    centerY: movingRect.centerY + snapDy,
    width: movingRect.width,
    height: movingRect.height,
  };

  const resX = allowX !== null && allowX.length === 0
    ? { guides: [], flags: { centeredInParent: false, centeredInViewport: false } }
    : buildGuidesForAxis('x', snappedRect, candidates, ANCHORS_X, epsilonDoc, allowX, overhangDoc);
  const resY = allowY !== null && allowY.length === 0
    ? { guides: [], flags: { centeredInParent: false, centeredInViewport: false } }
    : buildGuidesForAxis('y', snappedRect, candidates, ANCHORS_Y, epsilonDoc, allowY, overhangDoc);

  return {
    snapDx,
    snapDy,
    snappedX: Boolean(bestX),
    snappedY: Boolean(bestY),
    guides: [...resX.guides, ...resY.guides],
    centeredInParentX: resX.flags.centeredInParent,
    centeredInParentY: resY.flags.centeredInParent,
    centeredInViewportX: resX.flags.centeredInViewport,
    centeredInViewportY: resY.flags.centeredInViewport,
  };
}
