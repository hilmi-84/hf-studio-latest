import { desc, eq } from 'drizzle-orm';
import { auditLogs, users } from '../../../../database/schema/index.js';
import { getDatabase } from '../database/client.js';
import { generateEntityId } from '../security/crypto.js';

const SENSITIVE_KEY_RE = /(password|secret|token|hash|csrf|cookie|auth)/i;

function sanitizeDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return {};
  }
  const clean = {};
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_KEY_RE.test(key)) continue;
    if (value === undefined) continue;
    if (typeof value === 'string') {
      clean[key] = value.slice(0, 240);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      clean[key] = value.slice(0, 12).map((item) => (typeof item === 'string' ? item.slice(0, 80) : item));
    }
  }
  return clean;
}

export function recordAuditLog({
  actorUserId = null,
  targetUserId = null,
  action,
  details = {},
  createdAt = Date.now(),
} = {}) {
  const { db } = getDatabase();
  const safeAction = String(action || 'unknown').slice(0, 80);
  const safeDetails = JSON.stringify(sanitizeDetails(details));

  db.insert(auditLogs)
    .values({
      id: generateEntityId('aud'),
      actorUserId: actorUserId || null,
      targetUserId: targetUserId || null,
      action: safeAction,
      detailsJson: safeDetails,
      createdAt,
    })
    .run();
}

export function listRecentAuditLogs(limit = 25) {
  const { db } = getDatabase();
  const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 25));

  const rows = db
    .select({
      id: auditLogs.id,
      actorUserId: auditLogs.actorUserId,
      targetUserId: auditLogs.targetUserId,
      action: auditLogs.action,
      detailsJson: auditLogs.detailsJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(boundedLimit)
    .all();

  const userIds = new Set();
  for (const row of rows) {
    if (row.actorUserId) userIds.add(row.actorUserId);
    if (row.targetUserId) userIds.add(row.targetUserId);
  }

  const userMap = new Map();
  if (userIds.size > 0) {
    const allUsers = db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
      })
      .from(users)
      .all();
    for (const u of allUsers) {
      userMap.set(u.id, u);
    }
  }

  return rows.map((row) => {
    let details = {};
    try {
      details = JSON.parse(row.detailsJson || '{}');
    } catch {
      details = {};
    }
    const actor = row.actorUserId ? userMap.get(row.actorUserId) : null;
    const target = row.targetUserId ? userMap.get(row.targetUserId) : null;
    return {
      id: row.id,
      action: row.action,
      actorUsername: actor ? actor.username : (row.actorUserId ? 'deleted-user' : 'system'),
      targetUsername: target ? target.username : (row.targetUserId ? 'deleted-user' : null),
      details,
      createdAt: row.createdAt,
    };
  });
}

export function listUserAuditLogs(userId, limit = 15) {
  const { db } = getDatabase();
  const rows = db
    .select({
      id: auditLogs.id,
      actorUserId: auditLogs.actorUserId,
      targetUserId: auditLogs.targetUserId,
      action: auditLogs.action,
      detailsJson: auditLogs.detailsJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(eq(auditLogs.targetUserId, userId))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit)
    .all();

  return rows.map((row) => {
    let details = {};
    try {
      details = JSON.parse(row.detailsJson || '{}');
    } catch {
      details = {};
    }
    return {
      id: row.id,
      action: row.action,
      details,
      createdAt: row.createdAt,
    };
  });
}
