export {
  DOCUMENT_SCHEMA_VERSION,
  DocumentEngineError,
  NODE_TYPES,
  cloneValue,
  generateId,
  getRegisteredNodeTypes,
  isContainerNodeType,
  isValidNodeType,
  registerNodeType,
} from './constants.js';

export {
  validateStoreDocument,
} from './validation.js';

export {
  deserializeDocument,
  exportPageNodesJson,
  importPageNodesJson,
  migrateDocumentSchema,
  serializeDocument,
  validateSerializedDocument,
} from './serialization.js';

export {
  cloneDocument,
  createDocument,
  createDocumentEngine,
  createNode,
  createPage,
  deleteDocument,
  deleteNode,
  deletePage,
  duplicateNode,
  duplicateNodes,
  duplicatePage,
  findNode,
  flattenNodeTree,
  getChildren,
  getDocument,
  getNode,
  getNodeTree,
  getPage,
  getReadonlyDocument,
  getReadonlyFlatNodeTree,
  getReadonlyNode,
  getReadonlyNodeTree,
  getReadonlyPage,
  moveNode,
  renameDocument,
  renameNode,
  renamePage,
  reorderNode,
  reparentNode,
  reorderPages,
  setActivePage,
  updateDocument,
  updateNode,
  updatePage,
  validateDocument,
} from './engine.js';

export {
  createEmptyDocument,
  createInitialDocument,
} from './initialDocument.js';

export {
  OVERRIDABLE_INNER_KEYS,
  OVERRIDABLE_ROOT_KEYS,
  applyOverridePatchToNode,
  collectComponentOverrideAssetIds,
  collectReferencedComponentIdsInSubtree,
  findEnclosingComponentInStore,
  findInstancesOfComponentInStore,
  findMainComponentByIdInStore,
  flattenResolvedInstanceChildren,
  generateComponentId,
  isComponentNode,
  isInstanceNode,
  isValidOverridePathInStore,
  listComponentsInStore,
  normalizeComponentMeta,
  normalizeOverrides,
  remapOverrideNodePaths,
  resolveInstanceTreeInStore,
  resolveInstanceTreeReadonlyInStore,
  validateComponentReferences,
  wouldCreateComponentCycleInStore,
} from './components.js';

export const DOCUMENT_ENGINE_INFO = {
  packageName: '@hf-fig/document-engine',
  stage: 'STAGE-14',
  status: 'active',
};
