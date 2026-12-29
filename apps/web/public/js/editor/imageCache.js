const ASSET_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Client-side cache for owner-scoped image assets served through `/api/assets/:id`.
 * Never accepts raw filesystem paths or exposes server `storagePath` values.
 */
export function createImageCache({ onLoad = null, baseUrl = '/api/assets', loadAssetBytes = null } = {}) {
  const entries = new Map();
  const objectUrls = new Map();
  const normalizedBaseUrl = (typeof baseUrl === 'string' && baseUrl.startsWith('/api/'))
    ? baseUrl.replace(/\/+$/, '')
    : '/api/assets';

  function isValidId(assetId) {
    return typeof assetId === 'string' && ASSET_ID_RE.test(assetId.trim());
  }

  function revokeObjectUrl(cleanId) {
    const existingUrl = objectUrls.get(cleanId);
    if (existingUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(existingUrl);
    }
    objectUrls.delete(cleanId);
  }

  function bindImageHandlers(img, cleanId, entry) {
    img.decoding = 'async';
    img.onload = () => {
      entry.status = 'loaded';
      entry.image = img;
      entry.width = img.naturalWidth || img.width || 0;
      entry.height = img.naturalHeight || img.height || 0;
      entry.error = null;
      if (typeof onLoad === 'function') {
        onLoad(cleanId, entry);
      }
    };
    img.onerror = () => {
      entry.status = 'error';
      entry.image = null;
      entry.error = 'Asset could not be loaded.';
      if (typeof onLoad === 'function') {
        onLoad(cleanId, entry);
      }
    };
  }

  function loadAsset(assetId) {
    if (!isValidId(assetId)) {
      return { status: 'error', image: null, width: 0, height: 0, error: 'Invalid asset ID.' };
    }
    const cleanId = assetId.trim();
    const existing = entries.get(cleanId);
    if (existing) {
      return existing;
    }

    const entry = {
      status: 'loading',
      image: null,
      width: 0,
      height: 0,
      error: null,
    };
    entries.set(cleanId, entry);

    if (typeof Image !== 'function') {
      entry.status = 'error';
      entry.error = 'Image constructor unavailable.';
      return entry;
    }

    const img = new Image();
    bindImageHandlers(img, cleanId, entry);

    if (typeof loadAssetBytes === 'function') {
      Promise.resolve()
        .then(() => loadAssetBytes(cleanId))
        .then((bytesOrRecord) => {
          const rawBytes = bytesOrRecord?.bytes || bytesOrRecord;
          if (!rawBytes || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') {
            img.src = `${normalizedBaseUrl}/${encodeURIComponent(cleanId)}`;
            return;
          }
          const mime = bytesOrRecord?.mimeType || 'image/png';
          const blob = rawBytes instanceof Blob ? rawBytes : new Blob([rawBytes], { type: mime });
          const objectUrl = URL.createObjectURL(blob);
          revokeObjectUrl(cleanId);
          objectUrls.set(cleanId, objectUrl);
          img.src = objectUrl;
        })
        .catch(() => {
          entry.status = 'error';
          entry.image = null;
          entry.error = 'Asset could not be loaded.';
          if (typeof onLoad === 'function') {
            onLoad(cleanId, entry);
          }
        });
      return entry;
    }

    img.src = `${normalizedBaseUrl}/${encodeURIComponent(cleanId)}`;
    return entry;
  }

  function getImageEntry(assetId) {
    if (!isValidId(assetId)) {
      return { status: 'error', image: null, width: 0, height: 0, error: 'Invalid asset ID.' };
    }
    return entries.get(assetId.trim()) || loadAsset(assetId.trim());
  }

  function invalidate(assetId) {
    if (!assetId) {
      entries.clear();
      for (const cleanId of Array.from(objectUrls.keys())) {
        revokeObjectUrl(cleanId);
      }
      return;
    }
    const cleanId = String(assetId).trim();
    entries.delete(cleanId);
    revokeObjectUrl(cleanId);
  }

  function preloadAssets(assets) {
    if (!Array.isArray(assets)) return;
    for (const asset of assets) {
      if (asset?.id && isValidId(asset.id)) {
        loadAsset(asset.id);
      }
    }
  }

  return {
    getImageEntry,
    loadAsset,
    invalidate,
    preloadAssets,
    getSize: () => entries.size,
  };
}
