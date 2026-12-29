export const EDITOR_CORE_INFO = {
  packageName: '@hf-fig/editor-core',
  stage: 'STAGE-14.2',
  status: 'active',
};

export {
  MIN_NODE_SIZE,
  ROTATION_SNAP_STEP,
  SELECTION_HANDLE_IDS,
  degToRad,
  radToDeg,
  roundCoord,
  normalizeAngle,
  normalizeAngle360,
  rotatePointAround,
  getNodeCenter,
  getNodeCorners,
  getRectBoundsFromPoints,
  getNodeAABB,
  rectsIntersect,
  intersectRects,
  isPointInRect,
  segmentsIntersect,
  isPointInPolygon,
  rectIntersectsPolygon,
  rectIntersectsSegment,
  clampMinSize,
  computeResizedLocalRect,
} from './selection/transformMath.js';

export {
  computeSelectionBounds,
  getSelectionHandlePoints,
  isPointInSelectionBounds,
  getResizeHandleCursor,
  getHandleCursor,
} from './selection/selectionBounds.js';

export {
  CURSOR_SIZE,
  CURSOR_HOTSPOT,
  getResizeCursorAngle,
  buildResizeCursorSvg,
  buildRotateCursorSvg,
  buildSvgCursorValue,
  getCustomResizeCursor,
  getCustomRotateCursor,
  getCustomHandleCursor,
  clearCustomCursorCache,
} from './selection/cursorSystem.js';

export {
  SELECTION_MODES,
  createSelectionState,
  cloneSelectionState,
  getActivePageId,
  isNodeSelectable,
  filterValidNodeIds,
  areIdListsEqual,
} from './selection/selectionState.js';

export {
  resolveNodesByIds,
  resolveReadonlyNodesByIds,
  buildSelectionSnapshot,
  applySelectSingle,
  applyReplaceSelection,
  applyAddToSelection,
  applyRemoveFromSelection,
  applyToggleSelection,
  applyClearSelection,
  applyReconcileSelection,
  collectTransformTargetIds,
  nudgeSelectedNodes,
} from './selection/selectionOperations.js';

export {
  DEFAULT_OVERLAY_INSETS,
  OVERLAY_LABEL_GAP,
  OVERLAY_BADGE_GAP,
  rectsOverlap,
  formatOverlayDimension,
  buildSelectionLayerLabel,
  computeSelectionOverlayLayout,
} from './selection/overlayLayout.js';

export {
  DEFAULT_SNAP_THRESHOLD_PX,
  DEFAULT_MAX_GUIDE_CANDIDATES,
  resolveCommonParentId,
  collectAlignmentCandidates,
  computeSmartGuides,
} from './selection/smartGuides.js';

export {
  normalizeMarqueeRect,
  selectNodesInMarquee,
} from './selection/marqueeSelection.js';

export {
  beginMoveOperation,
  updateMoveOperation,
  commitMoveOperation,
  cancelMoveOperation,
} from './selection/moveOperation.js';

export {
  isValidResizeHandle,
  computeAspectLockedLocalRect,
  beginResizeOperation,
  updateResizeOperation,
  commitResizeOperation,
  cancelResizeOperation,
} from './selection/resizeOperation.js';

export {
  beginRotateOperation,
  updateRotateOperation,
  commitRotateOperation,
  cancelRotateOperation,
} from './selection/rotateOperation.js';

export {
  ENDPOINT_KEYS,
  ENDPOINT_SNAP_STEP_DEG,
  MIN_LINE_LENGTH,
  isLineNode,
  isArrowNode,
  isValidEndpointKey,
  getLineEndpointsInDoc,
  computeUpdatedLineFromEndpoints,
  beginEndpointOperation,
  updateEndpointOperation,
  commitEndpointOperation,
  cancelEndpointOperation,
} from './selection/endpointOperation.js';

export { createSelectionEngine } from './selection/selectionEngine.js';

export {
  getAncestorIds,
  isAncestorLocked,
  isEffectivelyLocked,
  isAncestorHidden,
  isEffectivelyHidden,
  isDescendantOf,
  validateLayerName,
  computeLayerDropPlan,
  executeLayerDrop,
} from './layers/layerOperations.js';

export {
  DRAWING_TOOL_IDS,
  DEFAULT_MIN_DRAW_SIZE,
  LINE_SNAP_STEP_DEG,
  isDrawingTool,
  getDrawingToolSpec,
  computeDrawnGeometry,
  isValidDrawnGeometry,
  getNextDrawnLayerName,
  buildDrawnNodeInput,
  buildDraftPreviewNode,
  createDrawingSession,
} from './drawing/drawingOperations.js';

export {
  DEFAULT_FILL_COLOR,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
  MIXED_VALUE,
  PROPERTY_KEYS,
  PROPERTY_LABELS,
  normalizeHexColor,
  parseFiniteInput,
  formatPropertyNumber,
  supportsProperty,
  getPrimarySolidFill,
  getPrimaryStroke,
  getNodeProperty,
  isNodePropertyLocked,
  getSharedPropertyState,
  getSharedPropertyStates,
  clampPropertyValue,
  capturePropertySnapshot,
  restorePropertySnapshot,
  computeScrubbedValue,
  applyPropertyUpdate,
} from './properties/propertyOperations.js';

export {
  DEFAULT_HISTORY_LIMIT,
  DEFAULT_NUDGE_COALESCE_MS,
  HISTORY_COMMAND_TYPES,
  HISTORY_INFO,
  PATCHABLE_NODE_FIELDS,
  HistoryError,
  applyDocumentPatchSnapshot,
  applyNodePatchSnapshots,
  applyPagePatchSnapshot,
  areHistoryValuesEqual,
  captureDocumentPatchSnapshot,
  captureNodePatchSnapshots,
  capturePagePatchSnapshot,
  captureSubtreeSnapshot,
  cloneHistoryValue,
  collectSubtreeSnapshotIds,
  convertPropertySnapshotToPatches,
  filterRootNodeIds,
  getNodeSiblingIndex,
  hasPatchSnapshotChanges,
  restoreSubtreeSnapshots,
  createCompositeCommand,
  createDeleteSubtreeCommand,
  createDocumentPatchCommand,
  createHierarchyMoveCommand,
  createHistoryCommand,
  createInsertSubtreeCommand,
  createNodePatchCommand,
  createPagePatchCommand,
  createTransactionController,
  createHistoryManager,
  recordCreateNode,
  recordDeletedSubtrees,
  recordDocumentPatchIfChanged,
  recordDuplicateNode,
  recordHierarchyChange,
  recordNodePatchIfChanged,
  recordPagePatchIfChanged,
  recordPasteNodes,
} from './history/index.js';

export {
  PEN_CLOSE_SNAP_RADIUS,
  createPenDraftSession,
  commitVectorPathEdit,
  deleteVectorAnchor,
  insertVectorAnchorOnEdge,
  moveVectorAnchor,
  moveVectorHandle,
  setVectorAnchorType,
  toggleContourClosed,
} from './vector/vectorEditSession.js';

export {
  canPerformBooleanOperation,
  executeBooleanOperation,
  toggleNodeAsMask,
  convertShapeToVector,
  setPrimaryFillType,
  updatePrimaryFill,
} from './graphics/graphicsOperations.js';

export {
  ComponentOperationError,
  buildComponentSummaryList,
  countInstanceOverrides,
  createComponentFromSelection,
  createInstanceFromComponent,
  deleteComponentSafely,
  deleteLayersSafely,
  detachInstance,
  inspectLayerDeletionImpact,
  resetInstanceOverride,
  resolveEffectiveNode,
  setInstanceOverride,
  updateComponentMeta,
} from './components/componentOperations.js';

export {
  PageOperationError,
  createPageWithHistory,
  deletePageSafely,
  duplicatePageWithHistory,
  getNextDefaultPageName,
  getNextDuplicatePageName,
  inspectPageDeletionImpact,
  renamePageWithHistory,
  reorderPagesWithHistory,
  validatePageName,
} from './pages/pageOperations.js';

export {
  SIDEBAR_SEARCH_FILTERS,
  classifySearchNode,
  extractImageSearchMeta,
  extractNodeTextContent,
  getShapeSearchInfo,
  getSidebarSearchFilterMeta,
  hasImageFill,
  normalizeSidebarSearchFilter,
  searchDocumentContent,
} from './search/sidebarSearch.js';

export {
  PROTOTYPE_TRIGGERS,
  PROTOTYPE_TRIGGER_OPTIONS,
  PROTOTYPE_ACTIONS,
  PROTOTYPE_ACTION_OPTIONS,
  PROTOTYPE_TRANSITIONS,
  PROTOTYPE_TRANSITION_OPTIONS,
  PROTOTYPE_DIRECTIONS,
  PROTOTYPE_DIRECTION_OPTIONS,
  PREVIEW_VIEWPORTS,
  DEFAULT_TRANSITION_DURATION_MS,
  MIN_TRANSITION_DURATION_MS,
  MAX_TRANSITION_DURATION_MS,
  MAX_FLOW_NAME_LENGTH,
  isDirectionalTransition,
  isValidTrigger,
  isValidAction,
  isValidTransition,
  isValidDirection,
  sanitizeExternalUrl,
  clampTransitionDuration,
  normalizeTransition,
  normalizeOverlayPosition,
  normalizeInteraction,
  getNodeInteractions,
  getDocumentFlows,
  isTopLevelFrameNode,
  listPageFrames,
  listDocumentFrames,
  listPageScrollTargets,
  isDuplicateInteraction,
  validateInteractionTarget,
  setNodeInteractions,
  addInteractionToNode,
  updateNodeInteraction,
  removeNodeInteraction,
  getNextFlowName,
  createPrototypeFlow,
  updatePrototypeFlow,
  deletePrototypeFlow,
  collectPagePrototypeConnections,
  computeConnectionCurve,
  findEnclosingTopLevelFrame,
  resolvePreviewFlows,
  reconcileFlowsAfterDeletion,
  cleanupDanglingPrototypeReferences,
  PROTOTYPE_SCROLL_MODES,
  PROTOTYPE_SCROLL_OPTIONS,
  normalizePrototypeScroll,
  getFramePrototypeScroll,
  setFramePrototypeScroll,
  computeFrameScrollBounds,
} from './prototype/prototypeOperations.js';

export {
  EXPORT_FORMATS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_SCALE_OPTIONS,
  MAX_EXPORT_SCALE,
  MIN_EXPORT_SCALE,
  MAX_EXPORT_DIMENSION_PX,
  DEFAULT_EXPORT_BACKGROUND,
  DEFAULT_JPEG_QUALITY,
  getExportFormatMeta,
  normalizeExportFormat,
  clampExportScale,
  normalizeExportColor,
  normalizeExportSetting,
  getNodeExportSettings,
  setNodeExportSettings,
  getPageExportSettings,
  setPageExportSettings,
  sanitizeExportFileName,
  computeExportBoundsForNodes,
  resolveExportOutputDimensions,
  resolveExportTarget,
  generateSvgForExport,
  buildPdfFromJpegBytes,
} from './export/exportOperations.js';

export {
  CLIPBOARD_SCHEMA_VERSION,
  DEFAULT_CLIPBOARD_OFFSET,
  computeClipboardBounds,
  copySelectionToClipboard,
  duplicateSelection,
  pasteFromClipboard,
} from './clipboard/clipboardOperations.js';

export {
  ACCEPTED_CLIPBOARD_IMAGE_MIMES,
  MAX_IMPORT_IMAGE_BYTES,
  SUPPORTED_IMPORT_IMAGE_MIMES,
  computeImportedImagePlacements,
  deriveImageLayerName,
  detectClientImageMimeFromBytes,
  extractRasterDimensionsFromBytes,
  normalizeDeclaredImageMime,
  placeImportedImageLayers,
  uint8ArrayToBase64,
  validateAndPrepareClientImageBytes,
} from './assets/imageImportOperations.js';

export {
  CROP_ASPECT_PRESETS,
  CROP_HANDLE_IDS,
  applyCropAspectRatio,
  buildCroppedFills,
  commitImageCrop,
  computeFullImageRectInNodeLocal,
  computeUndistortedNodeSize,
  deriveInitialCropFromFill,
  getPrimaryImageFill,
  isCroppableImageNode,
  panCropImage,
  resizeCropHandle,
} from './image/imageCropOperations.js';

export {
  buildZipArchive,
  computeCrc32,
  normalizeZipEntryName,
  parseZipArchive,
} from './dev/zipBuilder.js';

export {
  extractNodeInspection,
  formatColorForCss,
  formatGradientForCss,
  formatShadowForCss,
  resolveNodeForDev,
} from './dev/devInspectorModel.js';

export {
  computeDevMeasurements,
} from './dev/devMeasurements.js';

export {
  extractDesignTokens,
  formatTokensCss,
} from './dev/devTokens.js';

export {
  escapeCssIdent,
  escapeCssString,
  escapeHtml,
  escapeHtmlAttr,
  generateCssCode,
  generateEjsCode,
  generateHtmlCode,
  sanitizeHandoffUrl,
} from './dev/devCodeGenerators.js';

export {
  HANDOFF_FORMAT_VERSION,
  buildHandoffBundle,
  packageHandoffBundleAsZip,
} from './dev/devHandoffPackage.js';

export {
  DIAGNOSTIC_CATEGORIES,
  UNSUPPORTED_CSS_FEATURES,
  UNSUPPORTED_INTERACTIVE_TAGS,
  WEB_TO_FRAME_LIMITS,
  WEB_TO_FRAME_VIEWPORTS,
  analyzeResponsiveComparison,
  extractCssBackgroundUrls,
  extractPrimaryBorder,
  mapCssFontFamily,
  normalizeCssFontWeight,
  parseCssBoxShadows,
  parseCssColor,
  parseCssLinearGradient,
  parseCssUniformBorderRadius,
  parsePx,
  placeWebToFrameNodes,
  reconstructWebToFrameDocument,
  rgbTupleToHex,
} from './webToFrame/index.js';

export {
  collectDocumentMissingFonts,
  descriptorKey,
  doesFontDescriptorMatch,
  findMatchingCustomFont,
  findMatchingCustomFonts,
  getTextNodeMissingFonts,
  getTextRangeMissingFonts,
  isBuiltInOrGenericFontFamily,
  isFontDescriptorAvailable,
  isTextNodeLockedByMissingFont,
  isTextRangeLockedByMissingFont,
  normalizeFontFamilyKey,
  normalizeFontStyleKey,
  normalizeTargetFontWeight,
  parseWeightRange,
} from '../../text-engine/src/missingFonts.js';


