import crypto from 'node:crypto';
import { ENV } from '../config/env.js';
import { isRequestHttps } from '../middleware/auth.js';
import { timingSafeEqualStrings } from '../security/crypto.js';
import {
  confirmWebToFrameImport,
  createDemoWebToFramePackage,
  createWebToFramePreview,
  deleteWebToFramePreview,
  getWebToFramePreview,
  getWebToFramePreviewAsset,
  getWebToFrameStatus,
} from '../services/webToFrame/importService.js';

const DEMO_VISITOR_COOKIE = 'hf_demo_preview_tok';
const DEMO_VISITOR_ID_RE = /^dv_[a-z0-9-]{8,64}$/i;
const DEMO_TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(
    process.env.HF_STUDIO_SESSION_SECRET
      || ENV.BOOTSTRAP_SECRET
      || crypto.randomBytes(32).toString('hex'),
    'utf8',
  )
  .digest();

function signDemoVisitorId(visitorId) {
  return crypto.createHmac('sha256', DEMO_TOKEN_SECRET).update(String(visitorId)).digest('hex');
}

function readVerifiedDemoVisitorId(req) {
  const raw = req.cookies?.[DEMO_VISITOR_COOKIE];
  if (typeof raw !== 'string' || !raw.includes('.')) return null;
  const dotIdx = raw.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const visitorId = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  if (!DEMO_VISITOR_ID_RE.test(visitorId) || !/^[a-f0-9]{64}$/i.test(sig)) {
    return null;
  }
  const expectedSig = signDemoVisitorId(visitorId);
  return timingSafeEqualStrings(sig.toLowerCase(), expectedSig.toLowerCase()) ? visitorId : null;
}

function appendDemoVisitorCookie(req, res, visitorId) {
  const signed = `${visitorId}.${signDemoVisitorId(visitorId)}`;
  const isHttps = isRequestHttps(req);
  const parts = [
    `${DEMO_VISITOR_COOKIE}=${encodeURIComponent(signed)}`,
    'Path=/',
    'Max-Age=3600',
    'HttpOnly',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  const cookieStr = parts.join('; ');
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function requireDemoVisitorOwnerKey(req, res) {
  const visitorId = readVerifiedDemoVisitorId(req);
  if (!visitorId) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(403).json({
      error: 'Missing or invalid Demo preview session token.',
      code: 'DEMO_VISITOR_TOKEN_INVALID',
    });
    return null;
  }
  return { visitorId, ownerKey: `demo:${visitorId}` };
}

function respondError(res, err) {
  const status = typeof err?.status === 'number' ? err.status : 500;
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(status).json({
    error: err?.message || 'Web to Frame request failed.',
    code: err?.code || 'WEB_TO_FRAME_ERROR',
    ...(err?.details ? { details: err.details } : {}),
  });
}

export function apiGetWebToFrameStatus(_req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).json(getWebToFrameStatus());
}

export async function apiCreateWebToFramePreview(req, res) {
  try {
    const viewports = Array.isArray(req.body?.viewports)
      ? req.body.viewports.filter((v) => v === 'desktop' || v === 'mobile')
      : ['desktop', 'mobile'];
    // NEVER allow HTTP clients to enable local test URLs (allowLocalTestUrls stays strictly false over HTTP)
    const preview = await createWebToFramePreview({
      userId: req.auth.user.id,
      url: req.body?.url,
      viewports: viewports.length > 0 ? viewports : ['desktop', 'mobile'],
      allowLocalTestUrls: false,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json(preview);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiGetWebToFramePreview(req, res) {
  try {
    const preview = getWebToFramePreview({
      userId: req.auth.user.id,
      previewId: req.params.previewId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(preview);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiGetWebToFramePreviewAsset(req, res) {
  try {
    const asset = getWebToFramePreviewAsset({
      userId: req.auth.user.id,
      previewId: req.params.previewId,
      assetId: req.params.assetId,
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (asset.mimeType === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.type(asset.mimeType || 'application/octet-stream');
    res.status(200).send(asset.buffer);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDeleteWebToFramePreview(req, res) {
  try {
    const result = deleteWebToFramePreview({
      userId: req.auth.user.id,
      previewId: req.params.previewId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiConfirmWebToFrameImport(req, res) {
  try {
    const result = confirmWebToFrameImport({
      userId: req.auth.user.id,
      previewId: req.body?.previewId,
      mode: req.body?.mode,
      title: req.body?.title,
      folderId: req.body?.folderId,
      targetProjectSlug: req.body?.targetProjectSlug,
      targetPageId: req.body?.targetPageId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

// ===================================================================
// Public Demo Workspace Web to Frame Endpoints (zero SQLite writes)
// ===================================================================

export function apiDemoGetWebToFrameStatus(_req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).json(getWebToFrameStatus());
}

export async function apiDemoCreateWebToFramePreview(req, res) {
  try {
    let visitorId = readVerifiedDemoVisitorId(req);
    if (!visitorId) {
      visitorId = `dv_${crypto.randomUUID()}`;
      appendDemoVisitorCookie(req, res, visitorId);
    }

    const viewports = Array.isArray(req.body?.viewports)
      ? req.body.viewports.filter((v) => v === 'desktop' || v === 'mobile')
      : ['desktop', 'mobile'];

    // Strictly keep allowLocalTestUrls: false over HTTP
    const preview = await createWebToFramePreview({
      userId: `demo:${visitorId}`,
      url: req.body?.url,
      viewports: viewports.length > 0 ? viewports : ['desktop', 'mobile'],
      allowLocalTestUrls: false,
      isDemo: true,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json(preview);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDemoGetWebToFramePreview(req, res) {
  const ctx = requireDemoVisitorOwnerKey(req, res);
  if (!ctx) return;
  try {
    const preview = getWebToFramePreview({
      userId: ctx.ownerKey,
      previewId: req.params.previewId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(preview);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDemoGetWebToFramePreviewAsset(req, res) {
  const ctx = requireDemoVisitorOwnerKey(req, res);
  if (!ctx) return;
  try {
    const asset = getWebToFramePreviewAsset({
      userId: ctx.ownerKey,
      previewId: req.params.previewId,
      assetId: req.params.assetId,
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (asset.mimeType === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
    res.type(asset.mimeType || 'application/octet-stream');
    res.status(200).send(asset.buffer);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDemoDeleteWebToFramePreview(req, res) {
  const ctx = requireDemoVisitorOwnerKey(req, res);
  if (!ctx) return;
  try {
    const result = deleteWebToFramePreview({
      userId: ctx.ownerKey,
      previewId: req.params.previewId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDemoPackageWebToFrame(req, res) {
  const ctx = requireDemoVisitorOwnerKey(req, res);
  if (!ctx) return;
  try {
    const pkg = createDemoWebToFramePackage({
      visitorId: ctx.visitorId,
      previewId: req.body?.previewId,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).json(pkg);
  } catch (err) {
    respondError(res, err);
  }
}
