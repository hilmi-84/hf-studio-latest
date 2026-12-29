import { Router } from 'express';
import express from 'express';
import {
  apiDeleteAsset,
  apiDeleteProjectFont,
  apiListProjectAssets,
  apiListProjectFonts,
  apiUploadProjectAsset,
  apiUploadProjectFont,
  getProtectedAsset,
} from '../controllers/assetController.js';
import {
  apiExportProject,
  apiExportSharedDocument,
} from '../controllers/exportController.js';
import {
  apiExportProjectHandoff,
  apiExportSharedHandoff,
} from '../controllers/handoffController.js';
import {
  apiGetProjectShare,
  apiGetSharedDocument,
  apiGetSharedDocumentAsset,
  apiSaveSharedDocument,
  apiUpdateProjectShare,
} from '../controllers/shareController.js';
import {
  apiGetProjectThumbnail,
  apiUploadProjectThumbnail,
} from '../controllers/thumbnailController.js';
import {
  apiConfirmWebToFrameImport,
  apiCreateWebToFramePreview,
  apiDeleteWebToFramePreview,
  apiDemoCreateWebToFramePreview,
  apiDemoDeleteWebToFramePreview,
  apiDemoGetWebToFramePreview,
  apiDemoGetWebToFramePreviewAsset,
  apiDemoGetWebToFrameStatus,
  apiDemoPackageWebToFrame,
  apiGetWebToFramePreview,
  apiGetWebToFramePreviewAsset,
  apiGetWebToFrameStatus,
} from '../controllers/webToFrameController.js';
import { getDocuments, getHealth } from '../controllers/healthController.js';
import {
  apiCreateFolder,
  apiCreateProject,
  apiDeleteFolder,
  apiDeleteProjectPermanently,
  apiDeleteTrashBatch,
  apiDuplicateFolder,
  apiDuplicateProject,
  apiDuplicateProjectsBatch,
  apiEmptyTrash,
  apiGetProject,
  apiListFolders,
  apiListProjects,
  apiMoveFoldersBatch,
  apiMoveProjectsBatch,
  apiRestoreFolder,
  apiRestoreProject,
  apiRestoreTrashBatch,
  apiSaveProjectDocument,
  apiSetWorkspaceLayout,
  apiTrashFolder,
  apiTrashProject,
  apiTrashProjectsBatch,
  apiUpdateFolder,
  apiUpdateProject,
} from '../controllers/projectController.js';
import {
  requireAdmin,
  requireAuth,
  requirePasswordChanged,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { getAdminDashboardStats, listManagedUsers } from '../services/adminService.js';

const shareReadRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 120,
  keyFn: (req) => `share-read:${req.ip || 'unknown'}`,
});

const shareWriteRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 90,
  keyFn: (req) => `share-write:${req.auth?.user?.id || req.ip || 'unknown'}`,
});

const exportRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 40,
  keyFn: (req) => `export:${req.auth?.user?.id || req.ip || 'unknown'}`,
});

const webToFrameRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 12,
  keyFn: (req) => `web-to-frame:${req.auth?.user?.id || req.ip || 'unknown'}`,
});

const demoWebToFrameRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  keyFn: (req) => `demo-wtf:${req.ip || 'unknown'}`,
});

const exportBodyParser = express.json({ limit: '16mb' });

const apiRouter = Router();

apiRouter.get('/health', getHealth);

// Authenticated user document, project, folder, trash, and asset APIs
apiRouter.get('/documents', requireAuth, requirePasswordChanged, getDocuments);

apiRouter.get('/projects', requireAuth, requirePasswordChanged, apiListProjects);
apiRouter.post('/workspace/layout', requireAuth, requirePasswordChanged, apiSetWorkspaceLayout);
apiRouter.post('/projects', requireAuth, requirePasswordChanged, apiCreateProject);
apiRouter.post('/projects/move', requireAuth, requirePasswordChanged, apiMoveProjectsBatch);
apiRouter.post('/projects/duplicate', requireAuth, requirePasswordChanged, apiDuplicateProjectsBatch);
apiRouter.post('/projects/trash', requireAuth, requirePasswordChanged, apiTrashProjectsBatch);
apiRouter.get('/projects/:slug', requireAuth, requirePasswordChanged, apiGetProject);
apiRouter.patch('/projects/:slug', requireAuth, requirePasswordChanged, apiUpdateProject);
apiRouter.put('/projects/:slug/document', requireAuth, requirePasswordChanged, apiSaveProjectDocument);
apiRouter.get('/projects/:slug/share', requireAuth, requirePasswordChanged, apiGetProjectShare);
apiRouter.put('/projects/:slug/share', requireAuth, requirePasswordChanged, apiUpdateProjectShare);
apiRouter.post('/projects/:slug/export', requireAuth, requirePasswordChanged, exportRateLimiter, exportBodyParser, apiExportProject);
apiRouter.post('/projects/:slug/handoff', requireAuth, requirePasswordChanged, exportRateLimiter, apiExportProjectHandoff);
apiRouter.get('/projects/:slug/thumbnail', requireAuth, requirePasswordChanged, apiGetProjectThumbnail);
apiRouter.put('/projects/:slug/thumbnail', requireAuth, requirePasswordChanged, apiUploadProjectThumbnail);
apiRouter.post('/projects/:slug/duplicate', requireAuth, requirePasswordChanged, apiDuplicateProject);
apiRouter.post('/projects/:slug/trash', requireAuth, requirePasswordChanged, apiTrashProject);
apiRouter.post('/projects/:slug/restore', requireAuth, requirePasswordChanged, apiRestoreProject);
apiRouter.delete('/projects/:slug', requireAuth, requirePasswordChanged, apiDeleteProjectPermanently);

// Stage 15 Shared Document APIs (server-authoritative access matrix)
apiRouter.get('/share/frame/:documentId', shareReadRateLimiter, apiGetSharedDocument);
apiRouter.put('/share/frame/:documentId/document', shareWriteRateLimiter, apiSaveSharedDocument);
apiRouter.get('/share/frame/:documentId/assets/:assetId', shareReadRateLimiter, apiGetSharedDocumentAsset);
apiRouter.post('/share/frame/:documentId/export', exportRateLimiter, exportBodyParser, apiExportSharedDocument);
apiRouter.post('/share/frame/:documentId/handoff', exportRateLimiter, apiExportSharedHandoff);

apiRouter.post('/trash/restore', requireAuth, requirePasswordChanged, apiRestoreTrashBatch);
apiRouter.post('/trash/delete', requireAuth, requirePasswordChanged, apiDeleteTrashBatch);
apiRouter.post('/trash/empty', requireAuth, requirePasswordChanged, apiEmptyTrash);

apiRouter.get('/folders', requireAuth, requirePasswordChanged, apiListFolders);
apiRouter.post('/folders', requireAuth, requirePasswordChanged, apiCreateFolder);
apiRouter.post('/folders/move', requireAuth, requirePasswordChanged, apiMoveFoldersBatch);
apiRouter.patch('/folders/:id', requireAuth, requirePasswordChanged, apiUpdateFolder);
apiRouter.post('/folders/:id/duplicate', requireAuth, requirePasswordChanged, apiDuplicateFolder);
apiRouter.post('/folders/:id/trash', requireAuth, requirePasswordChanged, apiTrashFolder);
apiRouter.post('/folders/:id/restore', requireAuth, requirePasswordChanged, apiRestoreFolder);
apiRouter.delete('/folders/:id', requireAuth, requirePasswordChanged, apiDeleteFolder);

apiRouter.get('/projects/:slug/assets', requireAuth, requirePasswordChanged, apiListProjectAssets);
apiRouter.post('/projects/:slug/assets', requireAuth, requirePasswordChanged, apiUploadProjectAsset);
apiRouter.get('/projects/:slug/fonts', requireAuth, requirePasswordChanged, apiListProjectFonts);
apiRouter.post('/projects/:slug/fonts', requireAuth, requirePasswordChanged, apiUploadProjectFont);
apiRouter.delete('/projects/:slug/fonts/:assetId', requireAuth, requirePasswordChanged, apiDeleteProjectFont);
apiRouter.get('/assets/:id', requireAuth, requirePasswordChanged, getProtectedAsset);
apiRouter.delete('/assets/:id', requireAuth, requirePasswordChanged, apiDeleteAsset);

// Stage 19 Web to Frame APIs (strict SSRF protection, owner isolation, zero AI)
apiRouter.get('/web-to-frame/status', requireAuth, requirePasswordChanged, apiGetWebToFrameStatus);
apiRouter.post('/web-to-frame/preview', requireAuth, requirePasswordChanged, webToFrameRateLimiter, apiCreateWebToFramePreview);
apiRouter.get('/web-to-frame/previews/:previewId', requireAuth, requirePasswordChanged, apiGetWebToFramePreview);
apiRouter.get('/web-to-frame/previews/:previewId/assets/:assetId', requireAuth, requirePasswordChanged, apiGetWebToFramePreviewAsset);
apiRouter.delete('/web-to-frame/previews/:previewId', requireAuth, requirePasswordChanged, apiDeleteWebToFramePreview);
apiRouter.post('/web-to-frame/confirm', requireAuth, requirePasswordChanged, apiConfirmWebToFrameImport);

// Stage 19.3 Public Demo Web to Frame APIs (visitor-token-scoped, CSRF & SSRF protected, zero DB writes)
apiRouter.get('/demo/web-to-frame/status', apiDemoGetWebToFrameStatus);
apiRouter.post('/demo/web-to-frame/preview', demoWebToFrameRateLimiter, apiDemoCreateWebToFramePreview);
apiRouter.get('/demo/web-to-frame/previews/:previewId', apiDemoGetWebToFramePreview);
apiRouter.get('/demo/web-to-frame/previews/:previewId/assets/:assetId', apiDemoGetWebToFramePreviewAsset);
apiRouter.delete('/demo/web-to-frame/previews/:previewId', apiDemoDeleteWebToFramePreview);
apiRouter.post('/demo/web-to-frame/package', demoWebToFrameRateLimiter, apiDemoPackageWebToFrame);

// Admin read diagnostics endpoint
apiRouter.get('/admin/summary', requireAdmin, (_req, res) => {
  res.status(200).json({
    stats: getAdminDashboardStats(),
    userCount: listManagedUsers().length,
  });
});

export default apiRouter;
