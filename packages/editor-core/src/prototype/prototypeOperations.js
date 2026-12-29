import { cloneValue, generateId } from '../../../document-engine/src/constants.js';

export const PROTOTYPE_TRIGGERS = Object.freeze({
  ON_CLICK: 'on_click',
  ON_DRAG: 'on_drag',
  WHILE_HOVERING: 'while_hovering',
  WHILE_PRESSING: 'while_pressing',
});

export const PROTOTYPE_TRIGGER_OPTIONS = Object.freeze([
  { id: PROTOTYPE_TRIGGERS.ON_CLICK, label: 'On click' },
  { id: PROTOTYPE_TRIGGERS.ON_DRAG, label: 'On drag' },
  { id: PROTOTYPE_TRIGGERS.WHILE_HOVERING, label: 'While hovering' },
  { id: PROTOTYPE_TRIGGERS.WHILE_PRESSING, label: 'While pressing' },
]);

export const PROTOTYPE_ACTIONS = Object.freeze({
  NAVIGATE_TO: 'navigate_to',
  OPEN_OVERLAY: 'open_overlay',
  CLOSE_OVERLAY: 'close_overlay',
  BACK: 'back',
  SCROLL_TO: 'scroll_to',
  OPEN_EXTERNAL_LINK: 'open_external_link',
});

export const PROTOTYPE_ACTION_OPTIONS = Object.freeze([
  { id: PROTOTYPE_ACTIONS.NAVIGATE_TO, label: 'Navigate to' },
  { id: PROTOTYPE_ACTIONS.OPEN_OVERLAY, label: 'Open overlay' },
  { id: PROTOTYPE_ACTIONS.CLOSE_OVERLAY, label: 'Close overlay' },
  { id: PROTOTYPE_ACTIONS.BACK, label: 'Back' },
  { id: PROTOTYPE_ACTIONS.SCROLL_TO, label: 'Scroll to' },
  { id: PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK, label: 'Open external link' },
]);

export const PROTOTYPE_TRANSITIONS = Object.freeze({
  INSTANT: 'instant',
  DISSOLVE: 'dissolve',
  MOVE_IN: 'move_in',
  MOVE_OUT: 'move_out',
  PUSH: 'push',
  SLIDE_IN: 'slide_in',
  SLIDE_OUT: 'slide_out',
});

export const PROTOTYPE_TRANSITION_OPTIONS = Object.freeze([
  { id: PROTOTYPE_TRANSITIONS.INSTANT, label: 'Instant', supportsDirection: false, supportsDuration: false },
  { id: PROTOTYPE_TRANSITIONS.DISSOLVE, label: 'Dissolve', supportsDirection: false, supportsDuration: true },
  { id: PROTOTYPE_TRANSITIONS.MOVE_IN, label: 'Move in', supportsDirection: true, supportsDuration: true },
  { id: PROTOTYPE_TRANSITIONS.MOVE_OUT, label: 'Move out', supportsDirection: true, supportsDuration: true },
  { id: PROTOTYPE_TRANSITIONS.PUSH, label: 'Push', supportsDirection: true, supportsDuration: true },
  { id: PROTOTYPE_TRANSITIONS.SLIDE_IN, label: 'Slide in', supportsDirection: true, supportsDuration: true },
  { id: PROTOTYPE_TRANSITIONS.SLIDE_OUT, label: 'Slide out', supportsDirection: true, supportsDuration: true },
]);

export const PROTOTYPE_DIRECTIONS = Object.freeze({
  LEFT: 'left',
  RIGHT: 'right',
  TOP: 'top',
  BOTTOM: 'bottom',
});

export const PROTOTYPE_DIRECTION_OPTIONS = Object.freeze([
  { id: PROTOTYPE_DIRECTIONS.LEFT, label: 'Left' },
  { id: PROTOTYPE_DIRECTIONS.RIGHT, label: 'Right' },
  { id: PROTOTYPE_DIRECTIONS.TOP, label: 'Top' },
  { id: PROTOTYPE_DIRECTIONS.BOTTOM, label: 'Bottom' },
]);

export const PREVIEW_VIEWPORTS = Object.freeze([
  { id: 'desktop', label: 'Desktop', width: 1280, height: 800 },
  { id: 'tablet', label: 'Tablet', width: 820, height: 1180 },
  { id: 'mobile', label: 'Mobile', width: 390, height: 844 },
]);

export const DEFAULT_TRANSITION_DURATION_MS = 300;
export const MIN_TRANSITION_DURATION_MS = 50;
export const MAX_TRANSITION_DURATION_MS = 2500;
export const MAX_FLOW_NAME_LENGTH = 80;

const VALID_TRIGGER_SET = new Set(Object.values(PROTOTYPE_TRIGGERS));
const VALID_ACTION_SET = new Set(Object.values(PROTOTYPE_ACTIONS));
const VALID_TRANSITION_SET = new Set(Object.values(PROTOTYPE_TRANSITIONS));
const VALID_DIRECTION_SET = new Set(Object.values(PROTOTYPE_DIRECTIONS));
const DIRECTIONAL_TRANSITIONS = new Set([
  PROTOTYPE_TRANSITIONS.MOVE_IN,
  PROTOTYPE_TRANSITIONS.MOVE_OUT,
  PROTOTYPE_TRANSITIONS.PUSH,
  PROTOTYPE_TRANSITIONS.SLIDE_IN,
  PROTOTYPE_TRANSITIONS.SLIDE_OUT,
]);
const FRAME_TARGET_ACTIONS = new Set([
  PROTOTYPE_ACTIONS.NAVIGATE_TO,
  PROTOTYPE_ACTIONS.OPEN_OVERLAY,
]);
const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const VALID_OVERLAY_POSITIONS = new Set([
  'center',
  'top_center',
  'bottom_center',
  'top_left',
  'top_right',
  'bottom_left',
  'bottom_right',
]);
const LEGACY_OVERLAY_POSITION_MAP = {
  top: 'top_center',
  bottom: 'bottom_center',
};

export function normalizeOverlayPosition(rawPosition) {
  const key = String(rawPosition || 'center').trim().toLowerCase();
  if (VALID_OVERLAY_POSITIONS.has(key)) return key;
  if (Object.prototype.hasOwnProperty.call(LEGACY_OVERLAY_POSITION_MAP, key)) {
    return LEGACY_OVERLAY_POSITION_MAP[key];
  }
  return 'center';
}

export function isDirectionalTransition(transitionType) {
  return DIRECTIONAL_TRANSITIONS.has(String(transitionType || ''));
}

export function isValidTrigger(trigger) {
  return VALID_TRIGGER_SET.has(String(trigger || ''));
}

export function isValidAction(action) {
  return VALID_ACTION_SET.has(String(action || ''));
}

export function isValidTransition(transition) {
  return VALID_TRANSITION_SET.has(String(transition || ''));
}

export function isValidDirection(direction) {
  return VALID_DIRECTION_SET.has(String(direction || ''));
}

export function sanitizeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function clampTransitionDuration(rawDuration) {
  const num = Number(rawDuration);
  if (!Number.isFinite(num)) return DEFAULT_TRANSITION_DURATION_MS;
  return Math.max(MIN_TRANSITION_DURATION_MS, Math.min(MAX_TRANSITION_DURATION_MS, Math.round(num)));
}

export function normalizeTransition(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const type = isValidTransition(src.type) ? src.type : PROTOTYPE_TRANSITIONS.INSTANT;
  const direction = isValidDirection(src.direction) ? src.direction : PROTOTYPE_DIRECTIONS.LEFT;
  const durationMs = type === PROTOTYPE_TRANSITIONS.INSTANT
    ? 0
    : clampTransitionDuration(src.durationMs ?? src.duration ?? DEFAULT_TRANSITION_DURATION_MS);

  return {
    type,
    direction,
    durationMs,
  };
}

export function normalizeInteraction(raw, { sourceNodeId = null } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId('int');
  const trigger = isValidTrigger(raw.trigger) ? raw.trigger : PROTOTYPE_TRIGGERS.ON_CLICK;
  const action = isValidAction(raw.action) ? raw.action : PROTOTYPE_ACTIONS.NAVIGATE_TO;
  const destinationId = typeof raw.destinationId === 'string' && raw.destinationId.trim()
    ? raw.destinationId.trim()
    : null;
  const safeExternalUrl = action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK
    ? sanitizeExternalUrl(raw.externalUrl || raw.url || '')
    : null;

  const transition = normalizeTransition(raw.transition);
  const overlayPosition = normalizeOverlayPosition(raw.overlayPosition);

  let resolvedDestId = null;
  if (FRAME_TARGET_ACTIONS.has(action) || action === PROTOTYPE_ACTIONS.SCROLL_TO) {
    resolvedDestId = destinationId;
  }

  const normalized = {
    id,
    trigger,
    action,
    destinationId: resolvedDestId,
    externalUrl: action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK ? (safeExternalUrl || '') : '',
    transition,
    overlayPosition,
    closeOnOutsideClick: raw.closeOnOutsideClick !== false,
  };

  if (sourceNodeId && normalized.destinationId === sourceNodeId && action === PROTOTYPE_ACTIONS.NAVIGATE_TO) {
    normalized.destinationId = null;
  }
  return normalized;
}

export function getNodeInteractions(node) {
  const list = node?.metadata?.interactions;
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => normalizeInteraction(item, { sourceNodeId: node.id }))
    .filter(Boolean);
}

export function getDocumentFlows(engine, documentId) {
  const doc = engine?.getDocument?.(documentId);
  const rawFlows = doc?.metadata?.prototype?.flows;
  if (!Array.isArray(rawFlows)) return [];
  const normalized = rawFlows
    .filter((f) => f && typeof f === 'object' && typeof f.id === 'string' && f.id.trim())
    .map((f) => ({
      id: f.id.trim(),
      name: String(f.name || 'Flow 1').trim().slice(0, MAX_FLOW_NAME_LENGTH) || 'Flow 1',
      startFrameId: typeof f.startFrameId === 'string' && f.startFrameId.trim() ? f.startFrameId.trim() : null,
      pageId: typeof f.pageId === 'string' && f.pageId.trim() ? f.pageId.trim() : null,
      description: typeof f.description === 'string' ? f.description.trim().slice(0, 240) : '',
    }));
  const lastIndexByFrame = new Map();
  for (let i = 0; i < normalized.length; i += 1) {
    const fid = normalized[i].startFrameId;
    if (fid) lastIndexByFrame.set(fid, i);
  }
  return normalized.filter((f, idx) => !f.startFrameId || lastIndexByFrame.get(f.startFrameId) === idx);
}

export function isTopLevelFrameNode(engine, node) {
  if (!node || !engine) return false;
  return node.type === 'FRAME' && node.parentId === null;
}

export function listPageFrames(engine, pageId) {
  const page = engine?.getPage?.(pageId);
  if (!page || !Array.isArray(page.rootNodeIds)) return [];
  const frames = [];
  for (const rootId of page.rootNodeIds) {
    const node = engine.getNode(rootId);
    if (node && node.type === 'FRAME') {
      frames.push(node);
    }
  }
  return frames;
}

export function listDocumentFrames(engine, documentId) {
  const doc = engine?.getDocument?.(documentId);
  if (!doc || !Array.isArray(doc.pageIds)) return [];
  const frames = [];
  for (const pageId of doc.pageIds) {
    const page = engine.getPage(pageId);
    if (!page) continue;
    for (const node of listPageFrames(engine, pageId)) {
      frames.push({
        id: node.id,
        name: node.name,
        pageId,
        pageName: page.name || 'Page',
        position: cloneValue(node.position),
        size: cloneValue(node.size),
      });
    }
  }
  return frames;
}

export function listPageScrollTargets(engine, pageId) {
  if (!engine || !pageId) return [];
  const flattened = engine.flattenNodeTree(pageId);
  return flattened.map((entry) => ({
    id: entry.node.id,
    name: entry.node.name,
    type: entry.node.type,
    parentId: entry.node.parentId,
    depth: entry.depth,
  }));
}

export function isDuplicateInteraction(existingList, candidate, { ignoreId = null } = {}) {
  if (!Array.isArray(existingList) || !candidate) return false;
  return existingList.some((item) => {
    if (ignoreId && item.id === ignoreId) return false;
    if (item.trigger !== candidate.trigger || item.action !== candidate.action) return false;
    if (candidate.action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK) {
      return (item.externalUrl || '') === (candidate.externalUrl || '');
    }
    if (FRAME_TARGET_ACTIONS.has(candidate.action) || candidate.action === PROTOTYPE_ACTIONS.SCROLL_TO) {
      return (item.destinationId || null) === (candidate.destinationId || null);
    }
    return true;
  });
}

export function validateInteractionTarget(engine, sourceNode, interaction) {
  if (!sourceNode || !interaction) {
    return { valid: false, reason: 'Invalid source node or interaction.' };
  }
  const action = interaction.action;
  if (!isValidTrigger(interaction.trigger)) {
    return { valid: false, reason: 'Unsupported interaction trigger.' };
  }
  if (!isValidAction(action)) {
    return { valid: false, reason: 'Unsupported interaction action.' };
  }

  if (action === PROTOTYPE_ACTIONS.BACK || action === PROTOTYPE_ACTIONS.CLOSE_OVERLAY) {
    return { valid: true, target: null };
  }

  if (action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK) {
    const safe = sanitizeExternalUrl(interaction.externalUrl);
    if (!safe) {
      return { valid: false, reason: 'External link must be a valid http://, https://, or mailto: URL.' };
    }
    return { valid: true, target: safe };
  }

  if (!interaction.destinationId) {
    return { valid: false, reason: 'Select a valid destination.' };
  }

  const dest = engine?.getNode?.(interaction.destinationId);
  if (!dest || dest.documentId !== sourceNode.documentId) {
    return { valid: false, reason: 'Destination no longer exists in this document.' };
  }

  if (action === PROTOTYPE_ACTIONS.NAVIGATE_TO) {
    if (dest.type !== 'FRAME' || dest.parentId !== null) {
      return { valid: false, reason: 'Navigate destination must be a top-level Frame.' };
    }
    if (dest.id === sourceNode.id) {
      return { valid: false, reason: 'A Frame cannot navigate to itself.' };
    }
  } else if (action === PROTOTYPE_ACTIONS.OPEN_OVERLAY) {
    if (dest.type !== 'FRAME' || dest.parentId !== null) {
      return { valid: false, reason: 'Overlay destination must be a top-level Frame.' };
    }
  } else if (action === PROTOTYPE_ACTIONS.SCROLL_TO) {
    if (dest.pageId !== sourceNode.pageId) {
      return { valid: false, reason: 'Scroll target must belong to the same page.' };
    }
  }

  return { valid: true, target: dest };
}

export function setNodeInteractions(engine, nodeId, interactions) {
  const node = engine?.getNode?.(nodeId);
  if (!node) {
    return { ok: false, error: 'Node not found.' };
  }
  const normalized = (Array.isArray(interactions) ? interactions : [])
    .map((item) => normalizeInteraction(item, { sourceNodeId: node.id }))
    .filter(Boolean);

  const nextMetadata = cloneValue(node.metadata || {});
  if (normalized.length === 0) {
    nextMetadata.interactions = undefined;
  } else {
    nextMetadata.interactions = normalized;
  }
  engine.updateNode(node.id, { metadata: nextMetadata });
  return { ok: true, interactions: normalized };
}

export function addInteractionToNode(engine, nodeId, rawInput = {}) {
  const node = engine?.getNode?.(nodeId);
  if (!node) return { ok: false, error: 'Node not found.' };

  const existing = getNodeInteractions(node);
  const candidate = normalizeInteraction(rawInput, { sourceNodeId: node.id });
  if (!candidate) return { ok: false, error: 'Invalid interaction configuration.' };

  if (candidate.destinationId) {
    const targetCheck = validateInteractionTarget(engine, node, candidate);
    if (!targetCheck.valid) {
      return { ok: false, error: targetCheck.reason };
    }
  } else if (candidate.action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK && rawInput.externalUrl) {
    const targetCheck = validateInteractionTarget(engine, node, candidate);
    if (!targetCheck.valid) {
      return { ok: false, error: targetCheck.reason };
    }
  }

  if (candidate.destinationId || candidate.action === PROTOTYPE_ACTIONS.BACK || candidate.action === PROTOTYPE_ACTIONS.CLOSE_OVERLAY || candidate.externalUrl) {
    if (isDuplicateInteraction(existing, candidate)) {
      return { ok: false, error: 'An identical interaction already exists on this layer.' };
    }
  }

  const nextList = [...existing, candidate];
  const saved = setNodeInteractions(engine, nodeId, nextList);
  return saved.ok ? { ok: true, interaction: candidate, interactions: saved.interactions } : saved;
}

export function updateNodeInteraction(engine, nodeId, interactionId, patch = {}) {
  const node = engine?.getNode?.(nodeId);
  if (!node) return { ok: false, error: 'Node not found.' };

  const existing = getNodeInteractions(node);
  const idx = existing.findIndex((item) => item.id === interactionId);
  if (idx === -1) return { ok: false, error: 'Interaction not found.' };

  const current = existing[idx];
  const nextActionCandidate = patch.action !== undefined ? patch.action : current.action;
  const sanitizedPatch = { ...patch };

  // Reset incompatible destinationId when switching across incompatible action families
  if (patch.action !== undefined && patch.action !== current.action && patch.destinationId === undefined) {
    const wasFrameAction = FRAME_TARGET_ACTIONS.has(current.action);
    const isFrameAction = FRAME_TARGET_ACTIONS.has(nextActionCandidate);
    const wasScroll = current.action === PROTOTYPE_ACTIONS.SCROLL_TO;
    const isScroll = nextActionCandidate === PROTOTYPE_ACTIONS.SCROLL_TO;
    if ((wasFrameAction && isScroll) || (wasScroll && isFrameAction)) {
      const existingDest = current.destinationId ? engine.getNode(current.destinationId) : null;
      const keepsValidDest = isFrameAction
        ? Boolean(existingDest && existingDest.type === 'FRAME' && existingDest.parentId === null && (nextActionCandidate !== PROTOTYPE_ACTIONS.NAVIGATE_TO || existingDest.id !== node.id))
        : Boolean(existingDest && existingDest.pageId === node.pageId && !(existingDest.type === 'FRAME' && existingDest.parentId === null));
      if (!keepsValidDest) {
        sanitizedPatch.destinationId = null;
      }
    }
  }

  const merged = normalizeInteraction(
    {
      ...current,
      ...sanitizedPatch,
      id: current.id,
      transition: sanitizedPatch.transition !== undefined
        ? { ...current.transition, ...(sanitizedPatch.transition || {}) }
        : current.transition,
    },
    { sourceNodeId: node.id },
  );

  if (!merged) return { ok: false, error: 'Invalid interaction patch.' };

  if (merged.action === PROTOTYPE_ACTIONS.OPEN_EXTERNAL_LINK && sanitizedPatch.externalUrl !== undefined && String(sanitizedPatch.externalUrl).trim() !== '') {
    const safeUrl = sanitizeExternalUrl(sanitizedPatch.externalUrl);
    if (!safeUrl) {
      return { ok: false, error: 'External link must use http://, https://, or mailto:.' };
    }
    merged.externalUrl = safeUrl;
  }

  if (merged.destinationId) {
    const targetCheck = validateInteractionTarget(engine, node, merged);
    if (!targetCheck.valid) {
      return { ok: false, error: targetCheck.reason };
    }
  }

  if ((merged.destinationId || merged.externalUrl || merged.action === PROTOTYPE_ACTIONS.BACK || merged.action === PROTOTYPE_ACTIONS.CLOSE_OVERLAY)
      && isDuplicateInteraction(existing, merged, { ignoreId: current.id })) {
    return { ok: false, error: 'An identical interaction already exists on this layer.' };
  }

  const nextList = existing.map((item, i) => (i === idx ? merged : item));
  const saved = setNodeInteractions(engine, nodeId, nextList);
  return saved.ok ? { ok: true, interaction: merged, interactions: saved.interactions } : saved;
}

export function removeNodeInteraction(engine, nodeId, interactionId) {
  const node = engine?.getNode?.(nodeId);
  if (!node) return { ok: false, error: 'Node not found.' };
  const existing = getNodeInteractions(node);
  const nextList = existing.filter((item) => item.id !== interactionId);
  if (nextList.length === existing.length) {
    return { ok: false, error: 'Interaction not found.' };
  }
  const saved = setNodeInteractions(engine, nodeId, nextList);
  return saved.ok ? { ok: true, interactions: saved.interactions } : saved;
}

function saveDocumentFlows(engine, documentId, flows) {
  const doc = engine?.getDocument?.(documentId);
  if (!doc) return { ok: false, error: 'Document not found.' };
  const nextMeta = cloneValue(doc.metadata || {});
  const nextProto = nextMeta.prototype && typeof nextMeta.prototype === 'object'
    ? cloneValue(nextMeta.prototype)
    : {};
  nextProto.flows = flows;
  nextMeta.prototype = nextProto;
  engine.updateDocument(documentId, { metadata: nextMeta });
  return { ok: true, flows };
}

export function getNextFlowName(existingFlows) {
  const names = new Set((existingFlows || []).map((f) => String(f.name || '').toLowerCase()));
  let index = 1;
  while (names.has(`flow ${index}`)) {
    index += 1;
  }
  return `Flow ${index}`;
}

export function createPrototypeFlow(engine, documentId, { startFrameId, name = '', description = '' } = {}) {
  const frame = engine?.getNode?.(startFrameId);
  if (!frame || frame.documentId !== documentId || frame.type !== 'FRAME' || frame.parentId !== null) {
    return { ok: false, error: 'Flow starting point must be a valid top-level Frame.' };
  }
  const existing = getDocumentFlows(engine, documentId);
  const replacedFlows = existing.filter((f) => f.startFrameId === frame.id);
  const keptFlows = existing.filter((f) => f.startFrameId !== frame.id);
  const resolvedName = String(name || '').trim().slice(0, MAX_FLOW_NAME_LENGTH) || getNextFlowName(keptFlows);
  const flow = {
    id: generateId('flow'),
    name: resolvedName,
    startFrameId: frame.id,
    pageId: frame.pageId,
    description: String(description || '').trim().slice(0, 240),
  };
  const saved = saveDocumentFlows(engine, documentId, [...keptFlows, flow]);
  return saved.ok ? { ok: true, flow, flows: saved.flows, replacedFlows } : saved;
}

export function updatePrototypeFlow(engine, documentId, flowId, patch = {}) {
  const existing = getDocumentFlows(engine, documentId);
  const idx = existing.findIndex((f) => f.id === flowId);
  if (idx === -1) return { ok: false, error: 'Flow not found.' };

  const current = existing[idx];
  const nextName = patch.name !== undefined
    ? String(patch.name || '').trim().slice(0, MAX_FLOW_NAME_LENGTH)
    : current.name;
  if (!nextName) return { ok: false, error: 'Flow name cannot be empty.' };

  let nextStartFrameId = current.startFrameId;
  let nextPageId = current.pageId;
  if (patch.startFrameId !== undefined) {
    const frame = engine?.getNode?.(patch.startFrameId);
    if (!frame || frame.documentId !== documentId || frame.type !== 'FRAME' || frame.parentId !== null) {
      return { ok: false, error: 'Flow starting point must be a valid top-level Frame.' };
    }
    nextStartFrameId = frame.id;
    nextPageId = frame.pageId;
  }

  const updated = {
    ...current,
    name: nextName,
    startFrameId: nextStartFrameId,
    pageId: nextPageId,
    description: patch.description !== undefined
      ? String(patch.description || '').trim().slice(0, 240)
      : current.description,
  };

  let nextFlows = existing.map((f, i) => (i === idx ? updated : f));
  let replacedFlows = [];
  if (patch.startFrameId !== undefined && nextStartFrameId) {
    replacedFlows = nextFlows.filter((f) => f.id !== flowId && f.startFrameId === nextStartFrameId);
    nextFlows = nextFlows.filter((f) => f.id === flowId || f.startFrameId !== nextStartFrameId);
  }
  const saved = saveDocumentFlows(engine, documentId, nextFlows);
  return saved.ok ? { ok: true, flow: updated, flows: saved.flows, replacedFlows } : saved;
}

export function deletePrototypeFlow(engine, documentId, flowId) {
  const existing = getDocumentFlows(engine, documentId);
  const nextFlows = existing.filter((f) => f.id !== flowId);
  if (nextFlows.length === existing.length) {
    return { ok: false, error: 'Flow not found.' };
  }
  const saved = saveDocumentFlows(engine, documentId, nextFlows);
  return saved.ok ? { ok: true, flows: saved.flows } : saved;
}

/**
 * Inspect all valid & broken prototype connections on a page (for SVG noodle overlay and diagnostics).
 */
export function collectPagePrototypeConnections(engine, pageId) {
  const page = typeof engine?.getReadonlyPage === 'function'
    ? engine.getReadonlyPage(pageId)
    : engine?.getPage?.(pageId);
  if (!page) return [];
  const flattened = typeof engine.getReadonlyFlatNodeTree === 'function'
    ? engine.getReadonlyFlatNodeTree(pageId)
    : engine.flattenNodeTree(pageId);
  const pageNodeMap = new Map();
  for (let i = 0; i < flattened.length; i += 1) {
    const n = flattened[i]?.node;
    if (n) pageNodeMap.set(n.id, n);
  }
  const getNodeFast = (id) => {
    if (pageNodeMap.has(id)) return pageNodeMap.get(id);
    return typeof engine.getReadonlyNode === 'function'
      ? engine.getReadonlyNode(id)
      : engine.getNode(id);
  };
  const connections = [];

  for (const entry of flattened) {
    const sourceNode = entry.node;
    const interactions = getNodeInteractions(sourceNode);
    for (const interaction of interactions) {
      if (interaction.action !== PROTOTYPE_ACTIONS.NAVIGATE_TO
          && interaction.action !== PROTOTYPE_ACTIONS.OPEN_OVERLAY
          && interaction.action !== PROTOTYPE_ACTIONS.SCROLL_TO) {
        continue;
      }
      if (!interaction.destinationId) continue;
      const destNode = getNodeFast(interaction.destinationId);
      const existsInDoc = Boolean(destNode && destNode.documentId === sourceNode.documentId);
      const samePage = Boolean(existsInDoc && destNode.pageId === pageId);
      connections.push({
        interactionId: interaction.id,
        sourceNodeId: sourceNode.id,
        sourceNodeName: sourceNode.name,
        sourceBounds: {
          x: Number(sourceNode.position?.x ?? 0),
          y: Number(sourceNode.position?.y ?? 0),
          width: Math.max(0, Number(sourceNode.size?.width ?? 0)),
          height: Math.max(0, Number(sourceNode.size?.height ?? 0)),
        },
        destinationId: interaction.destinationId,
        destinationName: destNode?.name || 'Missing target',
        destinationBounds: existsInDoc ? {
          x: Number(destNode.position?.x ?? 0),
          y: Number(destNode.position?.y ?? 0),
          width: Math.max(0, Number(destNode.size?.width ?? 0)),
          height: Math.max(0, Number(destNode.size?.height ?? 0)),
        } : null,
        trigger: interaction.trigger,
        action: interaction.action,
        transition: interaction.transition,
        valid: existsInDoc,
        samePage,
      });
    }
  }

  // Group connections sharing the same source->destination nodes so parallel noodles fan out cleanly
  const pairGroups = new Map();
  for (const conn of connections) {
    const pairKey = `${conn.sourceNodeId}::${conn.destinationId}`;
    if (!pairGroups.has(pairKey)) pairGroups.set(pairKey, []);
    pairGroups.get(pairKey).push(conn);
  }
  for (const group of pairGroups.values()) {
    const total = group.length;
    for (let i = 0; i < total; i += 1) {
      group[i].siblingIndex = i;
      group[i].siblingCount = total;
      group[i].isSelfLoop = group[i].sourceNodeId === group[i].destinationId;
    }
  }

  return connections;
}

/**
 * Compute clean Bezier curve path data between source and destination boxes in document space.
 * Supports multi-edge fanning (`offsetIndex`, `totalSiblings`) and self/reverse loops.
 */
export function computeConnectionCurve(sourceBounds, destBounds, options = {}) {
  const offsetIndex = Number.isInteger(options.offsetIndex) ? options.offsetIndex : 0;
  const totalSiblings = Number.isInteger(options.totalSiblings) && options.totalSiblings > 0
    ? options.totalSiblings
    : 1;
  const isSelfLoop = Boolean(options.isSelfLoop);

  const fanCentered = offsetIndex - (totalSiblings - 1) / 2;
  const srcFanY = Math.max(
    -Math.max(0, sourceBounds.height * 0.35),
    Math.min(Math.max(0, sourceBounds.height * 0.35), fanCentered * 18),
  );
  const dstFanY = Math.max(
    -Math.max(0, destBounds.height * 0.35),
    Math.min(Math.max(0, destBounds.height * 0.35), fanCentered * 18),
  );
  const curveFanArc = fanCentered * 34;

  if (isSelfLoop) {
    const loopX = sourceBounds.x + sourceBounds.width;
    const startY = sourceBounds.y + sourceBounds.height * 0.38 + fanCentered * 12;
    const endY = sourceBounds.y + sourceBounds.height * 0.62 + fanCentered * 12;
    const reach = 72 + Math.abs(fanCentered) * 26;
    return {
      startX: loopX,
      startY,
      c1x: loopX + reach,
      c1y: startY - 24,
      c2x: loopX + reach,
      c2y: endY + 24,
      endX: loopX,
      endY,
      angleRad: Math.PI,
      isTargetLeft: false,
      isSelfLoop: true,
    };
  }

  const sy = sourceBounds.y + sourceBounds.height / 2 + srcFanY;
  const dy = destBounds.y + destBounds.height / 2 + dstFanY;

  const isTargetLeft = destBounds.x + destBounds.width < sourceBounds.x;
  const startX = isTargetLeft ? sourceBounds.x : sourceBounds.x + sourceBounds.width;
  const endX = isTargetLeft ? destBounds.x + destBounds.width : destBounds.x;
  const horizontalGap = Math.abs(endX - startX);
  const curvature = Math.max(48, Math.min(220, horizontalGap * 0.5 + 36));
  const c1x = isTargetLeft ? startX - curvature : startX + curvature;
  const c2x = isTargetLeft ? endX + curvature : endX - curvature;

  return {
    startX,
    startY: sy,
    c1x,
    c1y: sy + curveFanArc,
    c2x,
    c2y: dy + curveFanArc,
    endX,
    endY: dy,
    angleRad: Math.atan2(0, isTargetLeft ? -1 : 1),
    isTargetLeft,
    isSelfLoop: false,
  };
}

/**
 * Safely find the enclosing top-level Frame for any node.
 */
export function findEnclosingTopLevelFrame(engine, nodeId) {
  let cursor = engine?.getNode?.(nodeId);
  const visited = new Set();
  while (cursor) {
    if (visited.has(cursor.id)) return null;
    visited.add(cursor.id);
    if (cursor.type === 'FRAME' && cursor.parentId === null) {
      return cursor;
    }
    cursor = cursor.parentId ? engine.getNode(cursor.parentId) : null;
  }
  return null;
}

/**
 * Build a validated preview snapshot of a document without mutating the source engine.
 */
export function resolvePreviewFlows(engine, documentId) {
  const flows = getDocumentFlows(engine, documentId);
  const resolved = [];
  for (const flow of flows) {
    const startFrame = flow.startFrameId ? engine.getNode(flow.startFrameId) : null;
    const valid = Boolean(
      startFrame
      && startFrame.documentId === documentId
      && startFrame.type === 'FRAME'
      && startFrame.parentId === null,
    );
    resolved.push({
      ...flow,
      valid,
      startFrameName: valid ? startFrame.name : 'Deleted frame',
      pageId: valid ? startFrame.pageId : flow.pageId,
    });
  }
  return resolved;
}

/**
 * Remove broken flow references or return sanitized flow list for display.
 */
export function reconcileFlowsAfterDeletion(engine, documentId) {
  const existing = getDocumentFlows(engine, documentId);
  const cleaned = existing.filter((flow) => {
    const node = flow.startFrameId ? engine.getNode(flow.startFrameId) : null;
    return Boolean(node && node.documentId === documentId && node.type === 'FRAME' && node.parentId === null);
  });
  if (cleaned.length !== existing.length) {
    saveDocumentFlows(engine, documentId, cleaned);
  }
  return cleaned;
}

/**
 * Remove all prototype interactions on surviving nodes and flows that reference any node in `removedNodeIds`.
 * Returns changed node IDs and counts so callers can synchronize UI or attach Undo/Redo patches cleanly.
 */
export function cleanupDanglingPrototypeReferences(engine, documentId, removedNodeIds) {
  const doc = engine?.getDocument?.(documentId);
  const removedSet = new Set(Array.from(removedNodeIds || []).filter(Boolean));
  if (!doc || removedSet.size === 0) {
    return {
      cleanedNodeIds: [],
      removedInteractionsCount: 0,
      removedFlowsCount: 0,
    };
  }

  const cleanedNodeIds = [];
  let removedInteractionsCount = 0;

  for (const pageId of doc.pageIds || []) {
    const flattened = engine.flattenNodeTree(pageId) || [];
    for (const entry of flattened) {
      const node = entry?.node;
      if (!node || removedSet.has(node.id)) continue;
      const interactions = getNodeInteractions(node);
      if (interactions.length === 0) continue;
      const kept = interactions.filter(
        (ix) => !ix.destinationId || !removedSet.has(ix.destinationId),
      );
      if (kept.length !== interactions.length) {
        removedInteractionsCount += interactions.length - kept.length;
        setNodeInteractions(engine, node.id, kept);
        cleanedNodeIds.push(node.id);
      }
    }
  }

  const existingFlows = getDocumentFlows(engine, documentId);
  const keptFlows = existingFlows.filter(
    (flow) => !flow.startFrameId || !removedSet.has(flow.startFrameId),
  );
  const removedFlowsCount = existingFlows.length - keptFlows.length;
  if (removedFlowsCount > 0) {
    saveDocumentFlows(engine, documentId, keptFlows);
  }

  return {
    cleanedNodeIds,
    removedInteractionsCount,
    removedFlowsCount,
  };
}

export const PROTOTYPE_SCROLL_MODES = Object.freeze({
  NONE: 'none',
  HORIZONTAL: 'horizontal',
  VERTICAL: 'vertical',
  BOTH: 'both',
});

export const PROTOTYPE_SCROLL_OPTIONS = Object.freeze([
  { id: PROTOTYPE_SCROLL_MODES.NONE, label: 'No scrolling' },
  { id: PROTOTYPE_SCROLL_MODES.HORIZONTAL, label: 'Horizontal' },
  { id: PROTOTYPE_SCROLL_MODES.VERTICAL, label: 'Vertical' },
  { id: PROTOTYPE_SCROLL_MODES.BOTH, label: 'Both directions' },
]);

const VALID_SCROLL_MODE_SET = new Set(Object.values(PROTOTYPE_SCROLL_MODES));

export function normalizePrototypeScroll(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return VALID_SCROLL_MODE_SET.has(key) ? key : PROTOTYPE_SCROLL_MODES.NONE;
}

export function getFramePrototypeScroll(node) {
  return normalizePrototypeScroll(node?.metadata?.prototypeScroll);
}

export function setFramePrototypeScroll(engine, nodeId, mode) {
  const node = engine?.getNode?.(nodeId);
  if (!node) return { ok: false, error: 'Frame not found.' };
  if (node.type !== 'FRAME') {
    return { ok: false, error: 'Scroll overflow can only be set on a Frame.' };
  }
  const normalized = normalizePrototypeScroll(mode);
  const nextMetadata = { ...(node.metadata && typeof node.metadata === 'object' ? cloneValue(node.metadata) : {}) };
  if (normalized === PROTOTYPE_SCROLL_MODES.NONE) {
    nextMetadata.prototypeScroll = undefined;
  } else {
    nextMetadata.prototypeScroll = normalized;
  }
  const updated = engine.updateNode(nodeId, { metadata: nextMetadata });
  if (!updated) return { ok: false, error: 'Could not update frame scroll preference.' };
  return { ok: true, scroll: normalized };
}

export function computeFrameScrollBounds(engine, frame) {
  if (!engine || !frame) return { maxX: 0, maxY: 0 };
  const fx = Number(frame.position?.x ?? 0);
  const fy = Number(frame.position?.y ?? 0);
  const fw = Math.max(1, Number(frame.size?.width ?? 1));
  const fh = Math.max(1, Number(frame.size?.height ?? 1));

  let maxRight = fx + fw;
  let maxBottom = fy + fh;

  const readNode = typeof engine.getReadonlyNode === 'function'
    ? (id) => engine.getReadonlyNode(id)
    : (id) => engine.getNode?.(id);

  const visit = (nodeId) => {
    const node = readNode(nodeId);
    if (!node || node.visible === false) return;
    if (node.id !== frame.id) {
      const nx = Number(node.position?.x ?? 0);
      const ny = Number(node.position?.y ?? 0);
      const nw = Math.max(0, Number(node.size?.width ?? 0));
      const nh = Math.max(0, Number(node.size?.height ?? 0));
      if (nx + nw > maxRight) maxRight = nx + nw;
      if (ny + nh > maxBottom) maxBottom = ny + nh;
    }
    const childIds = Array.isArray(node.childIds) ? node.childIds : [];
    for (const cid of childIds) visit(cid);
  };

  visit(frame.id);
  return {
    maxX: Math.max(0, Math.round(maxRight - (fx + fw))),
    maxY: Math.max(0, Math.round(maxBottom - (fy + fh))),
  };
}

