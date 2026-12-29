import fs from 'node:fs';
import { and, desc, eq } from 'drizzle-orm';
import { documents } from '../../../../database/schema/index.js';
import { getDatabase, getDatabaseDiagnostics } from '../database/client.js';
import { ensureStorageDirectories } from '../storage/paths.js';

function loadPackageVersion() {
  try {
    const raw = fs.readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed?.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fallback below only if package.json cannot be read
  }
  return '0.0.0';
}

export const APP_VERSION = loadPackageVersion();

export function getAppVersion() {
  return APP_VERSION;
}

export function getSystemHealth(stage = 'STAGE-10.5') {
  const storageDirs = ensureStorageDirectories();
  const dbDiag = getDatabaseDiagnostics();
  const storageReady = storageDirs.every((dir) => dir.ready);

  return {
    status: dbDiag.connected && storageReady ? 'ok' : 'degraded',
    app: 'hf-studio',
    version: APP_VERSION,
    appVersion: APP_VERSION,
    stage,
    architecture: 'express-ejs-esm',
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      uptimeSeconds: Math.floor(process.uptime()),
    },
    database: {
      connected: dbDiag.connected,
      driver: 'better-sqlite3',
      orm: 'drizzle-orm',
      sqliteVersion: dbDiag.sqliteVersion,
      appliedMigrations: dbDiag.appliedMigrations,
      tableCount: dbDiag.tableCount,
      documentCount: dbDiag.documentCount,
    },
    storage: {
      ready: storageReady,
      directories: storageDirs,
    },
    timestamp: new Date().toISOString(),
  };
}

export function listDocumentsForUser(userId) {
  if (!userId) return [];
  const { db } = getDatabase();
  return db
    .select({
      id: documents.id,
      slug: documents.slug,
      title: documents.title,
      status: documents.status,
      revision: documents.revision,
      schemaVersion: documents.schemaVersion,
      folderId: documents.folderId,
      isTrashed: documents.isTrashed,
      lastOpenedAt: documents.lastOpenedAt,
      updatedAt: documents.updatedAt,
    })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.isTrashed, false)))
    .orderBy(desc(documents.updatedAt))
    .all();
}
