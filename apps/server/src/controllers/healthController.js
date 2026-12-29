import { getSystemHealth, listDocumentsForUser } from '../services/workspaceService.js';

export function getHealth(_req, res) {
  const health = getSystemHealth();
  const statusCode = health.status === 'ok' ? 200 : 503;
  res.status(statusCode).json(health);
}

export function getDocuments(req, res) {
  const items = listDocumentsForUser(req.auth.user.id);
  res.status(200).json({
    documents: items,
    count: items.length,
  });
}
