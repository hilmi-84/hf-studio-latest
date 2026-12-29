import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ENV } from '../config/env.js';

const MANIFEST_FORMAT = 'hf-studio-db-backup-v1';

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function isValidJson(raw, { expectObject = false, expectArray = false } = {}) {
  if (typeof raw !== 'string') return false;
  try {
    const parsed = JSON.parse(raw);
    if (expectArray) return Array.isArray(parsed);
    if (expectObject) return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
    return true;
  } catch {
    return false;
  }
}

function assertSafeFileTarget(targetPath, label = 'path') {
  if (typeof targetPath !== 'string' || targetPath.trim() === '' || targetPath.includes('\0')) {
    throw new Error(`Invalid ${label}.`);
  }
  return path.resolve(targetPath);
}

function listApplicationTables(sqlite) {
  return sqlite
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'
       ORDER BY name ASC`,
    )
    .all()
    .map((row) => row.name);
}

function quoteIdentifier(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function getTableCounts(sqlite, tables) {
  const counts = {};
  for (const table of tables) {
    const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`).get();
    counts[table] = Number(row?.count ?? 0);
  }
  return counts;
}

function getAppliedMigrations(sqlite) {
  const exists = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  if (!exists) return [];
  return sqlite
    .prepare('SELECT id, hash, created_at AS createdAt FROM "__drizzle_migrations" ORDER BY created_at ASC')
    .all();
}

function checkJsonColumn(sqlite, tableName, columnName, options) {
  const rows = sqlite
    .prepare(`SELECT id, ${quoteIdentifier(columnName)} AS value FROM ${quoteIdentifier(tableName)}`)
    .all();
  const invalidIds = [];
  for (const row of rows) {
    if (!isValidJson(row.value, options)) {
      invalidIds.push(row.id);
    }
  }
  return {
    checked: rows.length,
    invalidCount: invalidIds.length,
    invalidIds,
  };
}

/**
 * Performs a comprehensive, strictly read-only health & consistency inspection on a SQLite connection.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {{ now?: number }} [options]
 */
export function inspectDatabaseHealth(sqlite, { now = Date.now() } = {}) {
  const sqliteVersion = sqlite.prepare('SELECT sqlite_version() AS version').get()?.version ?? null;
  const journalMode = sqlite.pragma('journal_mode', { simple: true });
  const foreignKeysEnabled = Number(sqlite.pragma('foreign_keys', { simple: true })) === 1;
  const integrityRows = sqlite.pragma('integrity_check');
  const integrityOk = integrityRows.length === 1 && integrityRows[0]?.integrity_check === 'ok';
  const foreignKeyViolations = sqlite.pragma('foreign_key_check');

  const tables = listApplicationTables(sqlite);
  const tableSet = new Set(tables);
  const tableCounts = getTableCounts(sqlite, tables);
  const appliedMigrations = getAppliedMigrations(sqlite);

  const foreignKeysByTable = {};
  const indexesByTable = {};
  for (const table of tables) {
    const fks = sqlite.pragma(`foreign_key_list(${quoteIdentifier(table)})`);
    foreignKeysByTable[table] = fks.map((fk) => ({
      from: fk.from,
      table: fk.table,
      to: fk.to,
      onDelete: fk.on_delete,
      onUpdate: fk.on_update,
    }));

    const idxs = sqlite.pragma(`index_list(${quoteIdentifier(table)})`);
    indexesByTable[table] = idxs.map((idx) => ({
      name: idx.name,
      unique: Boolean(idx.unique),
      origin: idx.origin,
    }));
  }

  const consistency = {
    nullOwnerDocuments: 0,
    nullOwnerAssets: 0,
    orphanActivePageIds: [],
    documentsWithoutPages: [],
    crossUserDocumentFolders: [],
    crossUserFolderParents: [],
    activeDocumentsInTrashedFolders: [],
    activeFoldersInTrashedParents: [],
    expiredSessionsCount: 0,
    jsonChecks: {},
  };

  if (tableSet.has('documents')) {
    consistency.nullOwnerDocuments = Number(
      sqlite.prepare('SELECT COUNT(*) AS count FROM documents WHERE user_id IS NULL').get()?.count ?? 0,
    );
    consistency.jsonChecks['documents.metadata_json'] = checkJsonColumn(
      sqlite,
      'documents',
      'metadata_json',
      { expectObject: true },
    );
  }

  if (tableSet.has('assets')) {
    consistency.nullOwnerAssets = Number(
      sqlite.prepare('SELECT COUNT(*) AS count FROM assets WHERE user_id IS NULL').get()?.count ?? 0,
    );
  }

  if (tableSet.has('documents') && tableSet.has('pages')) {
    consistency.orphanActivePageIds = sqlite
      .prepare(
        `SELECT d.id, d.active_page_id AS activePageId
         FROM documents d
         LEFT JOIN pages p ON p.id = d.active_page_id AND p.document_id = d.id
         WHERE d.active_page_id IS NOT NULL AND p.id IS NULL`,
      )
      .all();

    consistency.documentsWithoutPages = sqlite
      .prepare(
        `SELECT d.id, d.title
         FROM documents d
         LEFT JOIN pages p ON p.document_id = d.id
         GROUP BY d.id
         HAVING COUNT(p.id) = 0`,
      )
      .all();

    consistency.jsonChecks['pages.nodes_json'] = checkJsonColumn(
      sqlite,
      'pages',
      'nodes_json',
      { expectArray: true },
    );
    consistency.jsonChecks['pages.metadata_json'] = checkJsonColumn(
      sqlite,
      'pages',
      'metadata_json',
      { expectObject: true },
    );
  }

  if (tableSet.has('documents') && tableSet.has('folders')) {
    consistency.crossUserDocumentFolders = sqlite
      .prepare(
        `SELECT d.id AS documentId, d.user_id AS documentUserId, f.id AS folderId, f.user_id AS folderUserId
         FROM documents d
         INNER JOIN folders f ON f.id = d.folder_id
         WHERE d.user_id IS NOT NULL AND d.user_id != f.user_id`,
      )
      .all();

    consistency.activeDocumentsInTrashedFolders = sqlite
      .prepare(
        `SELECT d.id AS documentId, f.id AS folderId
         FROM documents d
         INNER JOIN folders f ON f.id = d.folder_id
         WHERE d.is_trashed = 0 AND f.is_trashed = 1`,
      )
      .all();
  }

  if (tableSet.has('folders')) {
    consistency.crossUserFolderParents = sqlite
      .prepare(
        `SELECT c.id AS folderId, c.user_id AS childUserId, p.id AS parentId, p.user_id AS parentUserId
         FROM folders c
         INNER JOIN folders p ON p.id = c.parent_id
         WHERE c.user_id != p.user_id`,
      )
      .all();

    consistency.activeFoldersInTrashedParents = sqlite
      .prepare(
        `SELECT c.id AS folderId, p.id AS parentId
         FROM folders c
         INNER JOIN folders p ON p.id = c.parent_id
         WHERE c.is_trashed = 0 AND p.is_trashed = 1`,
      )
      .all();
  }

  if (tableSet.has('user_sessions')) {
    consistency.expiredSessionsCount = Number(
      sqlite.prepare('SELECT COUNT(*) AS count FROM user_sessions WHERE expires_at <= ?').get(now)?.count ?? 0,
    );
  }

  if (tableSet.has('audit_logs')) {
    consistency.jsonChecks['audit_logs.details_json'] = checkJsonColumn(
      sqlite,
      'audit_logs',
      'details_json',
      { expectObject: true },
    );
  }

  const invalidJsonCount = Object.values(consistency.jsonChecks).reduce(
    (sum, item) => sum + Number(item.invalidCount || 0),
    0,
  );

  const healthy = integrityOk
    && foreignKeyViolations.length === 0
    && invalidJsonCount === 0
    && consistency.orphanActivePageIds.length === 0
    && consistency.documentsWithoutPages.length === 0
    && consistency.crossUserDocumentFolders.length === 0
    && consistency.crossUserFolderParents.length === 0
    && consistency.activeDocumentsInTrashedFolders.length === 0
    && consistency.activeFoldersInTrashedParents.length === 0;

  return {
    healthy,
    sqliteVersion,
    journalMode,
    foreignKeysEnabled,
    integrityCheck: integrityRows,
    integrityOk,
    foreignKeyViolations,
    appliedMigrationCount: appliedMigrations.length,
    appliedMigrations,
    tableCount: tables.length,
    tables,
    tableCounts,
    foreignKeysByTable,
    indexesByTable,
    consistency,
    checkedAt: new Date(now).toISOString(),
  };
}

/**
 * Deletes expired sessions safely and returns how many rows were removed.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {number} [now]
 */
export function pruneExpiredSessions(sqlite, now = Date.now()) {
  const result = sqlite
    .prepare('DELETE FROM user_sessions WHERE expires_at <= ?')
    .run(now);
  return Number(result.changes || 0);
}

/**
 * Creates a WAL-safe online SQLite backup using better-sqlite3's native `.backup()`,
 * verifies the backup file immediately, and writes a JSON manifest with SHA-256 & row counts.
 */
export async function createDatabaseBackup({
  sourcePath = ENV.DB_PATH,
  backupDir = path.join(path.dirname(ENV.DB_PATH), 'backups'),
  label = 'manual',
} = {}) {
  const resolvedSource = assertSafeFileTarget(sourcePath, 'sourcePath');
  const resolvedBackupDir = assertSafeFileTarget(backupDir, 'backupDir');

  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`Source database does not exist: ${resolvedSource}`);
  }

  const safeLabel = String(label || 'manual')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'manual';

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseName = `hf-studio-${timestamp}-${safeLabel}.db`;
  const backupPath = path.join(resolvedBackupDir, baseName);
  const manifestPath = `${backupPath}.manifest.json`;

  if (!path.resolve(backupPath).startsWith(resolvedBackupDir + path.sep)) {
    throw new Error('Resolved backup destination escapes backup directory.');
  }

  fs.mkdirSync(resolvedBackupDir, { recursive: true });

  const sourceDb = new Database(resolvedSource, { readonly: true, fileMustExist: true });
  let sourceCounts = {};
  try {
    const tables = listApplicationTables(sourceDb);
    sourceCounts = getTableCounts(sourceDb, tables);
    await sourceDb.backup(backupPath);
  } finally {
    sourceDb.close();
  }

  // Verify the newly created backup file independently in read-only mode
  const verifyDb = new Database(backupPath, { readonly: true, fileMustExist: true });
  let backupHealth;
  try {
    backupHealth = inspectDatabaseHealth(verifyDb);
  } finally {
    verifyDb.close();
  }

  if (!backupHealth.integrityOk || backupHealth.foreignKeyViolations.length > 0) {
    fs.rmSync(backupPath, { force: true });
    throw new Error('Backup verification failed integrity or foreign key checks.');
  }

  const stats = fs.statSync(backupPath);
  const sha256 = sha256File(backupPath);

  const manifest = {
    format: MANIFEST_FORMAT,
    createdAt: new Date().toISOString(),
    label: safeLabel,
    backupFileName: baseName,
    byteSize: stats.size,
    sha256,
    sqliteVersion: backupHealth.sqliteVersion,
    appliedMigrationCount: backupHealth.appliedMigrationCount,
    appliedMigrations: backupHealth.appliedMigrations.map((m) => ({
      hash: m.hash,
      createdAt: m.createdAt,
    })),
    tableCount: backupHealth.tableCount,
    tableCounts: backupHealth.tableCounts,
    sourceTableCountsSnapshot: sourceCounts,
    integrityOk: backupHealth.integrityOk,
    foreignKeyViolations: backupHealth.foreignKeyViolations.length,
  };

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return {
    backupPath,
    manifestPath,
    manifest,
    health: backupHealth,
  };
}

/**
 * Verifies a SQLite backup file (and optional adjacent `.manifest.json` if present)
 * strictly in read-only mode without modifying any files.
 */
export function verifyDatabaseBackup(backupPath) {
  const resolvedBackup = assertSafeFileTarget(backupPath, 'backupPath');
  if (!fs.existsSync(resolvedBackup)) {
    throw new Error(`Backup file not found: ${resolvedBackup}`);
  }

  const manifestPath = `${resolvedBackup}.manifest.json`;
  const actualSha256 = sha256File(resolvedBackup);
  const stats = fs.statSync(resolvedBackup);

  let manifest = null;
  let checksumMatch = null;
  let rowCountsMatch = null;

  if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    checksumMatch = typeof manifest.sha256 === 'string' && manifest.sha256 === actualSha256;
  }

  const db = new Database(resolvedBackup, { readonly: true, fileMustExist: true });
  let health;
  try {
    health = inspectDatabaseHealth(db);
  } finally {
    db.close();
  }

  if (manifest && manifest.tableCounts && typeof manifest.tableCounts === 'object') {
    const manifestKeys = Object.keys(manifest.tableCounts).sort();
    const actualKeys = Object.keys(health.tableCounts).sort();
    rowCountsMatch = manifestKeys.length === actualKeys.length
      && manifestKeys.every((k, i) => k === actualKeys[i] && Number(manifest.tableCounts[k]) === Number(health.tableCounts[k]));
  }

  const valid = health.integrityOk
    && health.foreignKeyViolations.length === 0
    && (checksumMatch === null || checksumMatch === true)
    && (rowCountsMatch === null || rowCountsMatch === true);

  return {
    valid,
    backupPath: resolvedBackup,
    manifestPath: manifest ? manifestPath : null,
    byteSize: stats.size,
    sha256: actualSha256,
    checksumMatch,
    rowCountsMatch,
    health,
  };
}

/**
 * Restores a verified SQLite backup atomically to `targetPath`.
 * Always verifies the backup first, creates a pre-restore safety backup if `targetPath` exists,
 * stages the restored file on a temp path, verifies the staged file, and renames atomically.
 */
export async function restoreDatabaseBackup({
  backupPath,
  targetPath,
  safetyBackupDir = null,
} = {}) {
  const resolvedBackup = assertSafeFileTarget(backupPath, 'backupPath');
  const resolvedTarget = assertSafeFileTarget(targetPath, 'targetPath');

  const precheck = verifyDatabaseBackup(resolvedBackup);
  if (!precheck.valid) {
    throw new Error('Cannot restore from an invalid or corrupted backup file.');
  }

  const targetDir = path.dirname(resolvedTarget);
  fs.mkdirSync(targetDir, { recursive: true });

  let safetyBackup = null;
  if (fs.existsSync(resolvedTarget)) {
    const dir = safetyBackupDir
      ? assertSafeFileTarget(safetyBackupDir, 'safetyBackupDir')
      : path.join(targetDir, 'backups');
    safetyBackup = await createDatabaseBackup({
      sourcePath: resolvedTarget,
      backupDir: dir,
      label: 'pre-restore',
    });
  }

  const tempPath = path.join(
    targetDir,
    `.restore-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.tmp`,
  );

  try {
    fs.copyFileSync(resolvedBackup, tempPath);
    const tempCheck = verifyDatabaseBackup(tempPath);
    if (!tempCheck.valid) {
      throw new Error('Staged restore file failed post-copy verification.');
    }

    // Remove stale WAL/SHM sidecar files before swapping the main DB file atomically.
    // Callers MUST ensure no live SQLite connection is open on targetPath during restore.
    fs.rmSync(`${resolvedTarget}-wal`, { force: true });
    fs.rmSync(`${resolvedTarget}-shm`, { force: true });
    fs.renameSync(tempPath, resolvedTarget);
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }

  const postCheck = verifyDatabaseBackup(resolvedTarget);
  if (!postCheck.valid) {
    throw new Error('Restored database failed final verification.');
  }

  return {
    restored: true,
    backupPath: resolvedBackup,
    targetPath: resolvedTarget,
    safetyBackupPath: safetyBackup?.backupPath ?? null,
    health: postCheck.health,
  };
}

const STORAGE_AUDIT_BUCKETS = Object.freeze([
  { bucket: 'assets', table: 'assets', column: 'storage_path', orphanKey: 'orphanAssets' },
  { bucket: 'thumbnails', table: 'documents', column: 'thumbnail_path', orphanKey: 'orphanThumbnails' },
]);

const PROTECTED_DB_EXTENSIONS = /\.(?:db|db-wal|db-shm|sqlite|sqlite3|manifest\.json)$/i;
const SAFE_STORAGE_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}$/;

function isInsideDir(candidatePath, baseDir) {
  const resolvedCandidate = path.resolve(candidatePath);
  const resolvedBase = path.resolve(baseDir);
  return resolvedCandidate.startsWith(resolvedBase + path.sep);
}

function validateRelativeStorageEntry(rawPath) {
  if (typeof rawPath !== 'string') {
    return { valid: false, reason: 'non_string_path', normalized: '' };
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { valid: false, reason: 'empty_path', normalized: '' };
  }
  if (trimmed.includes('\0')) {
    return { valid: false, reason: 'null_byte', normalized: trimmed };
  }
  if (trimmed.includes('\\')) {
    return { valid: false, reason: 'backslash_separator', normalized: trimmed };
  }
  if (path.isAbsolute(trimmed) || trimmed.startsWith('/')) {
    return { valid: false, reason: 'absolute_path', normalized: trimmed };
  }
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('/') || trimmed.includes('..')) {
    return { valid: false, reason: 'path_traversal', normalized: trimmed };
  }
  if (PROTECTED_DB_EXTENSIONS.test(trimmed)) {
    return { valid: false, reason: 'protected_database_file', normalized: trimmed };
  }
  if (!SAFE_STORAGE_FILE_RE.test(trimmed)) {
    return { valid: false, reason: 'invalid_filename_format', normalized: trimmed };
  }
  return { valid: true, reason: null, normalized: trimmed };
}

function isProtectedStorageTarget(resolvedTarget, resolvedStorageRoot) {
  const backupsDir = path.join(resolvedStorageRoot, 'backups');
  if (resolvedTarget === backupsDir || isInsideDir(resolvedTarget, backupsDir)) {
    return true;
  }
  if (PROTECTED_DB_EXTENSIONS.test(path.basename(resolvedTarget))) {
    return true;
  }
  const dbPath = path.resolve(ENV.DB_PATH);
  if (
    resolvedTarget === dbPath
    || resolvedTarget === `${dbPath}-wal`
    || resolvedTarget === `${dbPath}-shm`
  ) {
    return true;
  }
  return false;
}

function collectReferencedPaths(sqlite, table, column) {
  const exists = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  if (!exists) return [];
  return sqlite
    .prepare(`SELECT id, ${quoteIdentifier(column)} AS storagePath FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} IS NOT NULL`)
    .all();
}

function countDbReferences(sqlite, table, column, relPath) {
  const exists = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  if (!exists) return 0;
  const row = sqlite
    .prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} = ?`)
    .get(relPath);
  return Number(row?.count ?? 0);
}

/**
 * Strictly read-only audit comparing physical files in `assets/` and `thumbnails/`
 * against database references in `assets.storage_path` and `documents.thumbnail_path`.
 * Never follows symlinks outside storage root and never modifies files or database rows.
 * @param {import('better-sqlite3').Database} sqlite
 * @param {{ storageDir?: string, now?: number }} [options]
 */
export function auditStorageConsistency(sqlite, {
  storageDir = ENV.STORAGE_DIR,
  now = Date.now(),
} = {}) {
  const resolvedStorageRoot = path.resolve(storageDir);
  let realStorageRoot = resolvedStorageRoot;
  if (fs.existsSync(resolvedStorageRoot)) {
    try {
      realStorageRoot = fs.realpathSync(resolvedStorageRoot);
    } catch {
      realStorageRoot = resolvedStorageRoot;
    }
  }

  const orphanAssets = [];
  const orphanThumbnails = [];
  const danglingReferences = [];
  const missingFiles = [];
  const invalidPaths = [];
  const errors = [];
  let totalFilesScanned = 0;
  let validFilesCount = 0;

  const bucketReports = {};

  for (const cfg of STORAGE_AUDIT_BUCKETS) {
    const bucketDir = path.join(resolvedStorageRoot, cfg.bucket);
    const refRows = collectReferencedPaths(sqlite, cfg.table, cfg.column);
    const validRefSet = new Set();

    let realBucketDir = null;
    const bucketExists = fs.existsSync(bucketDir);
    if (bucketExists) {
      try {
        const lstat = fs.lstatSync(bucketDir);
        if (lstat.isSymbolicLink()) {
          const targetReal = fs.realpathSync(bucketDir);
          if (!isInsideDir(targetReal, realStorageRoot)) {
            invalidPaths.push({
              source: 'fs',
              bucket: cfg.bucket,
              path: cfg.bucket,
              reason: 'bucket_symlink_escape',
            });
            bucketReports[cfg.bucket] = { exists: true, filesScanned: 0, validRefs: 0, skipped: true };
            continue;
          }
          realBucketDir = targetReal;
        } else {
          realBucketDir = fs.realpathSync(bucketDir);
        }
      } catch (err) {
        errors.push({
          bucket: cfg.bucket,
          path: cfg.bucket,
          code: err?.code || 'STAT_ERROR',
          message: `Failed to inspect ${cfg.bucket} directory.`,
        });
        bucketReports[cfg.bucket] = { exists: true, filesScanned: 0, validRefs: 0, skipped: true };
        continue;
      }
    }

    // Validate DB references first
    for (const row of refRows) {
      const check = validateRelativeStorageEntry(row.storagePath);
      if (!check.valid) {
        invalidPaths.push({
          source: 'db',
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: String(row.storagePath ?? ''),
          reason: check.reason,
        });
        danglingReferences.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: String(row.storagePath ?? ''),
          reason: check.reason,
        });
        continue;
      }

      const relName = check.normalized;
      validRefSet.add(relName);
      const candidatePath = path.resolve(bucketDir, relName);

      if (!isInsideDir(candidatePath, bucketDir)) {
        invalidPaths.push({
          source: 'db',
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'path_outside_bucket',
        });
        danglingReferences.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'path_outside_bucket',
        });
        continue;
      }

      if (!bucketExists || !realBucketDir) {
        missingFiles.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
        });
        danglingReferences.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'missing_file',
        });
        continue;
      }

      let entryLstat = null;
      try {
        entryLstat = fs.lstatSync(candidatePath);
      } catch (err) {
        if (err?.code === 'ENOENT') {
          missingFiles.push({
            bucket: cfg.bucket,
            table: cfg.table,
            id: row.id,
            path: relName,
          });
          danglingReferences.push({
            bucket: cfg.bucket,
            table: cfg.table,
            id: row.id,
            path: relName,
            reason: 'missing_file',
          });
        } else {
          errors.push({
            bucket: cfg.bucket,
            path: relName,
            code: err?.code || 'STAT_ERROR',
            message: 'Unable to stat referenced file.',
          });
        }
        continue;
      }

      if (entryLstat.isSymbolicLink()) {
        invalidPaths.push({
          source: 'fs',
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'symlink_not_allowed',
        });
        danglingReferences.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'symlink_not_allowed',
        });
        continue;
      }

      if (!entryLstat.isFile()) {
        invalidPaths.push({
          source: 'fs',
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'non_regular_file',
        });
        danglingReferences.push({
          bucket: cfg.bucket,
          table: cfg.table,
          id: row.id,
          path: relName,
          reason: 'non_regular_file',
        });
      }
    }

    // Scan physical bucket directory without following symlinks
    let bucketFilesScanned = 0;
    let bucketValidFiles = 0;
    if (bucketExists && realBucketDir) {
      let dirEntries = [];
      try {
        dirEntries = fs.readdirSync(bucketDir, { withFileTypes: true });
      } catch (err) {
        errors.push({
          bucket: cfg.bucket,
          path: cfg.bucket,
          code: err?.code || 'READDIR_ERROR',
          message: `Failed to read ${cfg.bucket} directory.`,
        });
      }

      for (const entry of dirEntries) {
        const name = entry.name;
        if (name === '.gitkeep') continue;
        bucketFilesScanned += 1;
        totalFilesScanned += 1;

        const fullPath = path.resolve(bucketDir, name);
        if (!isInsideDir(fullPath, bucketDir) || isProtectedStorageTarget(fullPath, resolvedStorageRoot)) {
          invalidPaths.push({
            source: 'fs',
            bucket: cfg.bucket,
            path: name,
            reason: isProtectedStorageTarget(fullPath, resolvedStorageRoot)
              ? 'protected_database_file'
              : 'path_outside_bucket',
          });
          continue;
        }

        let lstat = null;
        try {
          lstat = fs.lstatSync(fullPath);
        } catch (err) {
          errors.push({
            bucket: cfg.bucket,
            path: name,
            code: err?.code || 'STAT_ERROR',
            message: 'Unable to stat storage entry.',
          });
          continue;
        }

        if (lstat.isSymbolicLink()) {
          let escapesRoot = true;
          try {
            const realTarget = fs.realpathSync(fullPath);
            escapesRoot = !isInsideDir(realTarget, realStorageRoot);
          } catch {
            escapesRoot = true;
          }
          invalidPaths.push({
            source: 'fs',
            bucket: cfg.bucket,
            path: name,
            reason: escapesRoot ? 'symlink_escape' : 'symlink_not_allowed',
          });
          continue;
        }

        if (!lstat.isFile()) {
          invalidPaths.push({
            source: 'fs',
            bucket: cfg.bucket,
            path: name,
            reason: 'unexpected_directory_or_entry',
          });
          continue;
        }

        let realFile = null;
        try {
          realFile = fs.realpathSync(fullPath);
        } catch (err) {
          errors.push({
            bucket: cfg.bucket,
            path: name,
            code: err?.code || 'REALPATH_ERROR',
            message: 'Unable to resolve file path.',
          });
          continue;
        }

        if (!isInsideDir(realFile, realBucketDir)) {
          invalidPaths.push({
            source: 'fs',
            bucket: cfg.bucket,
            path: name,
            reason: 'path_outside_bucket',
          });
          continue;
        }

        if (validRefSet.has(name)) {
          validFilesCount += 1;
          bucketValidFiles += 1;
        } else {
          const orphanRecord = {
            bucket: cfg.bucket,
            fileName: name,
            byteSize: Number(lstat.size || 0),
            modifiedAt: new Date(lstat.mtimeMs).toISOString(),
          };
          if (cfg.orphanKey === 'orphanAssets') {
            orphanAssets.push(orphanRecord);
          } else {
            orphanThumbnails.push(orphanRecord);
          }
        }
      }
    }

    bucketReports[cfg.bucket] = {
      exists: bucketExists,
      filesScanned: bucketFilesScanned,
      referencedCount: validRefSet.size,
      validFiles: bucketValidFiles,
    };
  }

  const recommendations = [];
  if (orphanAssets.length > 0 || orphanThumbnails.length > 0) {
    recommendations.push(
      'Run storage-reconcile in dry-run mode first, then quarantine with --apply --confirm-reconcile.',
    );
  }
  if (missingFiles.length > 0) {
    recommendations.push(
      'Inspect missing referenced files from backups or restore missing thumbnails/assets before modifying database records.',
    );
  }
  if (invalidPaths.length > 0) {
    recommendations.push(
      'Review invalid storage paths and symlinks manually; reconciliation refuses to touch or follow them automatically.',
    );
  }
  if (errors.length > 0) {
    recommendations.push(
      'Check filesystem permissions for entries reported in errors before retrying reconciliation.',
    );
  }
  if (recommendations.length === 0) {
    recommendations.push('Storage and database references are consistent. No action required.');
  }

  const healthy = orphanAssets.length === 0
    && orphanThumbnails.length === 0
    && danglingReferences.length === 0
    && missingFiles.length === 0
    && invalidPaths.length === 0
    && errors.length === 0;

  return {
    readOnly: true,
    healthy,
    storageDir: resolvedStorageRoot,
    checkedAt: new Date(now).toISOString(),
    totalFilesScanned,
    validFilesCount,
    summary: {
      totalFilesScanned,
      validFilesCount,
      orphanAssets: orphanAssets.length,
      orphanThumbnails: orphanThumbnails.length,
      danglingReferences: danglingReferences.length,
      missingFiles: missingFiles.length,
      invalidPaths: invalidPaths.length,
      errors: errors.length,
    },
    buckets: bucketReports,
    orphanAssets,
    orphanThumbnails,
    danglingReferences,
    missingFiles,
    invalidPaths,
    errors,
    recommendations,
  };
}

/**
 * Safely reconciles orphan asset/thumbnail files.
 * Defaults to dry-run (`dryRun: true`). Destructive actions require `dryRun: false` AND `confirm: true`.
 * Re-validates DB references, symlink status, and storage containment right before acting on each file.
 */
export function reconcileStorageOrphans(sqlite, {
  storageDir = ENV.STORAGE_DIR,
  dryRun = true,
  confirm = false,
  mode = 'quarantine',
  quarantineDir = null,
  beforeFileAction = null,
  now = Date.now(),
} = {}) {
  const safeMode = mode === 'delete' ? 'delete' : 'quarantine';
  const effectiveDryRun = Boolean(dryRun || !confirm);
  const resolvedStorageRoot = path.resolve(storageDir);
  const backupsDir = path.join(resolvedStorageRoot, 'backups');

  const audit = auditStorageConsistency(sqlite, { storageDir: resolvedStorageRoot, now });

  const candidates = [
    ...audit.orphanAssets.map((item) => ({ ...item, table: 'assets', column: 'storage_path' })),
    ...audit.orphanThumbnails.map((item) => ({ ...item, table: 'documents', column: 'thumbnail_path' })),
  ];

  const runId = new Date(now).toISOString().replace(/[:.]/g, '-');
  const resolvedQuarantineBase = quarantineDir
    ? path.resolve(quarantineDir)
    : path.join(resolvedStorageRoot, 'quarantine');
  const runQuarantineDir = path.join(resolvedQuarantineBase, `run-${runId}`);

  if (safeMode === 'quarantine') {
    if (
      resolvedQuarantineBase === backupsDir
      || isInsideDir(resolvedQuarantineBase, backupsDir)
      || isInsideDir(backupsDir, resolvedQuarantineBase)
    ) {
      throw new Error('Quarantine directory must not overlap with the database backups directory.');
    }
    if (isProtectedStorageTarget(resolvedQuarantineBase, resolvedStorageRoot)) {
      throw new Error('Quarantine directory cannot be a protected database path.');
    }
  }

  const actions = [];
  const skipped = [];
  const failures = [];
  const manifestEntries = [];

  for (const candidate of candidates) {
    const bucketDir = path.join(resolvedStorageRoot, candidate.bucket);
    const fullPath = path.resolve(bucketDir, candidate.fileName);

    if (effectiveDryRun) {
      actions.push({
        status: 'would_' + safeMode,
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        byteSize: candidate.byteSize,
      });
      continue;
    }

    // Optional hook for race-condition testing (e.g., simulate DB insert between audit & reconcile)
    if (typeof beforeFileAction === 'function') {
      beforeFileAction(candidate);
    }

    // Race-condition safeguard 1: validate filename & containment
    const nameCheck = validateRelativeStorageEntry(candidate.fileName);
    if (!nameCheck.valid || !isInsideDir(fullPath, bucketDir) || isProtectedStorageTarget(fullPath, resolvedStorageRoot)) {
      skipped.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        reason: nameCheck.valid ? 'protected_or_outside_bucket' : nameCheck.reason,
      });
      continue;
    }

    // Race-condition safeguard 2: re-check database references immediately before action
    let refCount = 0;
    try {
      refCount = countDbReferences(sqlite, candidate.table, candidate.column, candidate.fileName);
    } catch (err) {
      failures.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        code: err?.code || 'DB_RECHECK_ERROR',
        message: 'Aborted action because database reference re-check failed.',
      });
      continue;
    }
    if (refCount > 0) {
      skipped.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        reason: 'newly_referenced',
        refCount,
      });
      continue;
    }

    // Race-condition safeguard 3: re-verify lstat (no symlink) and realpath containment
    let lstat = null;
    try {
      lstat = fs.lstatSync(fullPath);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        skipped.push({ bucket: candidate.bucket, fileName: candidate.fileName, reason: 'vanished' });
      } else {
        failures.push({
          bucket: candidate.bucket,
          fileName: candidate.fileName,
          code: err?.code || 'STAT_ERROR',
          message: 'Unable to re-validate file before action.',
        });
      }
      continue;
    }

    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      skipped.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        reason: 'symlink_or_non_regular_file',
      });
      continue;
    }

    try {
      const realBucket = fs.realpathSync(bucketDir);
      const realFile = fs.realpathSync(fullPath);
      if (!isInsideDir(realFile, realBucket)) {
        skipped.push({
          bucket: candidate.bucket,
          fileName: candidate.fileName,
          reason: 'path_outside_bucket',
        });
        continue;
      }
    } catch (err) {
      failures.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        code: err?.code || 'REALPATH_ERROR',
        message: 'Failed realpath containment check.',
      });
      continue;
    }

    try {
      if (safeMode === 'quarantine') {
        const destBucketDir = path.join(runQuarantineDir, candidate.bucket);
        fs.mkdirSync(destBucketDir, { recursive: true });
        const destPath = path.join(destBucketDir, candidate.fileName);
        if (!isInsideDir(destPath, runQuarantineDir)) {
          skipped.push({
            bucket: candidate.bucket,
            fileName: candidate.fileName,
            reason: 'quarantine_escape_blocked',
          });
          continue;
        }
        const sha256 = sha256File(fullPath);
        try {
          fs.renameSync(fullPath, destPath);
        } catch (moveErr) {
          if (moveErr?.code === 'EXDEV') {
            fs.copyFileSync(fullPath, destPath);
            fs.unlinkSync(fullPath);
          } else {
            throw moveErr;
          }
        }
        manifestEntries.push({
          bucket: candidate.bucket,
          fileName: candidate.fileName,
          quarantinedRelativePath: path.join(candidate.bucket, candidate.fileName),
          byteSize: Number(lstat.size || 0),
          sha256,
        });
        actions.push({
          status: 'quarantined',
          bucket: candidate.bucket,
          fileName: candidate.fileName,
          byteSize: Number(lstat.size || 0),
        });
      } else {
        fs.unlinkSync(fullPath);
        actions.push({
          status: 'deleted',
          bucket: candidate.bucket,
          fileName: candidate.fileName,
          byteSize: Number(lstat.size || 0),
        });
      }
    } catch (err) {
      failures.push({
        bucket: candidate.bucket,
        fileName: candidate.fileName,
        code: err?.code || 'RECONCILE_ERROR',
        message: `Failed to ${safeMode} orphan file.`,
      });
    }
  }

  let manifestPath = null;
  if (!effectiveDryRun && safeMode === 'quarantine' && manifestEntries.length > 0) {
    fs.mkdirSync(runQuarantineDir, { recursive: true });
    manifestPath = path.join(runQuarantineDir, 'manifest.json');
    fs.writeFileSync(
      manifestPath,
      `${JSON.stringify({
        format: 'hf-studio-storage-quarantine-v1',
        createdAt: new Date(now).toISOString(),
        storageDir: resolvedStorageRoot,
        entries: manifestEntries,
      }, null, 2)}\n`,
      'utf8',
    );
  }

  return {
    dryRun: effectiveDryRun,
    requiresConfirmation: !confirm && candidates.length > 0,
    mode: safeMode,
    executedAt: new Date(now).toISOString(),
    storageDir: resolvedStorageRoot,
    quarantineDir: !effectiveDryRun && safeMode === 'quarantine' && manifestEntries.length > 0 ? runQuarantineDir : null,
    manifestPath,
    auditSummary: audit.summary,
    actionCount: actions.length,
    skippedCount: skipped.length,
    failureCount: failures.length,
    actions,
    skipped,
    failures,
    invalidPathsPreserved: audit.invalidPaths.length,
  };
}

/**
 * Restores quarantined orphan files listed in a quarantine manifest back to their original bucket.
 * Refuses to overwrite existing files or follow paths escaping storage root.
 */
export function restoreQuarantinedFiles({
  manifestPath,
  storageDir = ENV.STORAGE_DIR,
} = {}) {
  const resolvedManifest = assertSafeFileTarget(manifestPath, 'manifestPath');
  if (!fs.existsSync(resolvedManifest)) {
    throw new Error(`Quarantine manifest not found: ${resolvedManifest}`);
  }
  const manifest = JSON.parse(fs.readFileSync(resolvedManifest, 'utf8'));
  if (!manifest || !Array.isArray(manifest.entries)) {
    throw new Error('Invalid quarantine manifest format.');
  }

  const runDir = path.dirname(resolvedManifest);
  const resolvedStorageRoot = path.resolve(storageDir);
  const restored = [];
  const skipped = [];
  const failures = [];

  for (const entry of manifest.entries) {
    const bucket = entry?.bucket === 'assets' || entry?.bucket === 'thumbnails' ? entry.bucket : null;
    const nameCheck = validateRelativeStorageEntry(entry?.fileName);
    if (!bucket || !nameCheck.valid) {
      skipped.push({ fileName: String(entry?.fileName || ''), reason: 'invalid_manifest_entry' });
      continue;
    }

    const srcPath = path.resolve(runDir, bucket, nameCheck.normalized);
    const destBucketDir = path.join(resolvedStorageRoot, bucket);
    const destPath = path.resolve(destBucketDir, nameCheck.normalized);
    if (!isInsideDir(srcPath, runDir) || !isInsideDir(destPath, destBucketDir)) {
      skipped.push({ bucket, fileName: nameCheck.normalized, reason: 'path_escape_blocked' });
      continue;
    }
    if (!fs.existsSync(srcPath)) {
      skipped.push({ bucket, fileName: nameCheck.normalized, reason: 'source_missing' });
      continue;
    }
    if (fs.existsSync(destPath)) {
      skipped.push({ bucket, fileName: nameCheck.normalized, reason: 'destination_exists' });
      continue;
    }

    try {
      fs.mkdirSync(destBucketDir, { recursive: true });
      fs.renameSync(srcPath, destPath);
      restored.push({ bucket, fileName: nameCheck.normalized });
    } catch (err) {
      failures.push({
        bucket,
        fileName: nameCheck.normalized,
        code: err?.code || 'RESTORE_ERROR',
      });
    }
  }

  return {
    restoredCount: restored.length,
    skippedCount: skipped.length,
    failureCount: failures.length,
    restored,
    skipped,
    failures,
  };
}
