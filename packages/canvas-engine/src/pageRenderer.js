import { SUPPORTED_NODE_TYPES } from './constants.js';
import { getCanvasTransformMatrix } from './coordinateSystem.js';
import { expandTreeInstances, renderSiblingBranchesWithMasks } from './nodeRenderer.js';
import { getVisibleDocumentRect } from './viewport.js';

function formatFrameLabelDimension(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.round(num));
}

function getRootLabelAnchor(node) {
  const x = Number(node.position?.x ?? 0);
  const y = Number(node.position?.y ?? 0);
  const w = Math.max(0, Number(node.size?.width ?? 0));
  const h = Math.max(0, Number(node.size?.height ?? 0));
  const rot = Number(node.rotation ?? 0);
  if (!rot || !Number.isFinite(rot)) {
    return { x, y, w, h };
  }
  const rad = (rot * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rotW = w * cos + h * sin;
  const rotH = w * sin + h * cos;
  return {
    x: cx - rotW / 2,
    y: cy - rotH / 2,
    w: rotW,
    h: rotH,
  };
}

function drawRootFrameLabels(ctx, tree, camera, cullBounds, selectedNodeIds = null) {
  const safeZoom = Math.max(0.05, Number(camera?.zoom || 1));
  const fontSize = 11 / safeZoom;
  const yOffset = 8 / safeZoom;
  const labelHeightPad = 28 / safeZoom;
  const maxLabelSpan = 480 / safeZoom;
  const selectedSet = selectedNodeIds instanceof Set
    ? selectedNodeIds
    : Array.isArray(selectedNodeIds) && selectedNodeIds.length > 0
      ? new Set(selectedNodeIds)
      : null;

  ctx.save();
  try {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.font = `500 ${fontSize}px "DM Sans", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';

    for (let i = tree.length - 1; i >= 0; i -= 1) {
      const branch = tree[i];
      const node = branch?.node;
      if (
        !node
        || node.visible === false
        || (
          node.type !== SUPPORTED_NODE_TYPES.FRAME
          && node.type !== SUPPORTED_NODE_TYPES.SECTION
          && node.type !== SUPPORTED_NODE_TYPES.COMPONENT
          && node.type !== SUPPORTED_NODE_TYPES.INSTANCE
        )
      ) {
        continue;
      }

      // Avoid duplicating/overlapping label when HTML selection overlay owns the selected object's label.
      if (selectedSet && selectedSet.has(node.id)) {
        continue;
      }

      const anchor = getRootLabelAnchor(node);
      const wLabel = formatFrameLabelDimension(node.size?.width ?? 0);
      const hLabel = formatFrameLabelDimension(node.size?.height ?? 0);

      if (cullBounds) {
        const labelRight = anchor.x + Math.max(anchor.w, maxLabelSpan);
        const labelTop = anchor.y - yOffset - labelHeightPad;
        const labelBottom = anchor.y;
        if (
          labelRight < cullBounds.minX
          || anchor.x > cullBounds.maxX
          || labelBottom < cullBounds.minY
          || labelTop > cullBounds.maxY
        ) {
          continue;
        }
      }

      let label;
      if (node.type === SUPPORTED_NODE_TYPES.SECTION) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        label = node.name;
      } else if (node.type === SUPPORTED_NODE_TYPES.COMPONENT) {
        ctx.fillStyle = '#B78CFF';
        label = `❖ ${node.name} · ${wLabel} × ${hLabel}`;
      } else if (node.type === SUPPORTED_NODE_TYPES.INSTANCE) {
        ctx.fillStyle = 'rgba(183, 140, 255, 0.85)';
        label = `◇ ${node.name} · ${wLabel} × ${hLabel}`;
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        label = `${node.name} · ${wLabel} × ${hLabel}`;
      }
      ctx.fillText(label, anchor.x, anchor.y - yOffset);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Render the active page's hierarchical node tree in document coordinates.
 *
 * HF Fig final stacking-order rule (DEC-010 revised):
 *   - Document Engine & Layers panel order is the single source of truth (index 0 = top, last index = bottom).
 *   - Sibling traversal reverses ONLY at Canvas render time:
 *     index (length - 1) / bottommost layer renders FIRST (behind),
 *     index 0 / topmost layer renders LAST (visually in front).
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   page: Record<string, any> | null,
 *   tree: Array<any>,
 *   camera: { x: number, y: number, zoom: number },
 *   viewport: { width: number, height: number, dpr: number },
 *   showFrameLabels?: boolean,
 *   onError?: (err: Error, node: Record<string, any>) => void,
 *   rethrowErrors?: boolean
 * }} params
 */
export function renderPageTree(ctx, params) {
  const {
    tree,
    documentEngine = null,
    camera,
    viewport,
    showFrameLabels = true,
    selectedNodeIds = null,
    editingTextNodeId = null,
    imageProvider = null,
    onError,
    rethrowErrors,
  } = params;
  const stats = { renderedNodes: 0, errors: [] };
  if (!Array.isArray(tree) || tree.length === 0) return stats;

  const expandedTree = documentEngine ? expandTreeInstances(tree, documentEngine) : tree;
  const cullBounds = getVisibleDocumentRect(camera, viewport);

  ctx.save();
  try {
    const [a, b, c, d, e, f] = getCanvasTransformMatrix(camera, viewport);
    ctx.setTransform(a, b, c, d, e, f);

    // Bottommost layer (last index) renders first; topmost layer (index 0) renders last (visually in front).
    renderSiblingBranchesWithMasks(ctx, expandedTree, {
      documentEngine,
      editingTextNodeId,
      imageProvider,
      cullBounds,
      onError,
      rethrowErrors,
      stats,
    });

    if (showFrameLabels) {
      drawRootFrameLabels(ctx, expandedTree, camera, cullBounds, selectedNodeIds);
    }
  } finally {
    ctx.restore();
  }

  return stats;
}
