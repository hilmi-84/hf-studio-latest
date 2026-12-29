import { DEFAULT_WORKSPACE_BACKGROUND, SUPPORTED_NODE_TYPES } from './constants.js';
import { getCanvasTransformMatrix } from './coordinateSystem.js';
import { renderGrid } from './gridRenderer.js';
import { renderNodeBranch } from './nodeRenderer.js';
import { renderPageTree } from './pageRenderer.js';

function renderDraftNodePreview(ctx, draftNode, camera, viewport, options = {}) {
  if (!draftNode) return;
  ctx.save();
  try {
    const [a, b, c, d, e, f] = getCanvasTransformMatrix(camera, viewport);
    ctx.setTransform(a, b, c, d, e, f);
    if (draftNode.type === SUPPORTED_NODE_TYPES.TEXT) {
      const x = Number(draftNode.position?.x ?? 0);
      const y = Number(draftNode.position?.y ?? 0);
      const w = Math.max(0, Number(draftNode.size?.width ?? 0));
      const h = Math.max(0, Number(draftNode.size?.height ?? 0));
      ctx.fillStyle = 'rgba(13, 153, 255, 0.08)';
      ctx.fillRect(x, y, w, h);
    } else {
      renderNodeBranch(ctx, { node: draftNode, children: [] }, { imageProvider: options.imageProvider });
    }

    // Subtle crisp blue outline so low-contrast draft shapes remain clearly visible during drag
    if (draftNode.type !== SUPPORTED_NODE_TYPES.LINE && draftNode.type !== SUPPORTED_NODE_TYPES.VECTOR) {
      const x = Number(draftNode.position?.x ?? 0);
      const y = Number(draftNode.position?.y ?? 0);
      const w = Math.max(0, Number(draftNode.size?.width ?? 0));
      const h = Math.max(0, Number(draftNode.size?.height ?? 0));
      ctx.strokeStyle = '#0D99FF';
      ctx.lineWidth = 1.5 / Math.max(0.05, camera.zoom);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeRect(x, y, w, h);
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Create a deterministic Canvas rendering pipeline reading directly from Document Engine.
 */
export function createRenderer() {
  /**
   * Execute one full render pass on the supplied CanvasRenderingContext2D.
   * @param {{
   *   ctx: CanvasRenderingContext2D,
   *   documentEngine: Record<string, any> | null,
   *   documentId: string | null,
   *   camera: { x: number, y: number, zoom: number },
   *   viewport: { width: number, height: number, dpr: number, pixelWidth: number, pixelHeight: number },
   *   grid?: Record<string, any>,
   *   draftNode?: Record<string, any> | null,
   *   showFrameLabels?: boolean,
   *   onError?: (err: Error, node?: Record<string, any>) => void,
   *   rethrowErrors?: boolean
   * }} params
   */
  function renderFrame(params) {
    const {
      ctx,
      documentEngine,
      documentId,
      camera,
      viewport,
      grid,
      draftNode = null,
      showFrameLabels = true,
      selectedNodeIds = null,
      editingTextNodeId = null,
      imageProvider = null,
      onError,
      rethrowErrors = false,
    } = params;

    if (!ctx) return null;

    const pixelW = Math.max(1, viewport.pixelWidth || Math.round(viewport.width * viewport.dpr) || 1);
    const pixelH = Math.max(1, viewport.pixelHeight || Math.round(viewport.height * viewport.dpr) || 1);

    // 1. Resolve active page and tree from Document Engine (read-only)
    const doc = documentEngine && documentId
      ? (typeof documentEngine.getReadonlyDocument === 'function'
          ? documentEngine.getReadonlyDocument(documentId)
          : documentEngine.getDocument(documentId))
      : null;
    const activePage = doc?.activePageId
      ? (typeof documentEngine.getReadonlyPage === 'function'
          ? documentEngine.getReadonlyPage(doc.activePageId)
          : documentEngine.getPage(doc.activePageId))
      : null;
    const tree = activePage
      ? (typeof documentEngine.getReadonlyNodeTree === 'function'
          ? documentEngine.getReadonlyNodeTree(activePage.id)
          : documentEngine.getNodeTree(activePage.id))
      : [];
    const bgColor = activePage?.backgroundColor || DEFAULT_WORKSPACE_BACKGROUND;

    // 2. Clear canvas & fill workspace / active page background in pixel coordinates
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pixelW, pixelH);
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, pixelW, pixelH);
    } finally {
      ctx.restore();
    }

    // 3. Render adaptive workspace grid
    renderGrid(ctx, camera, viewport, grid);

    // 4. Render active page hierarchy in document space
    const pageStats = renderPageTree(ctx, {
      page: activePage,
      tree,
      documentEngine,
      camera,
      viewport,
      showFrameLabels,
      selectedNodeIds,
      editingTextNodeId,
      imageProvider,
      onError,
      rethrowErrors,
    });

    // 5. Render transient live drawing preview (never mutates Document Engine)
    if (draftNode) {
      renderDraftNodePreview(ctx, draftNode, camera, viewport, { imageProvider });
    }

    return {
      documentId: doc?.id ?? null,
      pageId: activePage?.id ?? null,
      backgroundColor: bgColor,
      rootCount: tree.length,
      renderedNodes: pageStats.renderedNodes,
      hasDraftNode: Boolean(draftNode),
      errors: pageStats.errors,
    };
  }

  return { renderFrame };
}
