import { eq, sql } from 'drizzle-orm';
import { assets, documents, folders, userSessions, users } from '../../../../database/schema/index.js';
import { getDatabase } from '../database/client.js';
import {
  AppHttpError,
  generateEntityId,
  generateTemporaryPassword,
  hashPassword,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
  sanitizeDisplayName,
} from '../security/crypto.js';
import { listRecentAuditLogs, listUserAuditLogs, recordAuditLog } from './auditService.js';
import { getUserById, revokeUserSessions, toPublicUser } from './authService.js';
import { unlinkUnusedAssetPaths } from './projectService.js';
import { unlinkUnusedThumbnailPaths } from './thumbnailService.js';

export function getAdminDashboardStats() {
  const { sqlite } = getDatabase();
  const userCounts = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS totalUsers,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activeUsers,
        SUM(CASE WHEN status != 'active' THEN 1 ELSE 0 END) AS disabledUsers,
        SUM(CASE WHEN role = 'admin' AND status = 'active' THEN 1 ELSE 0 END) AS activeAdmins
       FROM users`,
    )
    .get();

  const docCounts = sqlite
    .prepare(
      `SELECT
        COUNT(*) AS totalProjects,
        SUM(CASE WHEN is_trashed = 1 THEN 1 ELSE 0 END) AS trashedProjects
       FROM documents`,
    )
    .get();

  return {
    totalUsers: Number(userCounts?.totalUsers ?? 0),
    activeUsers: Number(userCounts?.activeUsers ?? 0),
    disabledUsers: Number(userCounts?.disabledUsers ?? 0),
    activeAdmins: Number(userCounts?.activeAdmins ?? 0),
    totalProjects: Number(docCounts?.totalProjects ?? 0),
    trashedProjects: Number(docCounts?.trashedProjects ?? 0),
    recentLogs: listRecentAuditLogs(20),
  };
}

export function listManagedUsers({ search = '', role = 'all', status = 'all' } = {}) {
  const { sqlite } = getDatabase();
  const allRows = sqlite
    .prepare(
      `SELECT
        u.id,
        u.username,
        u.email,
        u.display_name AS displayName,
        u.role,
        u.status,
        u.must_change_password AS mustChangePassword,
        u.last_login_at AS lastLoginAt,
        u.created_at AS createdAt,
        u.updated_at AS updatedAt,
        COALESCE(dc.projectCount, 0) AS projectCount,
        COALESCE(fc.folderCount, 0) AS folderCount
       FROM users u
       LEFT JOIN (
         SELECT user_id, COUNT(*) AS projectCount FROM documents GROUP BY user_id
       ) dc ON dc.user_id = u.id
       LEFT JOIN (
         SELECT user_id, COUNT(*) AS folderCount FROM folders GROUP BY user_id
       ) fc ON fc.user_id = u.id
       ORDER BY u.created_at ASC`,
    )
    .all();

  const q = String(search ?? '').trim().toLowerCase();
  return allRows
    .map((r) => ({
      ...r,
      mustChangePassword: Boolean(r.mustChangePassword),
      projectCount: Number(r.projectCount ?? 0),
      folderCount: Number(r.folderCount ?? 0),
    }))
    .filter((u) => {
      if (role !== 'all' && u.role !== role) return false;
      if (status !== 'all' && u.status !== status) return false;
      if (q) {
        return (
          u.username.toLowerCase().includes(q)
          || u.email.toLowerCase().includes(q)
          || u.displayName.toLowerCase().includes(q)
        );
      }
      return true;
    });
}

export function getManagedUserDetail(userId) {
  const { sqlite } = getDatabase();
  const row = sqlite
    .prepare(
      `SELECT
        u.id,
        u.username,
        u.email,
        u.display_name AS displayName,
        u.role,
        u.status,
        u.must_change_password AS mustChangePassword,
        u.last_login_at AS lastLoginAt,
        u.created_at AS createdAt,
        u.updated_at AS updatedAt,
        COALESCE(dc.projectCount, 0) AS projectCount,
        COALESCE(dc.trashedProjectCount, 0) AS trashedProjectCount,
        COALESCE(fc.folderCount, 0) AS folderCount
       FROM users u
       LEFT JOIN (
         SELECT
           user_id,
           COUNT(*) AS projectCount,
           SUM(CASE WHEN is_trashed = 1 THEN 1 ELSE 0 END) AS trashedProjectCount
         FROM documents
         WHERE user_id = ?
         GROUP BY user_id
       ) dc ON dc.user_id = u.id
       LEFT JOIN (
         SELECT user_id, COUNT(*) AS folderCount
         FROM folders
         WHERE user_id = ?
         GROUP BY user_id
       ) fc ON fc.user_id = u.id
       WHERE u.id = ?`,
    )
    .get(userId, userId, userId);

  if (!row) return null;

  return {
    ...row,
    mustChangePassword: Boolean(row.mustChangePassword),
    projectCount: Number(row.projectCount ?? 0),
    trashedProjectCount: Number(row.trashedProjectCount ?? 0),
    folderCount: Number(row.folderCount ?? 0),
    recentActivity: listUserAuditLogs(userId, 15),
  };
}

export async function createManagedUser({
  actorUserId,
  username,
  email,
  displayName,
  role = 'user',
  temporaryPassword = '',
} = {}) {
  const normUsername = normalizeUsername(username);
  const normEmail = normalizeEmail(email);
  const cleanDisplayName = sanitizeDisplayName(displayName || normUsername, normUsername);
  const safeRole = role === 'admin' ? 'admin' : role === 'user' ? 'user' : null;

  if (!safeRole) {
    throw new AppHttpError(400, 'Role must be either user or admin.', 'INVALID_ROLE');
  }
  if (!isValidUsername(normUsername)) {
    throw new AppHttpError(
      400,
      'Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
      'INVALID_USERNAME',
    );
  }
  if (!isValidEmail(normEmail)) {
    throw new AppHttpError(400, 'Please enter a valid email address.', 'INVALID_EMAIL');
  }

  const plainTempPassword = typeof temporaryPassword === 'string' && temporaryPassword.trim() !== ''
    ? temporaryPassword
    : generateTemporaryPassword(16);

  const passwordHash = await hashPassword(plainTempPassword);
  const { sqlite } = getDatabase();
  const now = Date.now();
  const newUserId = generateEntityId('usr');

  const tx = sqlite.transaction(() => {
    const dup = sqlite
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(normUsername, normEmail);
    if (dup) {
      throw new AppHttpError(409, 'A user with that username or email already exists.', 'DUPLICATE_USER');
    }

    sqlite
      .prepare(
        `INSERT INTO users (
          id, username, email, display_name, role, status, password_hash,
          must_change_password, last_login_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', ?, 1, NULL, ?, ?)`,
      )
      .run(newUserId, normUsername, normEmail, cleanDisplayName, safeRole, passwordHash, now, now);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId,
    targetUserId: newUserId,
    action: 'user_created',
    details: { username: normUsername, role: safeRole, mustChangePassword: true },
  });

  return {
    user: getUserById(newUserId),
    temporaryPasswordOnce: plainTempPassword,
  };
}

export function updateManagedUser({
  actorUserId,
  targetUserId,
  username,
  email,
  displayName,
  role,
  status,
} = {}) {
  const { sqlite } = getDatabase();
  const now = Date.now();

  const tx = sqlite.transaction(() => {
    const target = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!target) {
      throw new AppHttpError(404, 'User not found.', 'USER_NOT_FOUND');
    }

    const nextUsername = username !== undefined ? normalizeUsername(username) : target.username;
    const nextEmail = email !== undefined ? normalizeEmail(email) : target.email;
    const nextDisplayName = displayName !== undefined
      ? sanitizeDisplayName(displayName, target.display_name)
      : target.display_name;
    const nextRole = role !== undefined ? role : target.role;
    const nextStatus = status !== undefined ? status : target.status;

    if (nextRole !== 'admin' && nextRole !== 'user') {
      throw new AppHttpError(400, 'Role must be user or admin.', 'INVALID_ROLE');
    }
    if (nextStatus !== 'active' && nextStatus !== 'disabled') {
      throw new AppHttpError(400, 'Status must be active or disabled.', 'INVALID_STATUS');
    }
    if (!isValidUsername(nextUsername)) {
      throw new AppHttpError(
        400,
        'Username must be 3–32 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
        'INVALID_USERNAME',
      );
    }
    if (!isValidEmail(nextEmail)) {
      throw new AppHttpError(400, 'Please enter a valid email address.', 'INVALID_EMAIL');
    }

    // Atomic Last-Admin Protection
    const wasActiveAdmin = target.role === 'admin' && target.status === 'active';
    const remainsActiveAdmin = nextRole === 'admin' && nextStatus === 'active';
    if (wasActiveAdmin && !remainsActiveAdmin) {
      const countRow = sqlite
        .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'")
        .get();
      if (Number(countRow?.count ?? 0) <= 1) {
        throw new AppHttpError(
          409,
          'Cannot demote or disable the last active administrator.',
          'LAST_ADMIN_PROTECTED',
        );
      }
    }

    const conflict = sqlite
      .prepare('SELECT id FROM users WHERE (username = ? OR email = ?) AND id != ?')
      .get(nextUsername, nextEmail, targetUserId);
    if (conflict) {
      throw new AppHttpError(409, 'Another user already uses that username or email.', 'DUPLICATE_USER');
    }

    sqlite
      .prepare(
        `UPDATE users
         SET username = ?, email = ?, display_name = ?, role = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextUsername, nextEmail, nextDisplayName, nextRole, nextStatus, now, targetUserId);

    if (nextStatus !== 'active') {
      sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(targetUserId);
    }
  });

  tx.immediate();

  const updated = getUserById(targetUserId);
  recordAuditLog({
    actorUserId,
    targetUserId,
    action: 'user_updated',
    details: {
      role: updated?.role,
      status: updated?.status,
    },
  });

  return updated;
}

export async function resetManagedUserPassword({
  actorUserId,
  targetUserId,
  newTemporaryPassword = '',
} = {}) {
  const target = getUserById(targetUserId);
  if (!target) {
    throw new AppHttpError(404, 'User not found.', 'USER_NOT_FOUND');
  }

  const plainTempPassword = typeof newTemporaryPassword === 'string' && newTemporaryPassword.trim() !== ''
    ? newTemporaryPassword
    : generateTemporaryPassword(16);

  const passwordHash = await hashPassword(plainTempPassword);
  const { sqlite } = getDatabase();
  const now = Date.now();

  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(
        `UPDATE users
         SET password_hash = ?, must_change_password = 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(passwordHash, now, targetUserId);
    sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(targetUserId);
  });

  tx.immediate();

  recordAuditLog({
    actorUserId,
    targetUserId,
    action: 'password_reset',
    details: { mustChangePassword: true, sessionsRevoked: true },
  });

  return {
    user: getUserById(targetUserId),
    temporaryPasswordOnce: plainTempPassword,
  };
}

export function deleteManagedUser({
  actorUserId,
  targetUserId,
  projectPolicy = 'reject',
  reassignToUserId = null,
} = {}) {
  if (actorUserId === targetUserId) {
    throw new AppHttpError(409, 'You cannot delete your own active administrator account.', 'SELF_DELETE_FORBIDDEN');
  }

  const { sqlite } = getDatabase();
  let candidateAssetPaths = [];
  let candidateThumbnailPaths = [];

  const tx = sqlite.transaction(() => {
    const target = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!target) {
      throw new AppHttpError(404, 'User not found.', 'USER_NOT_FOUND');
    }

    if (target.role === 'admin' && target.status === 'active') {
      const countRow = sqlite
        .prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'")
        .get();
      if (Number(countRow?.count ?? 0) <= 1) {
        throw new AppHttpError(409, 'Cannot delete the last active administrator.', 'LAST_ADMIN_PROTECTED');
      }
    }

    const docCountRow = sqlite
      .prepare('SELECT COUNT(*) AS count FROM documents WHERE user_id = ?')
      .get(targetUserId);
    const ownedDocsCount = Number(docCountRow?.count ?? 0);

    if (ownedDocsCount > 0) {
      if (projectPolicy === 'reassign') {
        if (!reassignToUserId || reassignToUserId === targetUserId) {
          throw new AppHttpError(400, 'Please select another active user to receive projects.', 'INVALID_REASSIGN_TARGET');
        }
        const recipient = sqlite.prepare('SELECT id, status FROM users WHERE id = ?').get(reassignToUserId);
        if (!recipient || recipient.status !== 'active') {
          throw new AppHttpError(400, 'Reassignment target user must exist and be active.', 'INVALID_REASSIGN_TARGET');
        }

        // Ensure unique slugs on reassigned projects and folders
        const docsToMove = sqlite.prepare('SELECT id, slug, title FROM documents WHERE user_id = ?').all(targetUserId);
        for (const doc of docsToMove) {
          const conflict = sqlite
            .prepare('SELECT id FROM documents WHERE user_id = ? AND slug = ?')
            .get(reassignToUserId, doc.slug);
          const nextSlug = conflict
            ? `${doc.slug.slice(0, 40)}-${doc.id.slice(-6)}`
            : doc.slug;
          sqlite
            .prepare('UPDATE documents SET user_id = ?, slug = ? WHERE id = ?')
            .run(reassignToUserId, nextSlug, doc.id);
        }

        const foldersToMove = sqlite.prepare('SELECT id, slug FROM folders WHERE user_id = ?').all(targetUserId);
        for (const folder of foldersToMove) {
          const conflict = sqlite
            .prepare('SELECT id FROM folders WHERE user_id = ? AND slug = ?')
            .get(reassignToUserId, folder.slug);
          const nextSlug = conflict
            ? `${folder.slug.slice(0, 40)}-${folder.id.slice(-6)}`
            : folder.slug;
          sqlite
            .prepare('UPDATE folders SET user_id = ?, slug = ? WHERE id = ?')
            .run(reassignToUserId, nextSlug, folder.id);
        }

        sqlite.prepare('UPDATE assets SET user_id = ? WHERE user_id = ?').run(reassignToUserId, targetUserId);
      } else if (projectPolicy === 'purge') {
        const thumbRows = sqlite
          .prepare(
            `SELECT DISTINCT thumbnail_path AS thumbnailPath
             FROM documents
             WHERE user_id = ? AND thumbnail_path IS NOT NULL`,
          )
          .all(targetUserId);

        const assetRows = sqlite
          .prepare(
            `SELECT DISTINCT storage_path AS storagePath
             FROM assets
             WHERE user_id = ? OR document_id IN (SELECT id FROM documents WHERE user_id = ?)`,
          )
          .all(targetUserId, targetUserId);

        sqlite
          .prepare('DELETE FROM assets WHERE user_id = ? OR document_id IN (SELECT id FROM documents WHERE user_id = ?)')
          .run(targetUserId, targetUserId);
        sqlite.prepare('DELETE FROM documents WHERE user_id = ?').run(targetUserId);
        sqlite.prepare('DELETE FROM folders WHERE user_id = ?').run(targetUserId);

        // Keep only paths no longer referenced by any remaining row
        candidateAssetPaths = assetRows
          .map((r) => r.storagePath)
          .filter((sp) => {
            const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE storage_path = ?').get(sp);
            return Number(ref?.count ?? 0) === 0;
          });

        candidateThumbnailPaths = thumbRows
          .map((r) => r.thumbnailPath)
          .filter((tp) => {
            const ref = sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE thumbnail_path = ?').get(tp);
            return Number(ref?.count ?? 0) === 0;
          });
      } else {
        throw new AppHttpError(
          409,
          `User still owns ${ownedDocsCount} project(s). Select reassignment or explicit project deletion first.`,
          'USER_HAS_PROJECTS',
          { ownedDocsCount },
        );
      }
    } else {
      sqlite.prepare('DELETE FROM folders WHERE user_id = ?').run(targetUserId);
      sqlite.prepare('UPDATE assets SET user_id = NULL WHERE user_id = ?').run(targetUserId);
    }

    sqlite.prepare('DELETE FROM user_sessions WHERE user_id = ?').run(targetUserId);
    sqlite.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
  });

  tx.immediate();

  // Safely unlink unreferenced asset & thumbnail files after DB commit with bounded retry & structured logging
  unlinkUnusedAssetPaths(candidateAssetPaths);
  unlinkUnusedThumbnailPaths(candidateThumbnailPaths);

  recordAuditLog({
    actorUserId,
    targetUserId: null,
    action: 'user_deleted',
    details: {
      deletedUserId: targetUserId,
      projectPolicy,
      reassignToUserId: projectPolicy === 'reassign' ? reassignToUserId : null,
    },
  });

  return { deleted: true, id: targetUserId };
}
