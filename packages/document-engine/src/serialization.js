import {
  DOCUMENT_SCHEMA_VERSION,
  DocumentEngineError,
  NODE_TYPES,
  cloneValue,
  generateId,
} from './constants.js';
import { validateStoreDocument } from './validation.js';
import { deserializeTextNodeData, normalizeTextFills, registerCustomFontFamilies } from '../../text-engine/src/index.js';
import { normalizeVectorPath } from '../../graphics-engine/src/index.js';
import { normalizeComponentMeta, normalizeOverrides } from './components.js';
import { bumpStoreRevision, removeCachedNodesFromStore } from './storeCache.js';

/**
 * Migrate older serialized document schemas forward to DOCUMENT_SCHEMA_VERSION.
 * @param {Record<string, unknown>} rawSnapshot
 * @returns {Record<string, unknown>}
 */
export function migrateDocumentSchema(rawSnapshot) {
  if (!rawSnapshot || typeof rawSnapshot !== 'object' || Array.isArray(rawSnapshot)) {
    throw new DocumentEngineError('INVALID_SERIALIZED_DATA', 'Serialized document must be a JSON object.');
  }

  const snapshot = cloneValue(rawSnapshot);
  const version = snapshot.schemaVersion ?? snapshot.document?.schemaVersion ?? 1;

  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new DocumentEngineError('INVALID_SCHEMA_VERSION', 'Document schemaVersion must be a positive integer.', {
      schemaVersion: version,
    });
  }

  if (version > DOCUMENT_SCHEMA_VERSION) {
    throw new DocumentEngineError(
      'UNSUPPORTED_SCHEMA_VERSION',
      `Document schemaVersion ${version} is newer than supported version ${DOCUMENT_SCHEMA_VERSION}.`,
      { schemaVersion: version, supportedVersion: DOCUMENT_SCHEMA_VERSION },
    );
  }

  snapshot.schemaVersion = DOCUMENT_SCHEMA_VERSION;
  if (snapshot.document) {
    snapshot.document.schemaVersion = DOCUMENT_SCHEMA_VERSION;
    const customFonts = snapshot.document.metadata?.customFonts;
    if (Array.isArray(customFonts) && customFonts.length > 0) {
      registerCustomFontFamilies(customFonts.map((f) => f?.family).filter(Boolean));
    }
  }
  if (Array.isArray(snapshot.nodes)) {
    for (const node of snapshot.nodes) {
      if (node && String(node.type || '').toUpperCase() === NODE_TYPES.TEXT) {
        node.text = deserializeTextNodeData(node);
        node.fills = normalizeTextFills(node.fills, node.text.fills);
        node.metadata = { ...(node.metadata || {}), text: node.text.characters };
      } else if (node && String(node.type || '').toUpperCase() === NODE_TYPES.VECTOR && node.vectorPath) {
        node.vectorPath = normalizeVectorPath(node.vectorPath);
      } else if (node && String(node.type || '').toUpperCase() === NODE_TYPES.COMPONENT) {
        node.componentMeta = normalizeComponentMeta(node.componentMeta);
      } else if (node && String(node.type || '').toUpperCase() === NODE_TYPES.INSTANCE) {
        node.overrides = normalizeOverrides(node.overrides);
      }
    }
  }

  return snapshot;
}

function buildSnapshotObject(store, documentId, { clone = true } = {}) {
  const doc = store.documentsById.get(documentId);
  if (!doc) {
    throw new DocumentEngineError('DOCUMENT_NOT_FOUND', `Document "${documentId}" does not exist.`, {
      documentId,
    });
  }

  const validation = validateStoreDocument(store, documentId);
  if (!validation.valid) {
    throw new DocumentEngineError('INVALID_DOCUMENT', `Document "${documentId}" failed validation.`, {
      errors: validation.errors,
    });
  }

  const pages = [];
  const nodes = [];

  for (const pageId of doc.pageIds) {
    const page = store.pagesById.get(pageId);
    if (!page) continue;
    pages.push(clone ? cloneValue(page) : page);

    const visit = (nodeId) => {
      const node = store.nodesById.get(nodeId);
      if (!node) return;
      nodes.push(clone ? cloneValue(node) : node);
      for (const childId of node.childIds) {
        visit(childId);
      }
    };
    for (const rootId of page.rootNodeIds) {
      visit(rootId);
    }
  }

  return {
    schemaVersion: DOCUMENT_SCHEMA_VERSION,
    document: clone ? cloneValue(doc) : doc,
    pages,
    nodes,
  };
}

/**
 * Validate serialized JSON string or snapshot object against Document Engine invariants.
 * @param {string | Record<string, unknown>} input
 * @returns {{ valid: boolean, errors: string[], snapshot?: Record<string, unknown> }}
 */
export function validateSerializedDocument(input) {
  let parsed;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input);
    } catch (err) {
      return {
        valid: false,
        errors: [`Malformed JSON: ${err.message}`],
      };
    }
  } else {
    parsed = input;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errors: ['Serialized payload must be a JSON object.'] };
  }

  let migrated;
  try {
    migrated = migrateDocumentSchema(parsed);
  } catch (err) {
    return { valid: false, errors: [err.message] };
  }

  if (!migrated.document || !Array.isArray(migrated.pages) || !Array.isArray(migrated.nodes)) {
    return {
      valid: false,
      errors: ['Serialized document must include "document", "pages" array, and "nodes" array.'],
    };
  }

  const tempStore = {
    documentsById: new Map(),
    pagesById: new Map(),
    nodesById: new Map(),
  };

  const doc = migrated.document;
  if (typeof doc.id !== 'string' || doc.id.trim() === '') {
    return { valid: false, errors: ['Serialized document.id must be a non-empty string.'] };
  }
  tempStore.documentsById.set(doc.id, cloneValue(doc));

  for (const page of migrated.pages) {
    if (!page || typeof page.id !== 'string' || page.id.trim() === '') {
      return { valid: false, errors: ['Every serialized page must have a non-empty string id.'] };
    }
    if (tempStore.pagesById.has(page.id)) {
      return { valid: false, errors: [`Duplicate page id "${page.id}" in serialized payload.`] };
    }
    tempStore.pagesById.set(page.id, cloneValue(page));
  }

  for (const node of migrated.nodes) {
    if (!node || typeof node.id !== 'string' || node.id.trim() === '') {
      return { valid: false, errors: ['Every serialized node must have a non-empty string id.'] };
    }
    if (tempStore.nodesById.has(node.id)) {
      return { valid: false, errors: [`Duplicate node id "${node.id}" in serialized payload.`] };
    }
    tempStore.nodesById.set(node.id, cloneValue(node));
  }

  const validation = validateStoreDocument(tempStore, doc.id);
  if (!validation.valid) {
    return { valid: false, errors: validation.errors };
  }

  return { valid: true, errors: [], snapshot: migrated };
}

/**
 * Serialize a validated document into deterministic JSON.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @returns {string}
 */
export function serializeDocument(store, documentId) {
  const snapshot = buildSnapshotObject(store, documentId, { clone: false });
  return JSON.stringify(snapshot);
}

/**
 * Deserialize a JSON string or snapshot object and load it into the provided store.
 * @param {string | Record<string, unknown>} input
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @returns {{ document: Record<string, unknown>, pages: Record<string, unknown>[], nodes: Record<string, unknown>[] }}
 */
export function deserializeDocument(input, store) {
  const check = validateSerializedDocument(input);
  if (!check.valid || !check.snapshot) {
    throw new DocumentEngineError('INVALID_SERIALIZED_DOCUMENT', check.errors.join(' '), {
      errors: check.errors,
    });
  }

  const { document: doc, pages, nodes } = check.snapshot;

  if (store.documentsById.has(doc.id)) {
    throw new DocumentEngineError('DUPLICATE_ID', `Document "${doc.id}" already exists in store.`, {
      documentId: doc.id,
    });
  }

  for (const page of pages) {
    if (store.pagesById.has(page.id)) {
      throw new DocumentEngineError('DUPLICATE_ID', `Page "${page.id}" already exists in store.`, {
        pageId: page.id,
      });
    }
  }

  for (const node of nodes) {
    if (store.nodesById.has(node.id)) {
      throw new DocumentEngineError('DUPLICATE_ID', `Node "${node.id}" already exists in store.`, {
        nodeId: node.id,
      });
    }
  }

  store.documentsById.set(doc.id, cloneValue(doc));
  for (const page of pages) {
    store.pagesById.set(page.id, cloneValue(page));
  }
  for (const node of nodes) {
    store.nodesById.set(node.id, cloneValue(node));
  }

  bumpStoreRevision(store, {
    docId: doc.id,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  return {
    document: cloneValue(doc),
    pages: cloneValue(pages),
    nodes: cloneValue(nodes),
  };
}

/**
 * Export a single page's node list as JSON compatible with SQLite `pages.nodes_json`.
 * @param {{ pagesById: Map, nodesById: Map }} store
 * @param {string} pageId
 * @returns {string}
 */
export function exportPageNodesJson(store, pageId) {
  const page = store.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }

  const orderedNodes = [];
  const visit = (nodeId) => {
    const node = store.nodesById.get(nodeId);
    if (!node) return;
    orderedNodes.push(cloneValue(node));
    for (const childId of node.childIds) {
      visit(childId);
    }
  };
  for (const rootId of page.rootNodeIds) {
    visit(rootId);
  }

  return JSON.stringify(orderedNodes);
}

/**
 * Import SQLite `pages.nodes_json` (supports normalized v1 nodes or legacy flat Stage 01 node objects)
 * into an existing page inside the store.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} pageId
 * @param {string | Array<Record<string, unknown>>} nodesJson
 */
export function importPageNodesJson(store, pageId, nodesJson) {
  const page = store.pagesById.get(pageId);
  if (!page) {
    throw new DocumentEngineError('PAGE_NOT_FOUND', `Page "${pageId}" does not exist.`, { pageId });
  }

  let parsed = nodesJson;
  if (typeof nodesJson === 'string') {
    try {
      parsed = JSON.parse(nodesJson);
    } catch (err) {
      throw new DocumentEngineError('INVALID_NODES_JSON', `Malformed pages.nodes_json: ${err.message}`);
    }
  }

  if (!Array.isArray(parsed)) {
    throw new DocumentEngineError('INVALID_NODES_JSON', 'pages.nodes_json must deserialize to an array.');
  }

  const now = Date.now();
  const rootIds = [];
  const importedNodes = new Map();

  for (const raw of parsed) {
    if (!raw || typeof raw !== 'object') {
      throw new DocumentEngineError('INVALID_NODES_JSON', 'Each entry in pages.nodes_json must be an object.');
    }

    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : generateId('node');
    const rawType = String(raw.type || 'RECTANGLE').toUpperCase();
    // Preserve Stage 13 VECTOR nodes carrying vectorPath; retain legacy Stage 01 fallback to LINE only when absent.
    const mappedType = rawType === 'VECTOR' && !raw.vectorPath ? NODE_TYPES.LINE : rawType;
    const opacityVal =
      typeof raw.opacity === 'number'
        ? raw.opacity > 1
          ? Math.max(0, Math.min(1, raw.opacity / 100))
          : Math.max(0, Math.min(1, raw.opacity))
        : 1;

    const position = raw.position
      ? { x: Number(raw.position.x ?? 0), y: Number(raw.position.y ?? 0) }
      : { x: Number(raw.x ?? 0), y: Number(raw.y ?? 0) };
    const size = raw.size
      ? { width: Number(raw.size.width ?? 0), height: Number(raw.size.height ?? 0) }
      : { width: Number(raw.w ?? 0), height: Number(raw.h ?? 0) };

    const fills = Array.isArray(raw.fills)
      ? cloneValue(raw.fills)
      : typeof raw.fill === 'string' && raw.fill.startsWith('#')
        ? [{ type: 'SOLID', color: raw.fill.toUpperCase(), visible: true, opacity: 1 }]
        : [];

    const strokes = Array.isArray(raw.strokes)
      ? cloneValue(raw.strokes)
      : typeof raw.stroke === 'string' && raw.stroke.startsWith('#')
        ? [{ type: 'SOLID', color: raw.stroke.toUpperCase(), width: Number(raw.strokeWidth ?? 1), visible: true }]
        : [];

    const effects = Array.isArray(raw.effects)
      ? cloneValue(raw.effects)
      : raw.effect && raw.effect !== 'None'
        ? [{ type: 'EFFECT', label: String(raw.effect), visible: true }]
        : [];

    const parentId = raw.parentId ?? null;
    const node = {
      id,
      documentId: page.documentId,
      pageId: page.id,
      type: mappedType,
      name: String(raw.name || 'Layer'),
      parentId,
      childIds: Array.isArray(raw.childIds) ? [...raw.childIds] : [],
      visible: typeof raw.visible === 'boolean' ? raw.visible : true,
      locked: typeof raw.locked === 'boolean' ? raw.locked : false,
      opacity: opacityVal,
      position,
      size,
      rotation: Number(raw.rotation ?? 0),
      fills,
      strokes,
      effects,
      metadata: raw.metadata
        ? cloneValue(raw.metadata)
        : {
            cornerRadius: Number(raw.radius ?? 0),
            clipContent: Boolean(raw.clipContent),
            blendMode: raw.blendMode || 'Normal',
            constraints: raw.constraints ? cloneValue(raw.constraints) : { horizontal: 'Left', vertical: 'Top' },
          },
      createdAt: raw.createdAt ?? now,
      updatedAt: raw.updatedAt ?? now,
    };

    if (mappedType === NODE_TYPES.TEXT) {
      node.text = deserializeTextNodeData({ ...raw, fills, metadata: node.metadata });
      node.fills = normalizeTextFills(fills, node.text.fills);
      node.metadata.text = node.text.characters;
    } else if (mappedType === NODE_TYPES.VECTOR && raw.vectorPath) {
      node.vectorPath = normalizeVectorPath(raw.vectorPath);
    } else if (mappedType === NODE_TYPES.COMPONENT) {
      node.componentId = typeof raw.componentId === 'string' ? raw.componentId.trim() : '';
      node.componentMeta = normalizeComponentMeta(raw.componentMeta);
    } else if (mappedType === NODE_TYPES.INSTANCE) {
      node.componentId = typeof raw.componentId === 'string' ? raw.componentId.trim() : '';
      node.overrides = normalizeOverrides(raw.overrides);
    }

    importedNodes.set(id, node);
    if (parentId === null) {
      rootIds.push(id);
    }
  }

  // Clear old nodes for this page and install imported nodes
  const removedNodeIds = [];
  for (const [nodeId, existing] of store.nodesById.entries()) {
    if (existing.pageId === page.id) {
      store.nodesById.delete(nodeId);
      removedNodeIds.push(nodeId);
    }
  }
  for (const [nodeId, node] of importedNodes.entries()) {
    store.nodesById.set(nodeId, node);
  }
  page.rootNodeIds = rootIds;
  page.updatedAt = now;

  removeCachedNodesFromStore(store, removedNodeIds);
  bumpStoreRevision(store, {
    docId: page.documentId,
    pageId: page.id,
    hierarchy: true,
    componentIndexDirty: true,
    componentDefDirty: true,
  });

  const check = validateStoreDocument(store, page.documentId);
  if (!check.valid) {
    throw new DocumentEngineError('INVALID_NODES_JSON', check.errors.join(' '), { errors: check.errors });
  }

  return cloneValue(page);
}
