import {
  getProjectThumbnailForServe,
  saveProjectThumbnail,
} from '../services/thumbnailService.js';

function respondThumbnailError(res, err) {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(status).json({
    error: err?.message || 'Thumbnail request failed.',
    code: err?.code || 'THUMBNAIL_ERROR',
    ...(err?.details ? { details: err.details } : {}),
  });
}

export function apiUploadProjectThumbnail(req, res) {
  try {
    const thumbnail = saveProjectThumbnail({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
      sourceRevision: req.body?.sourceRevision,
      mimeType: req.body?.mimeType,
      dataBase64: req.body?.dataBase64,
      width: req.body?.width,
      height: req.body?.height,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json({ thumbnail });
  } catch (err) {
    respondThumbnailError(res, err);
  }
}

export function apiGetProjectThumbnail(req, res) {
  try {
    const served = getProjectThumbnailForServe({
      userId: req.auth.user.id,
      projectIdentifier: req.params.slug,
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-cache');
    res.type(served.mimeType);
    res.sendFile(served.resolvedPath);
  } catch (err) {
    respondThumbnailError(res, err);
  }
}
