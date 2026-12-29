import path from 'node:path';
import express from 'express';
import ejs from 'ejs';
import { ENV, WORKSPACE_ROOT } from './config/env.js';
import { getDatabase } from './database/client.js';
import { attachAuthContext, csrfProtection, securityHeadersMiddleware } from './middleware/auth.js';
import { compressionMiddleware } from './middleware/compression.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import apiRoutes from './routes/apiRoutes.js';
import { ensureStorageDirectories } from './storage/paths.js';
import webRoutes from '../../web/routes/webRoutes.js';

const VERSIONED_QUERY_RE = /[?&]v=[a-zA-Z0-9._-]+/;

function applyStaticCacheHeaders(res, filePath = '') {
  const url = String(res.req?.originalUrl || '');
  if (VERSIONED_QUERY_RE.test(url)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (filePath.endsWith('.js')) {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
  }
}

export function createApp() {
  ensureStorageDirectories();
  getDatabase();

  const app = express();
  const viewsDir = path.join(WORKSPACE_ROOT, 'apps', 'web', 'views');
  const publicDir = path.join(WORKSPACE_ROOT, 'apps', 'web', 'public');
  const assetsDir = path.join(WORKSPACE_ROOT, 'public', 'assets');
  const packagesDir = path.join(WORKSPACE_ROOT, 'packages');

  app.disable('x-powered-by');
  if (ENV.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.engine('ejs', ejs.__express);
  app.set('view engine', 'ejs');
  app.set('views', viewsDir);

  app.use(securityHeadersMiddleware);
  app.use(compressionMiddleware());

  const defaultJsonParser = express.json({ limit: '4mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && typeof req.path === 'string' && req.path.endsWith('/export')) {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  const staticOpts = { etag: true, lastModified: true, setHeaders: applyStaticCacheHeaders };
  app.use('/static', express.static(publicDir, staticOpts));
  app.use('/assets', express.static(assetsDir, staticOpts));
  app.use('/packages', express.static(packagesDir, staticOpts));

  app.use(attachAuthContext);
  app.use(csrfProtection);

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  }, apiRoutes);
  app.use('/', webRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
