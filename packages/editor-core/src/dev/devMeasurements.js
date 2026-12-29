import { getNodeAABB, roundCoord } from '../selection/transformMath.js';
import { resolveNodeForDev } from './devInspectorModel.js';

const ALIGNMENT_EPSILON = 0.5;

function readNode(engine, nodeId) {
  const resolved = resolveNodeForDev(engine, nodeId);
  return resolved?.node || null;
}

function getSelectionRect(engine, selectedNodeIds) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const resolvedList = [];

  for (const id of selectedNodeIds) {
    const node = readNode(engine, id);
    if (!node) continue;
    const box = getNodeAABB(node);
    resolvedList.push({ node, box });
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.x + box.width > maxX) maxX = box.x + box.width;
    if (box.y + box.height > maxY) maxY = box.y + box.height;
  }

  if (resolvedList.length === 0 || !Number.isFinite(minX)) {
    return { rect: null, resolvedList: [] };
  }

  return {
    rect: {
      x: roundCoord(minX, 2),
      y: roundCoord(minY, 2),
      width: roundCoord(Math.max(0, maxX - minX), 2),
      height: roundCoord(Math.max(0, maxY - minY), 2),
      right: roundCoord(maxX, 2),
      bottom: roundCoord(maxY, 2),
      centerX: roundCoord((minX + maxX) / 2, 2),
      centerY: roundCoord((minY + maxY) / 2, 2),
    },
    resolvedList,
  };
}

function rangesOverlap(aMin, aMax, bMin, bMax) {
  return Math.min(aMax, bMax) - Math.max(aMin, bMin) > 0.5;
}

/**
 * Computes deterministic handoff measurements (selected box dimensions, parent inset distances,
 * nearest sibling edge gaps, and alignment relationships) from Document Engine geometry.
 * Designed to run on selection/geometry sync rather than inside animation loops.
 *
 * @param {object} engine
 * @param {string} pageId
 * @param {string[]} selectedNodeIds
 */
export function computeDevMeasurements(engine, pageId, selectedNodeIds = []) {
  if (!engine || !pageId || !Array.isArray(selectedNodeIds) || selectedNodeIds.length === 0) {
    return {
      hasSelection: false,
      selectionBounds: null,
      parentDistances: null,
      siblingDistances: [],
      alignments: [],
      guides: [],
    };
  }

  const page = typeof engine.getReadonlyPage === 'function'
    ? engine.getReadonlyPage(pageId)
    : engine.getPage(pageId);
  if (!page) {
    return {
      hasSelection: false,
      selectionBounds: null,
      parentDistances: null,
      siblingDistances: [],
      alignments: [],
      guides: [],
    };
  }

  const { rect, resolvedList } = getSelectionRect(engine, selectedNodeIds);
  if (!rect) {
    return {
      hasSelection: false,
      selectionBounds: null,
      parentDistances: null,
      siblingDistances: [],
      alignments: [],
      guides: [],
    };
  }

  const primaryNode = resolvedList[0].node;
  const commonParentId = resolvedList.every((item) => item.node.parentId === primaryNode.parentId)
    ? primaryNode.parentId
    : null;

  const guides = [];
  let parentDistances = null;
  const siblingIds = [];

  if (commonParentId) {
    const parentNode = readNode(engine, commonParentId);
    if (parentNode) {
      const pBox = getNodeAABB(parentNode);
      const left = roundCoord(rect.x - pBox.x, 2);
      const top = roundCoord(rect.y - pBox.y, 2);
      const right = roundCoord((pBox.x + pBox.width) - rect.right, 2);
      const bottom = roundCoord((pBox.y + pBox.height) - rect.bottom, 2);
      parentDistances = {
        parentId: parentNode.id,
        parentName: parentNode.name,
        left,
        top,
        right,
        bottom,
      };

      const cy = rect.centerY;
      const cx = rect.centerX;
      if (left >= 0) {
        guides.push({
          kind: 'parent-distance',
          axis: 'x',
          edge: 'left',
          distance: left,
          label: `${left}`,
          x1: pBox.x,
          y1: cy,
          x2: rect.x,
          y2: cy,
          labelX: (pBox.x + rect.x) / 2,
          labelY: cy,
        });
      }
      if (right >= 0) {
        guides.push({
          kind: 'parent-distance',
          axis: 'x',
          edge: 'right',
          distance: right,
          label: `${right}`,
          x1: rect.right,
          y1: cy,
          x2: pBox.x + pBox.width,
          y2: cy,
          labelX: (rect.right + pBox.x + pBox.width) / 2,
          labelY: cy,
        });
      }
      if (top >= 0) {
        guides.push({
          kind: 'parent-distance',
          axis: 'y',
          edge: 'top',
          distance: top,
          label: `${top}`,
          x1: cx,
          y1: pBox.y,
          x2: cx,
          y2: rect.y,
          labelX: cx,
          labelY: (pBox.y + rect.y) / 2,
        });
      }
      if (bottom >= 0) {
        guides.push({
          kind: 'parent-distance',
          axis: 'y',
          edge: 'bottom',
          distance: bottom,
          label: `${bottom}`,
          x1: cx,
          y1: rect.bottom,
          x2: cx,
          y2: pBox.y + pBox.height,
          labelX: cx,
          labelY: (rect.bottom + pBox.y + pBox.height) / 2,
        });
      }
      siblingIds.push(...(parentNode.childIds || []));
    }
  } else {
    siblingIds.push(...(page.rootNodeIds || []));
  }

  const selectedSet = new Set(selectedNodeIds);
  const siblings = [];
  for (const sid of siblingIds) {
    if (selectedSet.has(sid)) continue;
    const sib = readNode(engine, sid);
    if (!sib || sib.visible === false) continue;
    siblings.push({ node: sib, box: getNodeAABB(sib) });
  }

  // Nearest directional sibling gaps (overlapping orthogonal span preferred; fallback to nearest on axis)
  let nearestLeft = null;
  let nearestRight = null;
  let nearestTop = null;
  let nearestBottom = null;
  const alignments = [];

  for (const { node: sib, box } of siblings) {
    const sRight = box.x + box.width;
    const sBottom = box.y + box.height;
    const sCx = box.x + box.width / 2;
    const sCy = box.y + box.height / 2;

    if (rangesOverlap(rect.y, rect.bottom, box.y, sBottom)) {
      if (sRight <= rect.x + ALIGNMENT_EPSILON) {
        const dist = roundCoord(Math.max(0, rect.x - sRight), 2);
        if (!nearestLeft || dist < nearestLeft.distance) {
          const yMid = (Math.max(rect.y, box.y) + Math.min(rect.bottom, sBottom)) / 2;
          nearestLeft = {
            direction: 'left',
            targetId: sib.id,
            targetName: sib.name,
            distance: dist,
            x1: sRight,
            y1: yMid,
            x2: rect.x,
            y2: yMid,
          };
        }
      }
      if (box.x >= rect.right - ALIGNMENT_EPSILON) {
        const dist = roundCoord(Math.max(0, box.x - rect.right), 2);
        if (!nearestRight || dist < nearestRight.distance) {
          const yMid = (Math.max(rect.y, box.y) + Math.min(rect.bottom, sBottom)) / 2;
          nearestRight = {
            direction: 'right',
            targetId: sib.id,
            targetName: sib.name,
            distance: dist,
            x1: rect.right,
            y1: yMid,
            x2: box.x,
            y2: yMid,
          };
        }
      }
    }

    if (rangesOverlap(rect.x, rect.right, box.x, sRight)) {
      if (sBottom <= rect.y + ALIGNMENT_EPSILON) {
        const dist = roundCoord(Math.max(0, rect.y - sBottom), 2);
        if (!nearestTop || dist < nearestTop.distance) {
          const xMid = (Math.max(rect.x, box.x) + Math.min(rect.right, sRight)) / 2;
          nearestTop = {
            direction: 'top',
            targetId: sib.id,
            targetName: sib.name,
            distance: dist,
            x1: xMid,
            y1: sBottom,
            x2: xMid,
            y2: rect.y,
          };
        }
      }
      if (box.y >= rect.bottom - ALIGNMENT_EPSILON) {
        const dist = roundCoord(Math.max(0, box.y - rect.bottom), 2);
        if (!nearestBottom || dist < nearestBottom.distance) {
          const xMid = (Math.max(rect.x, box.x) + Math.min(rect.right, sRight)) / 2;
          nearestBottom = {
            direction: 'bottom',
            targetId: sib.id,
            targetName: sib.name,
            distance: dist,
            x1: xMid,
            y1: rect.bottom,
            x2: xMid,
            y2: box.y,
          };
        }
      }
    }

    // Alignment relationships with siblings
    if (Math.abs(rect.x - box.x) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'x', relation: 'left', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(box.x, 2) });
    }
    if (Math.abs(rect.centerX - sCx) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'x', relation: 'center', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(sCx, 2) });
    }
    if (Math.abs(rect.right - sRight) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'x', relation: 'right', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(sRight, 2) });
    }
    if (Math.abs(rect.y - box.y) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'y', relation: 'top', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(box.y, 2) });
    }
    if (Math.abs(rect.centerY - sCy) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'y', relation: 'middle', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(sCy, 2) });
    }
    if (Math.abs(rect.bottom - sBottom) <= ALIGNMENT_EPSILON) {
      alignments.push({ axis: 'y', relation: 'bottom', targetId: sib.id, targetName: sib.name, coordinate: roundCoord(sBottom, 2) });
    }
  }

  const siblingDistances = [nearestLeft, nearestRight, nearestTop, nearestBottom].filter(Boolean);
  for (const gap of siblingDistances) {
    guides.push({
      kind: 'sibling-gap',
      axis: gap.direction === 'left' || gap.direction === 'right' ? 'x' : 'y',
      edge: gap.direction,
      targetId: gap.targetId,
      targetName: gap.targetName,
      distance: gap.distance,
      label: `${gap.distance}`,
      x1: gap.x1,
      y1: gap.y1,
      x2: gap.x2,
      y2: gap.y2,
      labelX: (gap.x1 + gap.x2) / 2,
      labelY: (gap.y1 + gap.y2) / 2,
    });
  }

  return {
    hasSelection: true,
    selectionBounds: {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    },
    parentDistances,
    siblingDistances,
    alignments: alignments.slice(0, 12),
    guides,
  };
}
