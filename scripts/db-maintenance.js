import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ENV } from '../apps/server/src/config/env.js';
import {
  auditStorageConsistency,
  createDatabaseBackup,
  inspectDatabaseHealth,
  reconcileStorageOrphans,
  restoreDatabaseBackup,
  restoreQuarantinedFiles,
  verifyDatabaseBackup,
} from '../apps/server/src/database/maintenance.js';

const [command = 'check', ...args] = process.argv.slice(2);

function parsePositionalAndFlags(rawArgs) {
  const positionals = [];
  const flags = new Set();
  const values = {};
  for (let i = 0; i < rawArgs.length; i += 1) {
    const token = rawArgs[i];
    if (token === '--quarantine-dir' && rawArgs[i + 1]) {
      values.quarantineDir = rawArgs[i + 1];
      i += 1;
    } else if (token.startsWith('--')) {
      flags.add(token);
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags, values };
}

async function run() {
  if (command === 'check') {
    const dbPath = path.resolve(args[0] || ENV.DB_PATH);
    if (!fs.existsSync(dbPath)) {
      console.error(`Database file not found: ${dbPath}`);
      process.exitCode = 1;
      return;
    }
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const report = inspectDatabaseHealth(db);
      console.log(JSON.stringify({ dbPath, ...report }, null, 2));
      if (!report.healthy) {
        process.exitCode = 1;
      }
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'backup') {
    const label = args[0] || 'manual';
    const result = await createDatabaseBackup({
      sourcePath: ENV.DB_PATH,
      label,
    });
    console.log(
      JSON.stringify(
        {
          backupPath: result.backupPath,
          manifestPath: result.manifestPath,
          byteSize: result.manifest.byteSize,
          sha256: result.manifest.sha256,
          tableCounts: result.manifest.tableCounts,
          appliedMigrationCount: result.manifest.appliedMigrationCount,
          integrityOk: result.manifest.integrityOk,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === 'verify') {
    const backupPath = args[0];
    if (!backupPath) {
      console.error('Usage: node scripts/db-maintenance.js verify <backup-file-path>');
      process.exitCode = 1;
      return;
    }
    const result = verifyDatabaseBackup(backupPath);
    console.log(
      JSON.stringify(
        {
          valid: result.valid,
          backupPath: result.backupPath,
          byteSize: result.byteSize,
          sha256: result.sha256,
          checksumMatch: result.checksumMatch,
          rowCountsMatch: result.rowCountsMatch,
          integrityOk: result.health.integrityOk,
          foreignKeyViolations: result.health.foreignKeyViolations.length,
          tableCounts: result.health.tableCounts,
        },
        null,
        2,
      ),
    );
    if (!result.valid) {
      process.exitCode = 1;
    }
    return;
  }

  if (command === 'restore') {
    const backupPath = args[0];
    const targetPath = args[1] || ENV.DB_PATH;
    const confirmed = args.includes('--confirm-restore');
    if (!backupPath || !confirmed) {
      console.error(
        'Usage: node scripts/db-maintenance.js restore <backup-file-path> [target-db-path] --confirm-restore',
      );
      process.exitCode = 1;
      return;
    }
    const result = await restoreDatabaseBackup({ backupPath, targetPath });
    console.log(
      JSON.stringify(
        {
          restored: result.restored,
          targetPath: result.targetPath,
          safetyBackupPath: result.safetyBackupPath,
          integrityOk: result.health.integrityOk,
          foreignKeyViolations: result.health.foreignKeyViolations.length,
          tableCounts: result.health.tableCounts,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === 'storage-audit') {
    const { positionals } = parsePositionalAndFlags(args);
    const dbPath = path.resolve(positionals[0] || ENV.DB_PATH);
    const storageDir = path.resolve(positionals[1] || ENV.STORAGE_DIR);
    if (!fs.existsSync(dbPath)) {
      console.error(`Database file not found: ${dbPath}`);
      process.exitCode = 1;
      return;
    }
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const report = auditStorageConsistency(db, { storageDir });
      console.log(JSON.stringify({ dbPath, ...report }, null, 2));
      if (!report.healthy) {
        process.exitCode = 1;
      }
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'storage-reconcile') {
    const { positionals, flags, values } = parsePositionalAndFlags(args);
    const dbPath = path.resolve(positionals[0] || ENV.DB_PATH);
    const storageDir = path.resolve(positionals[1] || ENV.STORAGE_DIR);
    const wantsApply = flags.has('--apply');
    const confirmed = flags.has('--confirm-reconcile');
    const explicitDryRun = flags.has('--dry-run');
    const mode = flags.has('--delete') ? 'delete' : 'quarantine';

    if (wantsApply && !confirmed) {
      console.error(
        'Refusing to run destructive reconciliation without --confirm-reconcile. Use --dry-run to preview.',
      );
      process.exitCode = 1;
      return;
    }

    if (!fs.existsSync(dbPath)) {
      console.error(`Database file not found: ${dbPath}`);
      process.exitCode = 1;
      return;
    }

    const dryRun = explicitDryRun || !wantsApply || !confirmed;
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      const report = reconcileStorageOrphans(db, {
        storageDir,
        dryRun,
        confirm: confirmed && wantsApply && !explicitDryRun,
        mode,
        quarantineDir: values.quarantineDir || null,
      });
      console.log(JSON.stringify({ dbPath, ...report }, null, 2));
      if (report.failureCount > 0) {
        process.exitCode = 1;
      }
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'storage-restore-quarantine') {
    const { positionals, flags } = parsePositionalAndFlags(args);
    const manifestPath = positionals[0];
    const storageDir = path.resolve(positionals[1] || ENV.STORAGE_DIR);
    if (!manifestPath || !flags.has('--confirm-restore')) {
      console.error(
        'Usage: node scripts/db-maintenance.js storage-restore-quarantine <manifest.json> [storage-dir] --confirm-restore',
      );
      process.exitCode = 1;
      return;
    }
    const result = restoreQuarantinedFiles({ manifestPath, storageDir });
    console.log(JSON.stringify(result, null, 2));
    if (result.failureCount > 0) {
      process.exitCode = 1;
    }
    return;
  }

  console.error(
    `Unknown command "${command}". Expected one of: check, backup, verify, restore, storage-audit, storage-reconcile, storage-restore-quarantine.`,
  );
  process.exitCode = 1;
}

run().catch((err) => {
  console.error('Database maintenance error:', err?.message || err);
  process.exitCode = 1;
});
