import { applyFrameClip, applyNodeMaskClip } from './clipping.js';
import { SUPPORTED_NODE_TYPES } from './constants.js';
import {
  renderComponentShape,
  renderEllipseShape,
  renderFrameShape,
  renderGroupShape,
  renderLineShape,
  renderRectangleShape,
  renderSectionShape,
  renderTextNode,
  renderUnsupportedNodeFallback,
  renderVectorShape,
} from './shapeRenderer.js';
import { resolveNodeOpacity } from './styleResolver.js';
import { degToRad } from './utils.js';
import { buildSiblingMaskRuns, isMaskNode } from '../../graphics-engine/src/index.js';

const expandedTreeCache = new WeakMap();
const branchBoundsCache = new WeakMap();
const nodeBoundsCache = new WeakMap();

export function computeNodeVisualBounds(node) {
  if (!node || typeof node !== 'object') return null;
  if (Object.isFrozen(node)) {
    const cached = nodeBoundsCache.get(node);
    if (cached) return cached;
  }

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));

  let maxStroke = 0;
  if (Array.isArray(node.strokes)) {
    for (let i = 0; i < node.strokes.length; i += 1) {
      const s = node.strokes[i];
      if (!s || s.visible === false) continue;
      const sw = Math.max(0, Number(s.width ?? 0));
      if (sw > maxStroke) maxStroke = sw;
    }
  }

  const isArrow = node.type === SUPPORTED_NODE_TYPES.LINE
    && (node.metadata?.variant === 'arrow' || node.metadata?.endCap === 'ARROW');
  const arrowPad = isArrow ? Math.max(10, maxStroke * 5) : 0;

  let effectPad = 0;
  const effects = node.effects || node.metadata?.effects;
  if (Array.isArray(effects)) {
    for (let i = 0; i < effects.length; i += 1) {
      const eff = effects[i];
      if (!eff || eff.visible === false) continue;
      const radius = Math.max(0, Number(eff.radius ?? eff.blur ?? 0));
      const spread = Math.max(0, Number(eff.spread ?? 0));
      const offX = Math.abs(Number(eff.offset?.x ?? eff.offsetX ?? 0));
      const offY = Math.abs(Number(eff.offset?.y ?? eff.offsetY ?? 0));
      const pad = radius + spread + Math.max(offX, offY);
      if (pad > effectPad) effectPad = pad;
    }
  }

  let minX = x;
  let minY = y;
  let maxX = x + w;
  let maxY = y + h;

  if (node.type === SUPPORTED_NODE_TYPES.VECTOR && Array.isArray(node.vectorPath?.contours)) {
    for (const contour of node.vectorPath.contours) {
      const segs = contour?.segments;
      if (!Array.isArray(segs)) continue;
      for (let i = 0; i < segs.length; i += 1) {
        const seg = segs[i];
        if (!seg) continue;
        if (seg.point) {
          const px = x + Number(seg.point.x ?? 0);
          const py = y + Number(seg.point.y ?? 0);
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
        if (seg.handleIn) {
          const px = x + Number(seg.handleIn.x ?? 0);
          const py = y + Number(seg.handleIn.y ?? 0);
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
        if (seg.handleOut) {
          const px = x + Number(seg.handleOut.x ?? 0);
          const py = y + Number(seg.handleOut.y ?? 0);
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      }
    }
  }

  if (node.type === SUPPORTED_NODE_TYPES.LINE) {
    if (Array.isArray(node.metadata?.normalizedPoints)) {
      for (const pt of node.metadata.normalizedPoints) {
        const px = x + Number(pt?.x ?? 0) * w;
        const py = y + Number(pt?.y ?? 0) * h;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    } else if (Array.isArray(node.metadata?.points)) {
      for (const pt of node.metadata.points) {
        const px = x + Number(pt?.x ?? 0);
        const py = y + Number(pt?.y ?? 0);
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  // Account for centered label bleed on very narrow shapes or frame outline
  const bleed = Math.max(2, maxStroke + arrowPad + effectPad);
  minX -= bleed;
  minY -= bleed;
  maxX += bleed;
  maxY += bleed;

  const rotation = Number(node.rotation ?? 0);
  if (rotation !== 0 && Number.isFinite(rotation)) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rad = degToRad(rotation);
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const halfW = Math.max(maxX - cx, cx - minX);
    const halfH = Math.max(maxY - cy, cy - minY);
    const rotHalfW = halfW * cos + halfH * sin;
    const rotHalfH = halfW * sin + halfH * cos;
    minX = cx - rotHalfW;
    maxX = cx + rotHalfW;
    minY = cy - rotHalfH;
    maxY = cy + rotHalfH;
  }

  const bounds = { minX, minY, maxX, maxY };
  if (Object.isFrozen(node)) {
    nodeBoundsCache.set(node, bounds);
  }
  return bounds;
}

export function getBranchVisualBounds(branch) {
  if (!branch?.node || branch.node.visible === false) return null;
  const frozen = Object.isFrozen(branch);
  if (frozen) {
    const cached = branchBoundsCache.get(branch);
    if (cached !== undefined) return cached;
  }

  const node = branch.node;
  const selfBounds = computeNodeVisualBounds(node);
  if (!selfBounds) return null;

  const children = Array.isArray(branch.children) ? branch.children : [];
  const clipsContent = (
    node.type === SUPPORTED_NODE_TYPES.FRAME
    || node.type === SUPPORTED_NODE_TYPES.COMPONENT
    || node.type === SUPPORTED_NODE_TYPES.INSTANCE
  ) && Boolean(node.metadata?.clipContent);

  let minX = selfBounds.minX;
  let minY = selfBounds.minY;
  let maxX = selfBounds.maxX;
  let maxY = selfBounds.maxY;

  if (!clipsContent && children.length > 0) {
    for (let i = 0; i < children.length; i += 1) {
      const childBounds = getBranchVisualBounds(children[i]);
      if (!childBounds) continue;
      if (childBounds.minX < minX) minX = childBounds.minX;
      if (childBounds.minY < minY) minY = childBounds.minY;
      if (childBounds.maxX > maxX) maxX = childBounds.maxX;
      if (childBounds.maxY > maxY) maxY = childBounds.maxY;
    }
  }

  const result = { minX, minY, maxX, maxY };
  if (frozen) {
    branchBoundsCache.set(branch, result);
  }
  return result;
}

function boundsIntersect(a, b) {
  if (!a || !b) return true;
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

function expandBranchList(branches, resolveInstFn) {
  if (!Array.isArray(branches) || branches.length === 0) return branches;
  let changed = false;
  const next = new Array(branches.length);

  for (let i = 0; i < branches.length; i += 1) {
    const branch = branches[i];
    const node = branch?.node;
    if (!node) {
      next[i] = branch;
      continue;
    }

    if (node.type === SUPPORTED_NODE_TYPES.INSTANCE && !node.isVirtual) {
      const resolved = resolveInstFn(node.id);
      if (resolved) {
        changed = true;
        next[i] = {
          ...branch,
          node: resolved.node,
          children: resolved.children || [],
          missingComponent: Boolean(resolved.missingComponent),
          cycleDetected: Boolean(resolved.cycleDetected),
          hasChildren: Array.isArray(resolved.children) && resolved.children.length > 0,
        };
        continue;
      }
    }

    const rawChildren = Array.isArray(branch.children) ? branch.children : [];
    if (rawChildren.length > 0) {
      const expandedChildren = expandBranchList(rawChildren, resolveInstFn);
      if (expandedChildren !== rawChildren) {
        changed = true;
        next[i] = {
          ...branch,
          children: expandedChildren,
        };
        continue;
      }
    }

    next[i] = branch;
  }

  return changed ? next : branches;
}

/**
 * Expand any non-virtual INSTANCE nodes inside a page tree using `documentEngine.resolveInstanceTreeReadonly`
 * (or `resolveInstanceTree`), preserving DEC-010 sibling ordering and never mutating the underlying Document Engine store.
 * @param {Array<object>} branches
 * @param {Record<string, any> | null | undefined} documentEngine
 * @returns {Array<object>}
 */
export function expandTreeInstances(branches, documentEngine) {
  if (!Array.isArray(branches) || branches.length === 0) return [];
  const resolveInstFn = typeof documentEngine?.resolveInstanceTreeReadonly === 'function'
    ? documentEngine.resolveInstanceTreeReadonly
    : typeof documentEngine?.resolveInstanceTree === 'function'
      ? documentEngine.resolveInstanceTree
      : null;
  if (!resolveInstFn) {
    return branches;
  }

  const docId = branches[0]?.node?.documentId || null;
  const compDefRev = docId && typeof documentEngine.getComponentDefRevision === 'function'
    ? documentEngine.getComponentDefRevision(docId)
    : null;

  if (compDefRev !== null && Object.isFrozen(branches)) {
    let byTree = expandedTreeCache.get(documentEngine);
    if (!byTree) {
      byTree = new WeakMap();
      expandedTreeCache.set(documentEngine, byTree);
    }
    const cached = byTree.get(branches);
    if (cached && cached.compDefRev === compDefRev) {
      return cached.expanded;
    }
    const expanded = expandBranchList(branches, resolveInstFn);
    byTree.set(branches, { compDefRev, expanded });
    return expanded;
  }

  return expandBranchList(branches, resolveInstFn);
}

function renderNodeGeometry(ctx, node, options = {}) {
  switch (node.type) {
    case SUPPORTED_NODE_TYPES.FRAME:
      renderFrameShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.COMPONENT:
    case SUPPORTED_NODE_TYPES.INSTANCE:
      renderComponentShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.SECTION:
      renderSectionShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.GROUP:
      renderGroupShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.RECTANGLE:
      renderRectangleShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.ELLIPSE:
      renderEllipseShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.LINE:
      renderLineShape(ctx, node, options);
      break;
    case SUPPORTED_NODE_TYPES.TEXT:
      if (options.editingTextNodeId && options.editingTextNodeId === node.id) {
        return;
      }
      renderTextNode(ctx, node);
      break;
    case SUPPORTED_NODE_TYPES.VECTOR:
      renderVectorShape(ctx, node, options);
      break;
    default:
      renderUnsupportedNodeFallback(ctx, node);
      break;
  }
}

function applyNodeRotation(ctx, node, direction = 1) {
  const rotation = Number(node?.rotation ?? 0);
  if (rotation === 0 || !Number.isFinite(rotation)) return false;

  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const cx = x + w / 2;
  const cy = y + h / 2;

  ctx.translate(cx, cy);
  ctx.rotate(degToRad(rotation * direction));
  ctx.translate(-cx, -cy);
  return true;
}

/**
 * Render an ordered sibling branch list (`index 0` = frontmost / rendered LAST per DEC-010 revised),
 * applying real mask clipping scopes whenever a sibling carries `metadata.isMask === true`.
 * Zero rendering leakage occurs outside the active mask path.
 */
export function renderSiblingBranchesWithMasks(ctx, branches, options = {}) {
  if (!Array.isArray(branches) || branches.length === 0) return;

  const cullBounds = options.cullBounds || null;
  const hasAnyMask = branches.some((b) => isMaskNode(b?.node));
  if (!hasAnyMask) {
    for (let i = branches.length - 1; i >= 0; i -= 1) {
      const sibling = branches[i];
      if (cullBounds && !boundsIntersect(getBranchVisualBounds(sibling), cullBounds)) {
        continue;
      }
      renderNodeBranch(ctx, sibling, options);
    }
    return;
  }

  const runs = buildSiblingMaskRuns(branches);
  for (const run of runs) {
    const maskBranch = run.maskBranch;
    const maskNode = maskBranch?.node || null;

    if (!maskNode) {
      for (const childBranch of run.branches) {
        if (cullBounds && !boundsIntersect(getBranchVisualBounds(childBranch), cullBounds)) {
          continue;
        }
        renderNodeBranch(ctx, childBranch, options);
      }
      continue;
    }

    // Hidden mask hides both itself and masked content cleanly (strict zero leakage).
    if (maskNode.visible === false || resolveNodeOpacity(maskNode) <= 0) {
      continue;
    }

    // If the mask branch itself is completely outside the viewport, nothing inside the clipped mask run is visible.
    if (cullBounds && !boundsIntersect(getBranchVisualBounds(maskBranch), cullBounds)) {
      continue;
    }

    // Render mask node's own background/stroke behind its masked content if visible.
    renderNodeBranch(ctx, maskBranch, options);

    if (run.branches.length === 0) continue;

    ctx.save();
    try {
      const rotated = applyNodeRotation(ctx, maskNode, 1);
      applyNodeMaskClip(ctx, maskNode);
      if (rotated) {
        applyNodeRotation(ctx, maskNode, -1);
      }
      const maskOpacity = resolveNodeOpacity(maskNode);
      if (maskOpacity < 1) {
        ctx.globalAlpha *= maskOpacity;
      }
      for (const maskedBranch of run.branches) {
        if (cullBounds && !boundsIntersect(getBranchVisualBounds(maskedBranch), cullBounds)) {
          continue;
        }
        renderNodeBranch(ctx, maskedBranch, options);
      }
    } finally {
      ctx.restore();
    }
  }
}

/**
 * Recursively render a node branch (`{ node, children }`) with balanced save/restore,
 * opacity, center-pivot degree rotation, frame clipping, masking, and isolated error handling.
 */
export function renderNodeBranch(ctx, branch, options = {}) {
  let effectiveBranch = branch;
  let node = branch?.node;
  if (!node || node.visible === false) return;

  // Lazy expansion if caller passed an unexpanded branch directly with documentEngine
  const resolveInstFn = typeof options.documentEngine?.resolveInstanceTreeReadonly === 'function'
    ? options.documentEngine.resolveInstanceTreeReadonly
    : typeof options.documentEngine?.resolveInstanceTree === 'function'
      ? options.documentEngine.resolveInstanceTree
      : null;
  if (
    node.type === SUPPORTED_NODE_TYPES.INSTANCE &&
    !node.isVirtual &&
    (!Array.isArray(branch.children) || branch.children.length === 0) &&
    resolveInstFn
  ) {
    const resolved = resolveInstFn(node.id);
    if (resolved) {
      effectiveBranch = {
        ...branch,
        node: resolved.node,
        children: resolved.children || [],
        missingComponent: Boolean(resolved.missingComponent),
        cycleDetected: Boolean(resolved.cycleDetected),
      };
      node = resolved.node;
    }
  }

  if (!node || node.visible === false) return;

  const opacity = resolveNodeOpacity(node);
  if (opacity <= 0) return;

  const cullBounds = options.cullBounds || null;
  if (cullBounds && !boundsIntersect(getBranchVisualBounds(effectiveBranch), cullBounds)) {
    return;
  }

  if (options.stats) {
    options.stats.renderedNodes += 1;
  }

  const nodeOptions = effectiveBranch.missingComponent
    ? { ...options, missingComponent: true }
    : options;

  const selfVisible = !cullBounds || boundsIntersect(computeNodeVisualBounds(node), cullBounds);
  const children = Array.isArray(effectiveBranch.children) ? effectiveBranch.children : [];

  ctx.save();
  try {
    if (opacity < 1) {
      ctx.globalAlpha *= opacity;
    }

    // 1. Render this node's own geometry with its own absolute rotation around its center.
    if (selfVisible) {
      ctx.save();
      try {
        applyNodeRotation(ctx, node, 1);
        renderNodeGeometry(ctx, node, nodeOptions);
      } finally {
        ctx.restore();
      }
    }

    // 2. Render children in absolute document coordinates, preserving rotated Frame/Component clip, mask scopes, & alpha.
    if (children.length > 0) {
      const clips = (
        node.type === SUPPORTED_NODE_TYPES.FRAME ||
        node.type === SUPPORTED_NODE_TYPES.COMPONENT ||
        node.type === SUPPORTED_NODE_TYPES.INSTANCE
      ) && Boolean(node.metadata?.clipContent);
      if (clips) {
        const rotated = applyNodeRotation(ctx, node, 1);
        applyFrameClip(ctx, node);
        if (rotated) {
          applyNodeRotation(ctx, node, -1);
        }
      }

      // HF Fig final stacking rule (DEC-010 revised) + Stage 13 masking scopes.
      renderSiblingBranchesWithMasks(ctx, children, options);
    }
  } catch (err) {
    if (options.stats) {
      options.stats.errors.push({
        nodeId: node.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
    if (typeof options.onError === 'function') {
      options.onError(err, node);
    }
    if (options.rethrowErrors) {
      throw err;
    }
  } finally {
    ctx.restore();
  }
}
