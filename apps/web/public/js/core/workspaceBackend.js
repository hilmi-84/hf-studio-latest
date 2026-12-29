import {
  createDocumentEngine,
  createEmptyDocument,
  validateSerializedDocument,
} from '/packages/document-engine/src/index.js';
import { renderPageTree } from '/packages/canvas-engine/src/index.js';
import {
  DEFAULT_EXPORT_BACKGROUND,
  EXPORT_FORMATS,
  buildHandoffBundle,
  buildPdfFromJpegBytes,
  generateSvgForExport,
  getExportFormatMeta,
  packageHandoffBundleAsZip,
  placeWebToFrameNodes,
  resolveExportOutputDimensions,
  sanitizeExportFileName,
} from '/packages/editor-core/src/index.js';
import { sanitizeSvgContent } from '/packages/shared/src/index.js';
import {
  DemoStorageError,
  createDemoIndexedDbStore,
  toUint8Array,
} from './demoIndexedDb.js';
import {
  base64ToUint8ArrayPure,
  buildDemoPackagePayload,
  uint8ArrayToBase64Pure,
  validateAndPrepareDemoPackageImport,
} from './demoPackage.js';
import { awaitPendingCustomFonts, loadCustomFonts } from './fontLoader.js';

function readProjectMetaDom() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const el = document.getElementById('hf-frame-project-meta');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function writeProjectMetaDom(patch) {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
  const el = document.getElementById('hf-frame-project-meta');
  if (!el) return null;
  let current = {};
  try {
    current = el.textContent ? JSON.parse(el.textContent) : {};
  } catch {
    current = {};
  }
  const next = { ...current, ...patch };
  el.textContent = JSON.stringify(next);
  return next;
}

function readCsrfToken() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return '';
  return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

function createBlankSnapshotFactory() {
  return ({ id, title } = {}) => {
    const tempEngine = createDocumentEngine();
    const doc = createEmptyDocument(tempEngine, {
      id,
      name: title || 'Untitled Demo',
      folder: 'Demo Workspace',
    });
    return JSON.parse(tempEngine.serializeDocument(doc.id));
  };
}

function readInitialStarterSnapshotFromDom() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') {
    return null;
  }
  const el = document.getElementById('hf-frame-initial-document');
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent);
  } catch {
    return null;
  }
}

function canvasToBlobPromise(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      try {
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const bytes = base64ToUint8ArrayPure(dataUrl);
        resolve(new Blob([bytes], { type: mimeType }));
      } catch (err) {
        reject(err);
      }
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to encode raster export image.'));
      }
    }, mimeType, quality);
  });
}

function collectExportRenderTree(engine, target) {
  const page = target.pageId ? engine.getPage(target.pageId) : null;
  const fullTree = target.pageId ? engine.getNodeTree(target.pageId) : [];
  if (target.kind === 'page' || target.nodeIds.length === 0) {
    return { page, renderTree: fullTree };
  }
  const idSet = new Set(target.nodeIds);
  const matched = [];
  const walk = (branches) => {
    for (const b of branches) {
      if (idSet.has(b?.node?.id)) {
        matched.push(b);
        continue;
      }
      walk(b.children || []);
    }
  };
  walk(fullTree);
  return { page, renderTree: matched };
}

export function triggerClientFileDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function createWorkspaceBackend({ state, bus } = {}) {
  const initialMeta = readProjectMetaDom() || {};
  const demoMode = Boolean(initialMeta.storageMode === 'demo' || initialMeta.isDemo === true);
  const idbStore = demoMode ? createDemoIndexedDbStore() : null;
  const objectUrlCache = new Map();
  let demoStorageAvailable = true;

  function isDemoMode() {
    return demoMode;
  }

  function getMeta() {
    const meta = readProjectMetaDom() || {};
    const projectKey = (typeof meta.id === 'string' && meta.id.trim())
      ? meta.id.trim()
      : (typeof meta.slug === 'string' && meta.slug.trim() ? meta.slug.trim() : '');
    return { ...meta, projectKey };
  }

  function revokeCachedAssetUrls(assetId = null) {
    if (assetId) {
      const url = objectUrlCache.get(assetId);
      if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
      objectUrlCache.delete(assetId);
      return;
    }
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of objectUrlCache.values()) {
        URL.revokeObjectURL(url);
      }
    }
    objectUrlCache.clear();
  }

  async function getAssetBytes(assetId) {
    if (!demoMode || !idbStore || !assetId) return null;
    const rec = await idbStore.getAsset(String(assetId).trim());
    return rec?.bytes ? toUint8Array(rec.bytes) : null;
  }

  async function getAssetObjectUrl(assetId) {
    if (!demoMode || !idbStore || !assetId) return null;
    const cleanId = String(assetId).trim();
    if (objectUrlCache.has(cleanId)) {
      return objectUrlCache.get(cleanId);
    }
    const rec = await idbStore.getAsset(cleanId);
    if (!rec?.bytes || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') {
      return null;
    }
    const blob = new Blob([toUint8Array(rec.bytes)], { type: rec.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(cleanId, url);
    return url;
  }

  async function loadCurrentDocumentFonts() {
    const docMeta = state?.engine?.getDocument?.(state?.documentId)?.metadata;
    const customFonts = Array.isArray(docMeta?.customFonts) ? docMeta.customFonts : [];
    if (customFonts.length === 0) return { loaded: 0, failed: 0 };

    return loadCustomFonts(customFonts, {
      baseUrl: '/api/assets',
      assetBytesLoader: demoMode ? (assetId) => getAssetBytes(assetId) : null,
      onLoad: () => {
        state?.canvasEngine?.requestRender?.();
        bus?.emit?.('fonts:loaded', { families: customFonts.map((f) => f.family) });
      },
    });
  }

  async function mountDemoRecord(record) {
    if (!record?.snapshot || !state?.engine) return null;
    revokeCachedAssetUrls();
    state.imageCache?.invalidate?.();
    state.textEditor?.cancelEdit?.();
    state.historyManager?.clear?.();

    const parsed = state.engine.deserializeDocument(record.snapshot);
    const nextDoc = parsed.document;
    state.documentId = nextDoc.id;
    state.activeProjectKey = record.id;
    state.selectionEngine?.setDocumentId?.(nextDoc.id);
    state.selectionEngine?.clear?.();
    state.canvasEngine?.setDocumentId?.(nextDoc.id);

    const activePageId = nextDoc.activePageId;
    if (activePageId) {
      const flat = state.engine.flattenNodeTree(activePageId);
      const firstFrame = flat.find((entry) => entry.node?.type === 'FRAME') || flat[0];
      if (firstFrame?.node?.id) {
        state.expandedIds?.add?.(firstFrame.node.id);
      }
      if (flat[0]?.node?.id) {
        state.selectionEngine?.select?.(flat[0].node.id);
      }
    }

    const cleanTitle = record.title || nextDoc.name || 'Untitled Demo';
    writeProjectMetaDom({
      id: record.id,
      slug: record.id,
      title: cleanTitle,
      revision: Number(record.revision || 1),
      activePageId: nextDoc.activePageId || '',
      thumbnailUrl: record.thumbnail?.dataBase64 || null,
      thumbnailRevision: Number(record.thumbnailRevision || 0),
    });

    const docNameEl = typeof document !== 'undefined' ? document.querySelector('[data-field="doc-name"]') : null;
    if (docNameEl) docNameEl.textContent = cleanTitle;
    if (typeof document !== 'undefined') document.title = `${cleanTitle} — HF Frame`;

    await loadCurrentDocumentFonts();

    const assets = demoStorageAvailable && idbStore ? await idbStore.listAssetsByDoc(record.id) : [];
    const imageAssets = assets
      .filter((a) => a.kind === 'image')
      .map((a) => ({
        id: a.id,
        documentId: a.docId,
        fileName: a.fileName,
        mimeType: a.mimeType,
        byteSize: a.byteSize,
        width: a.width,
        height: a.height,
        createdAt: a.createdAt,
      }));
    state.projectAssets = imageAssets;
    state.imageCache?.preloadAssets?.(imageAssets);

    bus?.emit?.('doc:title-synced', { id: record.id, title: cleanTitle });
    bus?.emit?.('assets:updated', { assets: imageAssets });
    bus?.emit?.('fonts:updated', { customFonts: nextDoc.metadata?.customFonts || [] });
    bus?.emit?.('layer:structure-changed', { action: 'mount-demo-doc', id: nextDoc.id });
    bus?.emit?.('page:changed', { pageId: nextDoc.activePageId });
    bus?.emit?.('zoom:fit');
    state.canvasEngine?.requestRender?.();
    return record;
  }

  async function hydrateDemoWorkspace() {
    if (!demoMode || !idbStore) return null;
    try {
      const starterTemplate = readInitialStarterSnapshotFromDom();
      const blankFactory = createBlankSnapshotFactory();
      const starterFactory = ({ id, title } = {}) => {
        if (starterTemplate) {
          const cloned = JSON.parse(JSON.stringify(starterTemplate));
          if (cloned?.document) {
            cloned.document.id = id || cloned.document.id;
            cloned.document.name = title || cloned.document.name || 'HF Frame Demo';
          }
          for (const page of cloned?.pages || []) {
            page.documentId = cloned.document.id;
            for (const node of page.nodes || []) {
              node.documentId = cloned.document.id;
            }
          }
          return cloned;
        }
        return blankFactory({ id, title: title || 'HF Frame Demo' });
      };

      const record = await idbStore.ensureStarterDocument({
        snapshotFactory: starterFactory,
        starterTitle: initialMeta.title || 'HF Frame Demo',
      });
      demoStorageAvailable = true;
      await mountDemoRecord(record);
      return record;
    } catch (err) {
      demoStorageAvailable = false;
      bus?.emit?.('toast:show', {
        message: err?.message || 'IndexedDB is unavailable; Demo changes remain in memory for this session.',
      });
      return null;
    }
  }

  async function saveDocument(snapshot, { expectedRevision = null, keepalive = false } = {}) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        return { ok: true, revision: Number(meta.revision || 1) + 1, title: snapshot?.document?.name || meta.title, localMemoryOnly: true };
      }
      const updated = await idbStore.saveDocumentSnapshot(meta.projectKey || state.documentId, snapshot, {
        title: snapshot?.document?.name || meta.title,
        expectedRevision,
      });
      writeProjectMetaDom({
        id: updated.id,
        slug: updated.id,
        title: updated.title,
        revision: updated.revision,
      });
      return {
        ok: true,
        revision: updated.revision,
        title: updated.title,
        storageMode: 'demo',
      };
    }

    const saveEndpoint = (typeof meta.saveEndpoint === 'string' && meta.saveEndpoint.startsWith('/api/'))
      ? meta.saveEndpoint
      : `/api/projects/${encodeURIComponent(meta.projectKey)}/document`;

    const response = await fetch(saveEndpoint, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': readCsrfToken(),
      },
      body: JSON.stringify({
        expectedRevision,
        snapshot,
      }),
      keepalive,
    });
    const payload = await response.json().catch(() => ({}));
    return {
      ok: response.ok,
      status: response.status,
      ...payload,
    };
  }

  async function renameDocument(nextTitle) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        writeProjectMetaDom({ title: nextTitle });
        return { ok: true, title: nextTitle };
      }
      const updated = await idbStore.renameDocument(meta.projectKey || state.documentId, nextTitle);
      writeProjectMetaDom({ title: updated.title, revision: updated.revision });
      return { ok: true, title: updated.title, revision: updated.revision };
    }

    const response = await fetch(`/api/projects/${encodeURIComponent(meta.projectKey)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': readCsrfToken(),
      },
      body: JSON.stringify({ title: nextTitle }),
    });
    const payload = await response.json().catch(() => ({}));
    const serverTitle = (
      typeof payload?.project?.title === 'string' && payload.project.title.trim()
        ? payload.project.title.trim()
        : (typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : nextTitle)
    );
    return {
      ok: response.ok,
      status: response.status,
      title: serverTitle,
      error: payload?.error,
      code: payload?.code,
    };
  }

  async function listFonts() {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        const doc = state.engine?.getDocument?.(state.documentId);
        return {
          ok: true,
          builtIn: [],
          custom: Array.isArray(doc?.metadata?.customFonts) ? doc.metadata.customFonts : [],
        };
      }
      const liveSnapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
      const data = await idbStore.listFonts(meta.projectKey || state.documentId, {
        snapshotOverride: liveSnapshot,
      });
      return { ok: true, ...data };
    }

    const res = await fetch(`/api/projects/${encodeURIComponent(meta.projectKey)}/fonts`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...data };
  }

  async function uploadFont({ fileName, family, weight, style, mimeType, bytes, dataBase64 } = {}) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB is unavailable for saving fonts locally.');
      }
      const rawBytes = bytes ? toUint8Array(bytes) : base64ToUint8ArrayPure(dataBase64);
      const liveSnapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
      const result = await idbStore.putFontAsset(meta.projectKey || state.documentId, {
        fileName,
        family,
        weight,
        style,
        mimeType,
        bytes: rawBytes,
        origin: 'upload',
        snapshotOverride: liveSnapshot,
      });
      writeProjectMetaDom({ revision: result.documentRecord?.revision || meta.revision });
      return {
        ok: true,
        font: result.font,
        customFonts: result.customFonts,
        deduplicated: result.deduplicated,
      };
    }

    const res = await fetch(`/api/projects/${encodeURIComponent(meta.projectKey)}/fonts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': readCsrfToken(),
      },
      body: JSON.stringify({
        fileName,
        family,
        weight,
        style,
        mimeType: mimeType || '',
        dataBase64,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...data };
  }

  async function removeFont(assetId) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB is unavailable.');
      }
      const liveSnapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
      const result = await idbStore.removeFont(meta.projectKey || state.documentId, assetId, {
        snapshotOverride: liveSnapshot,
      });
      revokeCachedAssetUrls(assetId);
      writeProjectMetaDom({ revision: result.documentRecord?.revision || meta.revision });
      return {
        ok: true,
        deleted: true,
        assetId,
        family: result.family,
        customFonts: result.customFonts,
      };
    }

    const res = await fetch(
      `/api/projects/${encodeURIComponent(meta.projectKey)}/fonts/${encodeURIComponent(assetId)}`,
      {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
      },
    );
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...data };
  }

  async function uploadImageAsset({ fileName, mimeType, bytes, dataBase64, width = null, height = null } = {}) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) {
        throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB is unavailable for saving images locally.');
      }
      const rawBytes = bytes ? toUint8Array(bytes) : base64ToUint8ArrayPure(dataBase64);
      const { asset } = await idbStore.putImageAsset(meta.projectKey || state.documentId, {
        fileName,
        mimeType,
        bytes: rawBytes,
        width,
        height,
      });
      return {
        ok: true,
        asset: {
          id: asset.id,
          documentId: asset.docId,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          byteSize: asset.byteSize,
          width: asset.width,
          height: asset.height,
          createdAt: asset.createdAt,
        },
      };
    }

    const res = await fetch(`/api/projects/${encodeURIComponent(meta.projectKey)}/assets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': readCsrfToken(),
      },
      body: JSON.stringify({
        fileName,
        mimeType,
        dataBase64,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...data };
  }

  async function listImageAssets() {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) return [];
      const rows = await idbStore.listAssetsByDoc(meta.projectKey || state.documentId);
      const out = [];
      for (const a of rows) {
        if (a.kind !== 'image') continue;
        const objectUrl = await getAssetObjectUrl(a.id);
        out.push({
          id: a.id,
          documentId: a.docId,
          fileName: a.fileName,
          mimeType: a.mimeType,
          byteSize: a.byteSize,
          width: a.width,
          height: a.height,
          url: objectUrl,
          createdAt: a.createdAt,
        });
      }
      return out;
    }

    if (!meta?.id || meta?.isSharedEditor) return [];
    const res = await fetch(`/api/projects/${encodeURIComponent(meta.id)}/assets`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.assets) ? data.assets : [];
  }

  async function saveThumbnail(payload) {
    const meta = getMeta();
    if (demoMode) {
      if (!demoStorageAvailable || !idbStore) return { ok: true };
      const thumb = await idbStore.saveThumbnail(meta.projectKey || state.documentId, payload);
      return { ok: true, thumbnail: thumb };
    }
    const response = await fetch(`/api/projects/${encodeURIComponent(meta.projectKey)}/thumbnail`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': readCsrfToken(),
      },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    return {
      ok: response.ok,
      status: response.status,
      ...body,
    };
  }

  async function exportTargetClientSide(engine, target, setting, { imageProvider = null } = {}) {
    await awaitPendingCustomFonts(2500);
    const meta = getExportFormatMeta(setting.format);
    if (!meta) throw new Error('Unsupported export format.');

    const fileName = sanitizeExportFileName(target.name || getMeta()?.title || 'Export', {
      suffix: setting.suffix,
      extension: meta.extension,
    });

    if (setting.format === EXPORT_FORMATS.SVG) {
      const svgString = generateSvgForExport(engine, target, setting);
      return {
        blob: new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' }),
        fileName,
        mimeType: 'image/svg+xml',
      };
    }

    const baseDims = resolveExportOutputDimensions(target.bounds, setting);
    const canvas = document.createElement('canvas');
    canvas.width = baseDims.width;
    canvas.height = baseDims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable for export.');

    const wantsBg = !setting.transparent || !meta.supportsTransparency;
    if (wantsBg) {
      ctx.fillStyle = setting.backgroundColor || DEFAULT_EXPORT_BACKGROUND;
      ctx.fillRect(0, 0, baseDims.width, baseDims.height);
    } else {
      ctx.clearRect(0, 0, baseDims.width, baseDims.height);
    }

    const bw = Math.max(1, target.bounds.width);
    const bh = Math.max(1, target.bounds.height);
    const uniformScale = Math.min(baseDims.width / bw, baseDims.height / bh);
    const drawW = bw * uniformScale;
    const drawH = bh * uniformScale;
    const padX = (baseDims.width - drawW) / 2;
    const padY = (baseDims.height - drawH) / 2;
    const { page, renderTree } = collectExportRenderTree(engine, target);

    renderPageTree(ctx, {
      page,
      tree: renderTree,
      documentEngine: engine,
      camera: {
        x: target.bounds.x - padX / uniformScale,
        y: target.bounds.y - padY / uniformScale,
        zoom: uniformScale,
      },
      viewport: {
        width: baseDims.width,
        height: baseDims.height,
        dpr: 1,
      },
      showFrameLabels: false,
      imageProvider,
    });

    if (setting.format === EXPORT_FORMATS.PDF) {
      const jpegBlob = await canvasToBlobPromise(canvas, 'image/jpeg', 0.92);
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      const pdfBytes = buildPdfFromJpegBytes({
        jpegBytes,
        pixelWidth: baseDims.width,
        pixelHeight: baseDims.height,
        pageWidthPt: target.bounds.width,
        pageHeightPt: target.bounds.height,
      });
      return {
        blob: new Blob([pdfBytes], { type: 'application/pdf' }),
        fileName,
        mimeType: 'application/pdf',
      };
    }

    const rasterMime = setting.format === EXPORT_FORMATS.JPEG ? 'image/jpeg' : 'image/png';
    const quality = Number.isFinite(setting.quality) ? setting.quality : 0.92;
    const blob = await canvasToBlobPromise(canvas, rasterMime, quality);
    return { blob, fileName, mimeType: rasterMime };
  }

  async function buildDemoHandoffZipBlob(engine, documentId, { pageId, nodeIds, projectTitle, assetsList = [] } = {}) {
    const meta = getMeta();
    const assetBytesMap = new Map();
    const includedAssetIds = new Set();
    let allDocAssets = assetsList;

    if (demoMode && idbStore && demoStorageAvailable) {
      const rows = await idbStore.listAssetsByDoc(meta.projectKey || documentId);
      allDocAssets = rows.map((r) => ({
        id: r.id,
        fileName: r.fileName,
        mimeType: r.mimeType,
        byteSize: r.byteSize,
        width: r.width,
        height: r.height,
      }));
      for (const r of rows) {
        if (r.bytes) {
          assetBytesMap.set(r.id, toUint8Array(r.bytes));
          includedAssetIds.add(r.id);
        }
      }
    }

    const bundle = buildHandoffBundle(engine, documentId, {
      pageId,
      nodeIds,
      assets: allDocAssets,
      includedAssetIds,
      projectTitle,
    });
    const zipBytes = packageHandoffBundleAsZip(bundle, assetBytesMap);
    return new Blob([zipBytes], { type: 'application/zip' });
  }

  async function listDemoDocuments() {
    if (!demoMode || !idbStore || !demoStorageAvailable) return [];
    return idbStore.listDocuments();
  }

  async function switchDemoDocument(docId) {
    if (!demoMode || !idbStore || !demoStorageAvailable) return null;
    await state?.autosave?.flushIfNeeded?.({ keepalive: false });
    const record = await idbStore.getDocument(docId);
    if (!record) throw new DemoStorageError('NOT_FOUND', 'Demo document not found.');
    await idbStore.setActiveDocumentId(record.id);
    return mountDemoRecord(record);
  }

  async function createBlankDemoDocument(title = 'Untitled Demo') {
    if (!demoMode || !idbStore || !demoStorageAvailable) return null;
    await state?.autosave?.flushIfNeeded?.({ keepalive: false });
    const factory = createBlankSnapshotFactory();
    const record = await idbStore.createBlankDocument({
      title,
      snapshotFactory: factory,
      setActive: true,
    });
    return mountDemoRecord(record);
  }

  async function duplicateDemoDocument(docId) {
    if (!demoMode || !idbStore || !demoStorageAvailable) return null;
    await state?.autosave?.flushIfNeeded?.({ keepalive: false });
    const dup = await idbStore.duplicateDocument(docId);
    return dup;
  }

  async function deleteDemoDocument(docId) {
    if (!demoMode || !idbStore || !demoStorageAvailable) return null;
    const starterFactory = createBlankSnapshotFactory();
    const res = await idbStore.deleteDocument(docId, { snapshotFactory: starterFactory });
    if (res.activeDocument && res.activeDocument.id !== state.documentId) {
      await mountDemoRecord(res.activeDocument);
    }
    return res;
  }

  async function exportActiveDemoPackage() {
    if (!demoMode || !idbStore) {
      throw new DemoStorageError('INVALID_MODE', 'Package export is for Demo Workspace documents.');
    }
    await state?.autosave?.flushIfNeeded?.({ keepalive: false });
    const meta = getMeta();
    const docId = meta.projectKey || state.documentId;
    const snapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
    let docRecord = demoStorageAvailable ? await idbStore.getDocument(docId) : null;
    if (!docRecord) {
      docRecord = {
        id: state.documentId,
        title: snapshot?.document?.name || meta.title || 'Demo Document',
        snapshot,
      };
    } else {
      docRecord = { ...docRecord, snapshot, title: snapshot?.document?.name || docRecord.title };
    }
    const assetRecords = demoStorageAvailable ? await idbStore.listAssetsByDoc(docRecord.id) : [];
    const pkg = await buildDemoPackagePayload({ docRecord, assetRecords });
    const fileName = sanitizeExportFileName(pkg.title || 'demo-document', { extension: 'hf-frame.json' });
    const blob = new Blob([`${JSON.stringify(pkg, null, 2)}\n`], { type: 'application/json' });
    triggerClientFileDownload(blob, fileName);
    return { pkg, fileName };
  }

  async function importDemoPackageFromText(rawJsonText) {
    if (!demoMode || !idbStore || !demoStorageAvailable) {
      throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB must be available to import a Demo package.');
    }
    await state?.autosave?.flushIfNeeded?.({ keepalive: false });
    const prepared = await validateAndPrepareDemoPackageImport(rawJsonText, {
      validateSerializedDocument,
      sanitizeSvgContent,
    });
    const record = await idbStore.importPreparedPackage(prepared, { setActive: true });
    await mountDemoRecord(record);
    return record;
  }

  async function commitDemoWebToFramePackage(packagePayload, { mode = 'new-document', title = 'Web Import' } = {}) {
    if (!demoMode || !idbStore || !demoStorageAvailable) {
      throw new DemoStorageError('INDEXEDDB_UNAVAILABLE', 'IndexedDB is unavailable for saving Web to Frame imports locally.');
    }
    const assetsList = Array.isArray(packagePayload?.assets) ? packagePayload.assets : [];
    const fontsList = Array.isArray(packagePayload?.fonts) ? packagePayload.fonts : [];
    const assetIdMap = new Map();

    const saveBinaryAssetsAndFontsIntoDoc = async (targetDocId, targetSnapshot) => {
      const addedImages = [];
      const addedFonts = [];

      for (const img of assetsList) {
        if (!img?.dataBase64) continue;
        const bytes = base64ToUint8ArrayPure(img.dataBase64);
        const { asset } = await idbStore.putImageAsset(targetDocId, {
          fileName: img.fileName || 'web-asset.png',
          mimeType: img.mimeType || '',
          bytes,
          width: img.width ?? null,
          height: img.height ?? null,
        });
        assetIdMap.set(img.assetId || img.id, asset.id);
        addedImages.push({
          id: asset.id,
          documentId: targetDocId,
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          byteSize: asset.byteSize,
          width: asset.width,
          height: asset.height,
        });
      }

      for (const font of fontsList) {
        if (!font?.dataBase64) continue;
        const bytes = base64ToUint8ArrayPure(font.dataBase64);
        const res = await idbStore.putFontAsset(targetDocId, {
          fileName: font.fileName || `${font.family || 'font'}.woff2`,
          family: font.family,
          weight: font.weight || '400',
          style: font.style || 'normal',
          mimeType: font.mimeType || '',
          unicodeRange: font.unicodeRange || '',
          origin: 'web-to-frame',
          bytes,
          snapshotOverride: targetSnapshot,
        });
        if (font.assetId && res?.font?.assetId) {
          assetIdMap.set(font.assetId, res.font.assetId);
        }
        if (res?.font) addedFonts.push(res.font);
        if (res?.customFonts && targetSnapshot?.document) {
          targetSnapshot.document.metadata = {
            ...(targetSnapshot.document.metadata || {}),
            customFonts: res.customFonts,
          };
        }
      }

      return { addedImages, addedFonts };
    };

    const remapSnapshotAssetIds = (snapshot, targetDocId) => {
      if (snapshot?.document) {
        snapshot.document.id = targetDocId;
      }
      for (const page of snapshot?.pages || []) {
        page.documentId = targetDocId;
        for (const node of page?.nodes || []) {
          node.documentId = targetDocId;
          for (const fill of node.fills || []) {
            if (fill?.type === 'IMAGE' && fill.assetId && assetIdMap.has(fill.assetId)) {
              fill.assetId = assetIdMap.get(fill.assetId);
            }
          }
        }
      }
      if (Array.isArray(snapshot?.document?.metadata?.customFonts)) {
        snapshot.document.metadata.customFonts = snapshot.document.metadata.customFonts.map((f) => ({
          ...f,
          assetId: assetIdMap.get(f.assetId) || f.assetId,
        }));
      }
    };

    if (mode === 'current-page') {
      const targetDocId = getMeta().projectKey || state.documentId;
      const liveSnapshot = JSON.parse(state.engine.serializeDocument(state.documentId));
      const { addedImages, addedFonts } = await saveBinaryAssetsAndFontsIntoDoc(targetDocId, liveSnapshot);

      const importedPagesNodes = JSON.parse(JSON.stringify(packagePayload.importedPagesNodes || []));
      for (const pg of importedPagesNodes) {
        for (const node of pg.nodes || []) {
          for (const fill of node.fills || []) {
            if (fill?.type === 'IMAGE' && fill.assetId && assetIdMap.has(fill.assetId)) {
              fill.assetId = assetIdMap.get(fill.assetId);
            }
          }
        }
      }

      if (addedImages.length > 0) {
        state.projectAssets = [...addedImages, ...(state.projectAssets || [])];
        state.imageCache?.preloadAssets?.(addedImages);
        bus?.emit?.('assets:updated', { assets: state.projectAssets });
      }
      if (addedFonts.length > 0) {
        const doc = state.engine?.getDocument?.(state.documentId);
        const existingFonts = Array.isArray(doc?.metadata?.customFonts) ? doc.metadata.customFonts : [];
        const merged = [...existingFonts];
        for (const f of addedFonts) {
          if (!merged.some((x) => x.assetId === f.assetId)) merged.push(f);
        }
        if (doc) {
          state.engine.updateDocument(state.documentId, {
            metadata: {
              ...(doc.metadata || {}),
              customFonts: merged,
            },
          });
        }
        await loadCurrentDocumentFonts();
        bus?.emit?.('fonts:updated', { fonts: merged });
      }

      const activeDoc = state.engine?.getDocument?.(state.documentId);
      const anchor = typeof state.getViewportCenterDocPoint === 'function'
        ? state.getViewportCenterDocPoint()
        : { x: 100, y: 100 };

      const placed = placeWebToFrameNodes({
        documentEngine: state.engine,
        documentId: state.documentId,
        targetPageId: activeDoc?.activePageId,
        importedPagesNodes,
        anchorPosition: {
          x: Math.round((anchor?.x ?? 100) - 200),
          y: Math.round((anchor?.y ?? 100) - 120),
        },
        historyManager: state.historyManager,
        selectionEngine: state.selectionEngine,
      });

      if (placed.placed) {
        state.canvasEngine?.requestRender?.();
        bus?.emit?.('layer:structure-changed', { action: 'web-to-frame', ids: placed.nodeIds });
        bus?.emit?.('tool:select', { tool: 'move' });
        await state.autosave?.flushIfNeeded?.({ keepalive: false });
      }
      return { mode: 'current-page', placed };
    }

    // mode === 'new-document'
    const cleanTitle = String(title || packagePayload?.defaultTitle || 'Web Import').trim().slice(0, 120) || 'Web Import';
    const rawSnapshot = JSON.parse(JSON.stringify(packagePayload.snapshot));
    const blankFactory = () => rawSnapshot;
    const createdDoc = await idbStore.createBlankDocument({
      title: cleanTitle,
      snapshotFactory: blankFactory,
      setActive: true,
    });
    await saveBinaryAssetsAndFontsIntoDoc(createdDoc.id, rawSnapshot);
    remapSnapshotAssetIds(rawSnapshot, createdDoc.id);
    rawSnapshot.document.name = cleanTitle;
    if (Array.isArray(packagePayload.missingFonts)) {
      rawSnapshot.document.metadata = {
        ...(rawSnapshot.document.metadata || {}),
        missingFonts: packagePayload.missingFonts,
      };
    }
    const savedDoc = await idbStore.saveDocumentSnapshot(createdDoc.id, rawSnapshot, { title: cleanTitle });
    await mountDemoRecord(savedDoc);
    return { mode: 'new-document', record: savedDoc };
  }

  return {
    isDemoMode,
    isDemoStorageAvailable: () => demoStorageAvailable,
    getMeta,
    updateMeta: writeProjectMetaDom,
    hydrateDemoWorkspace,
    mountDemoRecord,
    loadCurrentDocumentFonts,
    saveDocument,
    renameDocument,
    listFonts,
    uploadFont,
    removeFont,
    uploadImageAsset,
    listImageAssets,
    getAssetBytes,
    getAssetObjectUrl,
    saveThumbnail,
    exportTargetClientSide,
    buildDemoHandoffZipBlob,
    listDemoDocuments,
    switchDemoDocument,
    createBlankDemoDocument,
    duplicateDemoDocument,
    deleteDemoDocument,
    exportActiveDemoPackage,
    importDemoPackageFromText,
    commitDemoWebToFramePackage,
    getBannerDismissed: () => (idbStore ? idbStore.getPref('demoBannerDismissed') : Promise.resolve(true)),
    setBannerDismissed: (val) => (idbStore ? idbStore.setPref('demoBannerDismissed', Boolean(val)) : Promise.resolve(false)),
  };
}
