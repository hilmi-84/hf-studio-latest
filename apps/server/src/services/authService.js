import { and, eq, ne, or, sql } from 'drizzle-orm';
import { assets, documents, userSessions, users } from '../../../../database/schema/index.js';
import { ENV } from '../config/env.js';
import { getDatabase } from '../database/client.js';
import {
  AppHttpError,
  generateCsrfToken,
  generateEntityId,
  generateSessionToken,
  generateUniqueSlug,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
  performDummyPasswordCheck,
  sanitizeDisplayName,
  timingSafeEqualStrings,
  verifyPassword,
} from '../security/crypto.js';
import { recordAuditLog } from './auditService.js';

export function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    status: row.status,
    mustChangePassword: Boolean(row.mustChangePassword),
    lastLoginAt: row.lastLoginAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getAdminCount() {
  const { sqlite } = getDatabase();
  const row = sqlite.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get();
  return Number(row?.count ?? 0);
}

export function hasAnyAdmin() {
  const { sqlite } = getDatabase();
  const row = sqlite.prepare("SELECT 1 AS found FROM users WHERE role = 'admin' LIMIT 1").get();
  return Boolean(row?.found);
}

export function getUserById(userId) {
  const { db } = getDatabase();
  const row = db.select().from(users).where(eq(users.id, userId)).get();
  return toPublicUser(row);
}

export function migrateLegacyDocumentsToAdmin(adminUserId) {
  const { sqlite } = getDatabase();
  const now = Date.now();
  const legacyDocs = sqlite
    .prepare('SELECT id, title, slug, status, revision FROM documents WHERE user_id IS NULL')
    .all();

  if (legacyDocs.length === 0) {
    const legacyAssets = sqlite
      .prepare('UPDATE assets SET user_id = ? WHERE user_id IS NULL')
      .run(adminUserId);
    return { migratedDocuments: 0, migratedAssets: legacyAssets.changes || 0 };
  }

  const updateDocStmt = sqlite.prepare(
    `UPDATE documents
     SET user_id = ?,
         slug = ?,
         status = ?,
         revision = COALESCE(revision, 1),
         is_trashed = COALESCE(is_trashed, 0),
         updated_at = COALESCE(updated_at, ?)
     WHERE id = ? AND user_id IS NULL`,
  );

  const hasSlugStmt = sqlite.prepare(
    'SELECT id FROM documents WHERE user_id = ? AND slug = ? AND id != ?',
  );

  let migratedCount = 0;
  for (const doc of legacyDocs) {
    let slug = doc.slug && String(doc.slug).trim() !== ''
      ? String(doc.slug).trim()
      : generateUniqueSlug(doc.title || 'legacy-project', 'project');
    while (hasSlugStmt.get(adminUserId, slug, doc.id)) {
      slug = generateUniqueSlug(doc.title || slug || 'legacy-project', 'project');
    }
    const status = doc.status && String(doc.status).trim() !== '' ? doc.status : 'draft';
    const res = updateDocStmt.run(adminUserId, slug, status, now, doc.id);
    migratedCount += res.changes || 0;
  }

  const assetRes = sqlite
    .prepare(
      `UPDATE assets
       SET user_id = COALESCE(
         (SELECT user_id FROM documents WHERE documents.id = assets.document_id),
         ?
       )
       WHERE user_id IS NULL`,
    )
    .run(adminUserId);

  if (migratedCount > 0 || (assetRes.changes || 0) > 0) {
    recordAuditLog({
      actorUserId: adminUserId,
      targetUserId: adminUserId,
      action: 'legacy_documents_migrated',
      details: {
        migratedDocuments: migratedCount,
        migratedAssets: assetRes.changes || 0,
      },
    });
  }

  return {
    migratedDocuments: migratedCount,
    migratedAssets: assetRes.changes || 0,
  };
}

export async function bootstrapFirstAdmin({
  username,
  email,
  displayName,
  password,
  providedSecret = '',
} = {}) {
  if (hasAnyAdmin()) {
    throw new AppHttpError(403, 'Initial administrator setup is permanently locked.', 'SETUP_LOCKED');
  }

  if (ENV.BOOTSTRAP_SECRET) {
    if (!timingSafeEqualStrings(String(providedSecret || ''), ENV.BOOTSTRAP_SECRET)) {
      throw new AppHttpError(403, 'Invalid bootstrap setup secret.', 'INVALID_BOOTSTRAP_SECRET');
    }
  }

  const normUsername = normalizeUsername(username);
  const normEmail = normalizeEmail(email);
  const cleanDisplayName = sanitizeDisplayName(displayName || normUsername, normUsername || 'Administrator');

  if (!isValidUsername(normUsername)) {
    throw new AppHttpError(
      400,
      'Username must be 3–32 characters and contain only lowercase letters, numbers, dots, underscores, or hyphens.',
      'INVALID_USERNAME',
    );
  }
  if (!isValidEmail(normEmail)) {
    throw new AppHttpError(400, 'Please enter a valid email address.', 'INVALID_EMAIL');
  }

  const passwordHash = await hashPassword(password);
  const { sqlite } = getDatabase();
  const now = Date.now();
  const userId = generateEntityId('usr');

  const tx = sqlite.transaction(() => {
    const adminRow = sqlite.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get();
    if (Number(adminRow?.count ?? 0) > 0) {
      throw new AppHttpError(403, 'Initial administrator setup is permanently locked.', 'SETUP_LOCKED');
    }

    const dup = sqlite
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(normUsername, normEmail);
    if (dup) {
      throw new AppHttpError(409, 'Username or email is already in use.', 'DUPLICATE_USER');
    }

    sqlite
      .prepare(
        `INSERT INTO users (
          id, username, email, display_name, role, status, password_hash,
          must_change_password, last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'admin', 'active', ?, 0, NULL, ?, ?)`,
      )
      .run(userId, normUsername, normEmail, cleanDisplayName, passwordHash, now, now);

    migrateLegacyDocumentsToAdmin(userId);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'bootstrap_admin',
    details: { username: normUsername },
  });

  return getUserById(userId);
}

export function createSessionForUser(userId, { ipAddress = null, userAgent = null } = {}) {
  const { db } = getDatabase();
  const now = Date.now();
  const ttlMs = ENV.SESSION_TTL_HOURS * 60 * 60 * 1000;
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const csrfToken = generateCsrfToken();
  const sessionId = generateEntityId('sess');
  const expiresAt = now + ttlMs;

  db.insert(userSessions)
    .values({
      id: sessionId,
      userId,
      tokenHash,
      csrfToken,
      ipAddress: ipAddress ? String(ipAddress).slice(0, 64) : null,
      userAgent: userAgent ? String(userAgent).slice(0, 240) : null,
      expiresAt,
      lastSeenAt: now,
      createdAt: now,
    })
    .run();

  // Opportunistic expired session cleanup
  db.delete(userSessions).where(sql`${userSessions.expiresAt} <= ${now}`).run();

  return {
    sessionId,
    rawToken,
    csrfToken,
    expiresAt,
  };
}

export async function authenticateUser({
  identifier,
  password,
  ipAddress = null,
  userAgent = null,
} = {}) {
  const cleanId = String(identifier ?? '').trim().toLowerCase();
  if (!cleanId || typeof password !== 'string' || password.length === 0) {
    throw new AppHttpError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
  }

  const { db } = getDatabase();
  const userRow = db
    .select()
    .from(users)
    .where(or(eq(users.username, cleanId), eq(users.email, cleanId)))
    .get();

  if (!userRow) {
    await performDummyPasswordCheck(password);
    recordAuditLog({
      action: 'login_failed',
      details: { reason: 'unknown_account' },
    });
    throw new AppHttpError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await verifyPassword(password, userRow.passwordHash);
  if (!passwordValid || userRow.status !== 'active') {
    recordAuditLog({
      targetUserId: userRow.id,
      action: 'login_failed',
      details: {
        reason: userRow.status !== 'active' ? 'account_disabled' : 'bad_password',
      },
    });
    throw new AppHttpError(401, 'Invalid credentials.', 'INVALID_CREDENTIALS');
  }

  const now = Date.now();
  db.update(users)
    .set({ lastLoginAt: now, updatedAt: now })
    .where(eq(users.id, userRow.id))
    .run();

  const session = createSessionForUser(userRow.id, { ipAddress, userAgent });
  recordAuditLog({
    actorUserId: userRow.id,
    targetUserId: userRow.id,
    action: 'login_success',
    details: { role: userRow.role },
  });

  const refreshed = db.select().from(users).where(eq(users.id, userRow.id)).get();
  return {
    user: toPublicUser(refreshed),
    session,
  };
}

export function validateSessionToken(rawToken) {
  if (typeof rawToken !== 'string' || rawToken.length < 20) {
    return null;
  }

  const { sqlite } = getDatabase();
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();

  // Stage 16.3 Phase C: single INNER JOIN replaces sequential user_sessions + users reads.
  const joined = sqlite
    .prepare(
      `SELECT
        s.id AS sessionId,
        s.user_id AS sessionUserId,
        s.csrf_token AS sessionCsrfToken,
        s.expires_at AS sessionExpiresAt,
        s.last_seen_at AS sessionLastSeenAt,
        s.created_at AS sessionCreatedAt,
        u.id AS id,
        u.username AS username,
        u.email AS email,
        u.display_name AS displayName,
        u.role AS role,
        u.status AS status,
        u.must_change_password AS mustChangePassword,
        u.last_login_at AS lastLoginAt,
        u.created_at AS createdAt,
        u.updated_at AS updatedAt
       FROM user_sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash);

  if (!joined) return null;

  if (Number(joined.sessionExpiresAt) <= now || joined.status !== 'active') {
    sqlite.prepare('DELETE FROM user_sessions WHERE id = ?').run(joined.sessionId);
    return null;
  }

  if (now - Number(joined.sessionLastSeenAt) > 60_000) {
    sqlite.prepare('UPDATE user_sessions SET last_seen_at = ? WHERE id = ?').run(now, joined.sessionId);
  }

  return {
    session: {
      id: joined.sessionId,
      userId: joined.sessionUserId,
      csrfToken: joined.sessionCsrfToken,
      expiresAt: Number(joined.sessionExpiresAt),
      createdAt: Number(joined.sessionCreatedAt),
    },
    user: toPublicUser({
      id: joined.id,
      username: joined.username,
      email: joined.email,
      displayName: joined.displayName,
      role: joined.role,
      status: joined.status,
      mustChangePassword: Boolean(joined.mustChangePassword),
      lastLoginAt: joined.lastLoginAt,
      createdAt: joined.createdAt,
      updatedAt: joined.updatedAt,
    }),
  };
}

export function destroySessionById(sessionId) {
  if (!sessionId) return;
  const { db } = getDatabase();
  db.delete(userSessions).where(eq(userSessions.id, sessionId)).run();
}

export function revokeUserSessions(userId, { exceptSessionId = null } = {}) {
  const { db } = getDatabase();
  if (exceptSessionId) {
    db.delete(userSessions)
      .where(and(eq(userSessions.userId, userId), ne(userSessions.id, exceptSessionId)))
      .run();
  } else {
    db.delete(userSessions).where(eq(userSessions.userId, userId)).run();
  }
}

export async function changeOwnPassword({
  userId,
  currentPassword,
  newPassword,
  currentSessionId = null,
} = {}) {
  const { db } = getDatabase();
  const userRow = db.select().from(users).where(eq(users.id, userId)).get();
  if (!userRow || userRow.status !== 'active') {
    throw new AppHttpError(404, 'Account not found.', 'USER_NOT_FOUND');
  }

  const validCurrent = await verifyPassword(String(currentPassword ?? ''), userRow.passwordHash);
  if (!validCurrent) {
    throw new AppHttpError(400, 'Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
  }

  if (String(newPassword ?? '') === String(currentPassword ?? '')) {
    throw new AppHttpError(400, 'New password must be different from your current password.', 'PASSWORD_UNCHANGED');
  }

  const newHash = await hashPassword(newPassword);
  const now = Date.now();

  db.update(users)
    .set({
      passwordHash: newHash,
      mustChangePassword: false,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .run();

  revokeUserSessions(userId, { exceptSessionId: currentSessionId });

  recordAuditLog({
    actorUserId: userId,
    targetUserId: userId,
    action: 'password_changed',
    details: { revokedOtherSessions: true },
  });

  return getUserById(userId);
}
