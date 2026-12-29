export function formatSlugSegment(title = 'Project') {
  const cleaned = String(title || 'Project')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'Project';
}

export function formatNodeIdParam(nodeId) {
  const raw = String(nodeId || '').trim();
  if (!raw) return '0-1';
  return raw.replace(/:/g, '-');
}

export function buildDesignUrlFromMeta(meta) {
  if (!meta?.urlId) return '';
  return `/share/frame/${encodeURIComponent(meta.urlId)}`;
}

export function buildProtoUrlFromMeta(
  meta,
  {
    nodeId = '',
    pageId = '',
    startingPointNodeId = '',
    scaling = 'min-zoom',
    contentScaling = 'fixed',
    showProtoSidebar = true,
  } = {},
) {
  if (!meta?.urlId) return '';
  const base = `/share/proto/${encodeURIComponent(meta.urlId)}`;
  const resolvedPage = pageId || meta.activePageId || '';
  const resolvedStart = startingPointNodeId || nodeId || resolvedPage || '';
  const resolvedNode = nodeId || resolvedStart;
  const params = new URLSearchParams();
  if (resolvedNode) params.set('node-id', formatNodeIdParam(resolvedNode));
  if (resolvedPage) params.set('page-id', String(resolvedPage));
  if (resolvedStart) params.set('starting-point-node-id', formatNodeIdParam(resolvedStart));
  if (scaling && scaling !== 'min-zoom') params.set('scaling', scaling);
  if (contentScaling && contentScaling !== 'fixed') params.set('content-scaling', contentScaling);
  if (!showProtoSidebar) params.set('show-proto-sidebar', '0');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function resolvePresentContext({ meta, state, flowId = null } = {}) {
  const engine = state?.engine;
  const documentId = state?.documentId;
  let pageId = meta?.activePageId || '';
  let nodeId = '';
  let startingPointNodeId = '';

  if (engine && documentId) {
    const doc = engine.getDocument(documentId);
    pageId = doc?.activePageId || pageId;
    const page = pageId ? engine.getPage(pageId) : null;
    const docFlows = Array.isArray(doc?.metadata?.prototype?.flows)
      ? doc.metadata.prototype.flows
      : [];
    const pageFlows = Array.isArray(page?.metadata?.prototype?.flows)
      ? page.metadata.prototype.flows
      : [];
    const flows = docFlows.length > 0 ? docFlows : pageFlows;

    if (flowId) {
      const flow = flows.find((f) => f?.id === flowId);
      if (flow?.startFrameId) {
        startingPointNodeId = flow.startFrameId;
        nodeId = flow.startFrameId;
      }
    }

    const selectedIds = typeof state?.selectionEngine?.getSelectedNodeIds === 'function'
      ? state.selectionEngine.getSelectedNodeIds()
      : (Array.isArray(state?.selectedIds) ? state.selectedIds : []);

    if (!nodeId && selectedIds.length > 0) {
      const selected = engine.getNode(selectedIds[0]);
      if (selected) {
        // Walk up to top-level frame if a nested element is selected
        let cursor = selected;
        while (cursor?.parentId) {
          const parent = engine.getNode(cursor.parentId);
          if (!parent || parent.type === 'page') break;
          cursor = parent;
        }
        nodeId = cursor?.id || selected.id;
        startingPointNodeId = cursor?.id || nodeId;
        pageId = selected.pageId || pageId;
      }
    }

    if (!nodeId && flows.length > 0 && flows[0]?.startFrameId) {
      startingPointNodeId = flows[0].startFrameId;
      nodeId = flows[0].startFrameId;
    }

    if (!nodeId && pageId) {
      const tree = engine.getNodeTree(pageId) || [];
      const firstFrame = tree.find((b) => b?.node?.type === 'frame') || tree[0];
      if (firstFrame?.node?.id) {
        nodeId = firstFrame.node.id;
        startingPointNodeId = firstFrame.node.id;
      }
    }
  }

  return {
    nodeId: nodeId || pageId || '0-1',
    pageId,
    startingPointNodeId: startingPointNodeId || nodeId || pageId || '0-1',
    showProtoSidebar: true,
    scaling: 'min-zoom',
    contentScaling: 'fixed',
  };
}

export function openUrlInNewTab(url) {
  if (!url || typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.className = 'sr-only';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}
