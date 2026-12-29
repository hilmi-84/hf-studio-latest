import {
  EXPORT_FORMATS,
  buildPdfFromJpegBytes,
  generateSvgForExport,
  getExportFormatMeta,
  normalizeExportSetting,
  resolveExportOutputDimensions,
  resolveExportTarget,
  sanitizeExportFileName,
} from '../../../../packages/editor-core/src/index.js';
import { getProjectForEditor } from '../services/projectService.js';
import { loadDocumentForSharedAccess } from '../services/shareService.js';

const MAX_EXPORT_RESPONSE_BYTES = 12 * 1024 * 1024; // 12 MiB
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

function isPngBytes(buf) {
  return buf.length >= 8
    && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
}

function isJpegBytes(buf) {
  return buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function decodeImageDataPayload(rawPayload) {
  if (typeof rawPayload !== 'string' || !rawPayload.trim()) {
    return null;
  }
  let base64 = rawPayload.trim();
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(base64);
  if (match) {
    base64 = match[2].trim();
  }
  const compact = base64.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !BASE64_RE.test(compact)) {
    return null;
  }
  const estimated = Math.floor((compact.length * 3) / 4);
  if (estimated > MAX_EXPORT_RESPONSE_BYTES + 16) {
    return null;
  }
  const buf = Buffer.from(compact, 'base64');
  if (buf.length === 0 || buf.length > MAX_EXPORT_RESPONSE_BYTES) {
    return null;
  }
  return buf;
}

function executeExportForLoadedProject(req, res, loaded) {
  const body = req.body || {};
  const setting = normalizeExportSetting(body.setting || {});
  const meta = getExportFormatMeta(setting.format);
  if (!meta) {
    res.status(400).json({ error: 'Unsupported export format.', code: 'UNSUPPORTED_EXPORT_FORMAT' });
    return;
  }

  const pageId = typeof body.pageId === 'string' && body.pageId.trim()
    ? body.pageId.trim()
    : loaded.activePageId;
  const nodeIds = Array.isArray(body.nodeIds)
    ? body.nodeIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim())
    : [];

  const target = resolveExportTarget(loaded.engine, { pageId, nodeIds });
  if (!target) {
    res.status(400).json({ error: 'No valid export target selected.', code: 'INVALID_EXPORT_TARGET' });
    return;
  }

  const fileName = sanitizeExportFileName(body.fileName || target.name || loaded.project.title, {
    suffix: setting.suffix,
    extension: meta.extension,
  });
  const dims = resolveExportOutputDimensions(target.bounds, setting);

  if (setting.format === EXPORT_FORMATS.SVG) {
    const svgString = generateSvgForExport(loaded.engine, target, setting);
    const svgBuffer = Buffer.from(svgString, 'utf8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-HF-Export-Width', String(dims.width));
    res.setHeader('X-HF-Export-Height', String(dims.height));
    res.status(200).send(svgBuffer);
    return;
  }

  if (setting.format === EXPORT_FORMATS.PDF) {
    const jpegBuf = decodeImageDataPayload(body.rasterDataBase64);
    if (!jpegBuf || !isJpegBytes(jpegBuf)) {
      res.status(400).json({
        error: 'Valid rendered JPEG data is required to generate PDF export.',
        code: 'INVALID_PDF_SOURCE',
      });
      return;
    }
    const pageWidthPt = Number(body.pageWidthPt) > 0 ? Number(body.pageWidthPt) : target.bounds.width;
    const pageHeightPt = Number(body.pageHeightPt) > 0 ? Number(body.pageHeightPt) : target.bounds.height;
    const pixelWidth = Number(body.pixelWidth) > 0 ? Number(body.pixelWidth) : dims.width;
    const pixelHeight = Number(body.pixelHeight) > 0 ? Number(body.pixelHeight) : dims.height;

    const pdfBytes = buildPdfFromJpegBytes({
      jpegBytes: new Uint8Array(jpegBuf),
      pixelWidth,
      pixelHeight,
      pageWidthPt,
      pageHeightPt,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-HF-Export-Width', String(Math.round(pixelWidth)));
    res.setHeader('X-HF-Export-Height', String(Math.round(pixelHeight)));
    res.status(200).send(Buffer.from(pdfBytes));
    return;
  }

  if (setting.format === EXPORT_FORMATS.PNG || setting.format === EXPORT_FORMATS.JPEG) {
    const imgBuf = decodeImageDataPayload(body.rasterDataBase64);
    const valid = imgBuf && (setting.format === EXPORT_FORMATS.PNG ? isPngBytes(imgBuf) : isJpegBytes(imgBuf));
    if (!valid) {
      res.status(400).json({
        error: `Valid rendered ${meta.label} data is required for export.`,
        code: 'INVALID_EXPORT_BINARY',
      });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.status(200).send(imgBuf);
    return;
  }

  res.status(400).json({ error: 'Unsupported export format.', code: 'UNSUPPORTED_EXPORT_FORMAT' });
}

export function apiExportProject(req, res) {
  try {
    const loaded = getProjectForEditor({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    executeExportForLoadedProject(req, res, loaded);
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json({
      error: status >= 500 ? 'Export failed.' : (err?.message || 'Export failed.'),
      code: err?.code || 'EXPORT_ERROR',
    });
  }
}

export function apiExportSharedDocument(req, res) {
  try {
    const loaded = loadDocumentForSharedAccess({
      documentIdentifier: req.params.documentId,
      authUser: req.auth?.user || null,
      routeMode: 'view',
    });
    executeExportForLoadedProject(req, res, loaded);
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 500;
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json({
      error: status >= 500 ? 'Export failed.' : (err?.message || 'Export failed.'),
      code: err?.code || 'EXPORT_ERROR',
    });
  }
}
