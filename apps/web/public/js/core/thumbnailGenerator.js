import { createDocumentEngine } from '/packages/document-engine/src/index.js';
import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_WEBP_QUALITY,
  THUMBNAIL_WIDTH,
  createThumbnailScheduler,
  renderSnapshotThumbnail,
} from '/packages/canvas-engine/src/index.js';
import { awaitPendingCustomFonts } from './fontLoader.js';

function estimateDataUriBytes(dataUrl) {
  if (typeof dataUrl !== 'string') return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1).trim();
  if (!b64) return 0;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function encodeCanvasToThumbnailPayload(
  canvas,
  {
    quality = THUMBNAIL_WEBP_QUALITY,
    maxBytes = THUMBNAIL_MAX_BYTES,
  } = {},
) {
  if (!canvas || typeof canvas.toDataURL !== 'function') {
    return null;
  }

  let dataUrl = '';
  let mimeType = 'image/webp';

  try {
    dataUrl = canvas.toDataURL('image/webp', quality);
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/webp;base64,')) {
      mimeType = 'image/png';
      dataUrl = canvas.toDataURL('image/png');
    }
  } catch {
    try {
      mimeType = 'image/png';
      dataUrl = canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  if (typeof dataUrl !== 'string') return null;
  if (!dataUrl.startsWith('data:image/webp;base64,') && !dataUrl.startsWith('data:image/png;base64,')) {
    return null;
  }

  let byteSize = estimateDataUriBytes(dataUrl);
  if (byteSize <= 0) return null;

  if (byteSize > maxBytes && mimeType === 'image/webp') {
    for (const fallbackQuality of [0.68, 0.54]) {
      try {
        const retried = canvas.toDataURL('image/webp', fallbackQuality);
        if (typeof retried === 'string' && retried.startsWith('data:image/webp;base64,')) {
          const retriedBytes = estimateDataUriBytes(retried);
          if (retriedBytes > 0 && retriedBytes <= maxBytes) {
            dataUrl = retried;
            byteSize = retriedBytes;
            break;
          }
        }
      } catch {
        break;
      }
    }
  }

  if (byteSize > maxBytes) {
    return null;
  }

  return {
    dataBase64: dataUrl,
    mimeType,
    byteSize,
    width: canvas.width || THUMBNAIL_WIDTH,
    height: canvas.height || THUMBNAIL_HEIGHT,
  };
}

export function generateThumbnailPayloadFromSnapshot(
  snapshotOrJson,
  {
    width = THUMBNAIL_WIDTH,
    height = THUMBNAIL_HEIGHT,
    quality = THUMBNAIL_WEBP_QUALITY,
    maxBytes = THUMBNAIL_MAX_BYTES,
    canvasFactory = null,
    imageProvider = null,
  } = {},
) {
  const createCanvas = canvasFactory || (() => {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return null;
    }
    return document.createElement('canvas');
  });

  const canvas = createCanvas();
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;

  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx) return null;

  const renderResult = renderSnapshotThumbnail(ctx, snapshotOrJson, {
    createEngine: createDocumentEngine,
    width,
    height,
    imageProvider: typeof imageProvider === 'function' ? imageProvider : null,
  });

  const encoded = encodeCanvasToThumbnailPayload(canvas, { quality, maxBytes });
  if (!encoded) return null;

  return {
    ...encoded,
    empty: renderResult.empty,
    renderedNodes: renderResult.renderedNodes,
  };
}

function readProjectMeta() {
  const el = typeof document !== 'undefined'
    ? document.getElementById('hf-frame-project-meta')
    : null;
  if (!el || !el.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent);
    const projectKey = (typeof parsed?.id === 'string' && parsed.id.trim() !== '')
      ? parsed.id.trim()
      : (typeof parsed?.slug === 'string' && parsed.slug.trim() !== '' ? parsed.slug.trim() : '');
    return projectKey ? { ...parsed, projectKey } : null;
  } catch {
    return null;
  }
}

function readCsrfToken() {
  const meta = typeof document !== 'undefined'
    ? document.querySelector('meta[name="csrf-token"]')
    : null;
  return meta?.getAttribute('content') || '';
}

export function initThumbnailSync({ state, bus } = {}) {
  const meta = readProjectMeta();
  if (!meta || meta.isSharedEditor === true || meta.isReadOnly === true || meta.canEdit === false || !state?.engine || !state?.documentId) {
    return null;
  }

  const initialRevision = Number(meta.revision || 1);
  const initialThumbRev = Number(meta.thumbnailRevision || 0);
  const hasExistingThumb = Boolean(meta.thumbnailUrl);
  const initialCompletedRevision = hasExistingThumb && initialThumbRev >= initialRevision
    ? initialThumbRev
    : 0;

  const scheduler = createThumbnailScheduler({
    projectKey: meta.projectKey,
    debounceMs: 2400,
    minIntervalMs: 1500,
    initialCompletedRevision,
    canRun: () => Boolean(!state?.autosave?.isConflictLocked?.()),
    generatePayload: async (snapshot) => {
      await awaitPendingCustomFonts(2000);
      return generateThumbnailPayloadFromSnapshot(snapshot, {
        imageProvider: state?.imageCache?.getImageEntry
          ? (assetId) => state.imageCache.getImageEntry(assetId)
          : null,
      });
    },
    getSnapshot: () => {
      try {
        return JSON.parse(state.engine.serializeDocument(state.documentId));
      } catch {
        return null;
      }
    },
    onUpload: async ({ projectKey, sourceRevision, payload, signal }) => {
      if (state?.workspaceBackend?.isDemoMode?.()) {
        const body = await state.workspaceBackend.saveThumbnail({
          sourceRevision,
          mimeType: payload.mimeType,
          width: payload.width,
          height: payload.height,
          dataBase64: payload.dataBase64,
        });
        if (bus?.emit) {
          bus.emit('doc:thumbnail-updated', {
            id: state.documentId || projectKey,
            thumbnail: body.thumbnail || null,
          });
        }
        return { ok: true, thumbnail: body.thumbnail || null };
      }
      const response = await fetch(`/api/projects/${encodeURIComponent(projectKey)}/thumbnail`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': readCsrfToken(),
        },
        body: JSON.stringify({
          sourceRevision,
          mimeType: payload.mimeType,
          width: payload.width,
          height: payload.height,
          dataBase64: payload.dataBase64,
        }),
        signal,
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        if (bus?.emit) {
          bus.emit('doc:thumbnail-updated', {
            id: meta.id || projectKey,
            thumbnail: body.thumbnail || null,
          });
        }
        return { ok: true, thumbnail: body.thumbnail || null };
      }
      return {
        ok: false,
        status: response.status,
        code: body?.code || null,
        latestThumbnailRevision: body?.details?.latestThumbnailRevision ?? null,
      };
    },
  });

  if (bus?.on) {
    bus.on('doc:autosaved', (payload) => {
      const rev = Number(payload?.revision || 0);
      if (Number.isInteger(rev) && rev >= 1) {
        scheduler.schedule(rev);
      }
    });
  }

  if (initialCompletedRevision === 0) {
    scheduler.schedule(initialRevision);
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      scheduler.dispose();
    });
  }

  return scheduler;
}

export { createThumbnailScheduler };
