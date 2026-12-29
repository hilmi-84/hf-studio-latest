import {
  DocumentEngineError,
  NODE_TYPES,
  isContainerNodeType,
  isValidNodeType,
} from './constants.js';
import { validateTextData } from '../../text-engine/src/index.js';
import { validateFill, validateVectorPath } from '../../graphics-engine/src/index.js';
import { validateComponentReferences } from './components.js';

export function assertNonEmptyString(value, fieldName, code = 'VALIDATION_ERROR') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DocumentEngineError(code, `${fieldName} must be a non-empty string.`, { fieldName, value });
  }
  return value.trim();
}

export function assertFiniteNumber(value, fieldName, { min = -Infinity, max = Infinity } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DocumentEngineError('INVALID_NUMBER', `${fieldName} must be a finite number.`, {
      fieldName,
      value,
    });
  }
  if (value < min || value > max) {
    throw new DocumentEngineError('OUT_OF_RANGE', `${fieldName} must be between ${min} and ${max}.`, {
      fieldName,
      value,
      min,
      max,
    });
  }
  return value;
}

export function assertPlainObject(value, fieldName) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DocumentEngineError('INVALID_OBJECT', `${fieldName} must be a plain object.`, {
      fieldName,
    });
  }
  return value;
}

export function validateNodeFields(node) {
  const errors = [];
  if (!node || typeof node !== 'object') {
    return ['Node record must be an object.'];
  }
  if (typeof node.id !== 'string' || node.id.trim() === '') {
    errors.push('Node id must be a non-empty string.');
  }
  if (!isValidNodeType(node.type)) {
    errors.push(`Invalid node type "${String(node.type)}" for node "${node.id}".`);
  }
  if (typeof node.name !== 'string' || node.name.trim() === '') {
    errors.push(`Node "${node.id}" must have a non-empty name.`);
  }
  if (typeof node.visible !== 'boolean') {
    errors.push(`Node "${node.id}" visible must be a boolean.`);
  }
  if (typeof node.locked !== 'boolean') {
    errors.push(`Node "${node.id}" locked must be a boolean.`);
  }
  if (typeof node.opacity !== 'number' || !Number.isFinite(node.opacity) || node.opacity < 0 || node.opacity > 1) {
    errors.push(`Node "${node.id}" opacity must be a finite number between 0 and 1.`);
  }
  if (
    !node.position ||
    typeof node.position.x !== 'number' ||
    !Number.isFinite(node.position.x) ||
    typeof node.position.y !== 'number' ||
    !Number.isFinite(node.position.y)
  ) {
    errors.push(`Node "${node.id}" position.x and position.y must be finite numbers.`);
  }
  if (
    !node.size ||
    typeof node.size.width !== 'number' ||
    !Number.isFinite(node.size.width) ||
    node.size.width < 0 ||
    typeof node.size.height !== 'number' ||
    !Number.isFinite(node.size.height) ||
    node.size.height < 0
  ) {
    errors.push(`Node "${node.id}" size.width and size.height must be non-negative finite numbers.`);
  }
  if (typeof node.rotation !== 'number' || !Number.isFinite(node.rotation)) {
    errors.push(`Node "${node.id}" rotation must be a finite number.`);
  }
  if (!Array.isArray(node.childIds)) {
    errors.push(`Node "${node.id}" childIds must be an array.`);
  }
  if (!Array.isArray(node.fills)) {
    errors.push(`Node "${node.id}" fills must be an array.`);
  } else {
    for (let i = 0; i < node.fills.length; i += 1) {
      const fillCheck = validateFill(node.fills[i]);
      if (!fillCheck.valid) {
        for (const err of fillCheck.errors) {
          errors.push(`Node "${node.id}" fills[${i}] ${err}`);
        }
      }
    }
  }
  if (!Array.isArray(node.strokes)) {
    errors.push(`Node "${node.id}" strokes must be an array.`);
  }
  if (!Array.isArray(node.effects)) {
    errors.push(`Node "${node.id}" effects must be an array.`);
  }
  if (node.type === NODE_TYPES.TEXT) {
    const textCheck = validateTextData(node.text);
    if (!textCheck.valid) {
      for (const err of textCheck.errors) {
        errors.push(`Node "${node.id}" ${err}`);
      }
    }
  }
  if (node.type === NODE_TYPES.VECTOR) {
    const vectorCheck = validateVectorPath(node.vectorPath);
    if (!vectorCheck.valid) {
      for (const err of vectorCheck.errors) {
        errors.push(`Node "${node.id}" ${err}`);
      }
    }
  }
  return errors;
}

/**
 * Validate an entire document, its pages, and its nested node hierarchy inside a store.
 * @param {{ documentsById: Map, pagesById: Map, nodesById: Map }} store
 * @param {string} documentId
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateStoreDocument(store, documentId) {
  const errors = [];
  const doc = store?.documentsById?.get(documentId);

  if (!doc) {
    return { valid: false, errors: [`Document "${documentId}" does not exist.`] };
  }

  if (typeof doc.id !== 'string' || doc.id.trim() === '') {
    errors.push('Document id must be a non-empty string.');
  }
  if (typeof doc.name !== 'string' || doc.name.trim() === '') {
    errors.push('Document name must be a non-empty string.');
  }
  if (typeof doc.schemaVersion !== 'number' || !Number.isInteger(doc.schemaVersion) || doc.schemaVersion < 1) {
    errors.push('Document schemaVersion must be a positive integer.');
  }
  if (!Array.isArray(doc.pageIds)) {
    errors.push('Document pageIds must be an array.');
  }

  const seenPageIds = new Set();
  const docPageIds = Array.isArray(doc.pageIds) ? doc.pageIds : [];

  for (const pageId of docPageIds) {
    if (seenPageIds.has(pageId)) {
      errors.push(`Duplicate pageId "${pageId}" in document "${doc.id}".`);
      continue;
    }
    seenPageIds.add(pageId);

    const page = store.pagesById.get(pageId);
    if (!page) {
      errors.push(`Page "${pageId}" listed in document "${doc.id}" is missing.`);
      continue;
    }
    if (page.documentId !== doc.id) {
      errors.push(`Page "${pageId}" has mismatched documentId "${page.documentId}".`);
    }
    if (!Array.isArray(page.rootNodeIds)) {
      errors.push(`Page "${pageId}" rootNodeIds must be an array.`);
      continue;
    }

    const seenRootIds = new Set();
    for (const rootId of page.rootNodeIds) {
      if (seenRootIds.has(rootId)) {
        errors.push(`Duplicate rootNodeId "${rootId}" on page "${pageId}".`);
      }
      seenRootIds.add(rootId);
      const rootNode = store.nodesById.get(rootId);
      if (!rootNode) {
        errors.push(`Root node "${rootId}" on page "${pageId}" is missing.`);
      } else if (rootNode.parentId !== null) {
        errors.push(`Root node "${rootId}" on page "${pageId}" must have parentId === null.`);
      } else if (rootNode.pageId !== pageId || rootNode.documentId !== doc.id) {
        errors.push(`Root node "${rootId}" has invalid page/document ownership.`);
      }
    }
  }

  if (doc.activePageId !== null && !seenPageIds.has(doc.activePageId)) {
    errors.push(`Document activePageId "${doc.activePageId}" is not in document.pageIds.`);
  }
  if (docPageIds.length > 0 && doc.activePageId === null) {
    errors.push('Document with pages must define a valid activePageId.');
  }

  const visitedFromPages = new Set();
  for (const [, node] of store.nodesById.entries()) {
    if (node.documentId !== doc.id) continue;
    errors.push(...validateNodeFields(node));

    if (!seenPageIds.has(node.pageId)) {
      errors.push(`Node "${node.id}" references missing or unowned pageId "${node.pageId}".`);
      continue;
    }

    if (node.parentId === node.id) {
      errors.push(`Node "${node.id}" cannot be its own parent.`);
    }

    if (node.parentId !== null) {
      const parent = store.nodesById.get(node.parentId);
      if (!parent) {
        errors.push(`Node "${node.id}" references missing parent "${node.parentId}".`);
      } else {
        if (parent.pageId !== node.pageId || parent.documentId !== node.documentId) {
          errors.push(`Node "${node.id}" parent "${parent.id}" belongs to a different page or document.`);
        }
        if (!isContainerNodeType(parent.type)) {
          errors.push(`Node "${parent.id}" of type "${parent.type}" cannot contain children.`);
        }
        if (!Array.isArray(parent.childIds) || !parent.childIds.includes(node.id)) {
          errors.push(`Parent "${parent.id}" is missing child "${node.id}" in childIds.`);
        }
      }
    } else {
      const page = store.pagesById.get(node.pageId);
      if (page && !page.rootNodeIds.includes(node.id)) {
        errors.push(`Top-level node "${node.id}" is missing from page "${page.id}" rootNodeIds.`);
      }
    }

    const seenChildren = new Set();
    for (const childId of node.childIds || []) {
      if (seenChildren.has(childId)) {
        errors.push(`Node "${node.id}" contains duplicate childId "${childId}".`);
      }
      seenChildren.add(childId);
      const child = store.nodesById.get(childId);
      if (!child) {
        errors.push(`Node "${node.id}" references missing child "${childId}".`);
      } else if (child.parentId !== node.id) {
        errors.push(`Child "${childId}" parentId "${child.parentId}" does not match "${node.id}".`);
      }
    }
  }

  // Detect cycles & unreachable nodes via DFS from page roots
  for (const pageId of docPageIds) {
    const page = store.pagesById.get(pageId);
    if (!page) continue;
    const stack = [...(page.rootNodeIds || [])];
    const activePath = new Set();

    function walk(nodeId, ancestors) {
      if (ancestors.has(nodeId)) {
        errors.push(`Cyclic parent relationship detected at node "${nodeId}".`);
        return;
      }
      if (visitedFromPages.has(nodeId)) {
        errors.push(`Node "${nodeId}" is referenced by multiple parents.`);
        return;
      }
      visitedFromPages.add(nodeId);
      const node = store.nodesById.get(nodeId);
      if (!node) return;
      const nextAncestors = new Set(ancestors);
      nextAncestors.add(nodeId);
      for (const childId of node.childIds || []) {
        walk(childId, nextAncestors);
      }
    }

    for (const rootId of stack) {
      walk(rootId, activePath);
    }
  }

  for (const [, node] of store.nodesById.entries()) {
    if (node.documentId === doc.id && !visitedFromPages.has(node.id)) {
      errors.push(`Node "${node.id}" is orphaned or part of an unreachable cycle.`);
    }
  }

  errors.push(...validateComponentReferences(store, doc.id));

  return { valid: errors.length === 0, errors };
}
