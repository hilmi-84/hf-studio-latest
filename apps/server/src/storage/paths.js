import fs from 'node:fs';
import path from 'node:path';
import { ENV } from '../config/env.js';

export function getStorageRoot() {
  return path.resolve(ENV.STORAGE_DIR);
}

export function getStorageDirs() {
  const root = getStorageRoot();
  return {
    documents: path.join(root, 'documents'),
    assets: path.join(root, 'assets'),
    thumbnails: path.join(root, 'thumbnails'),
  };
}

export const STORAGE_ROOT = getStorageRoot();
export const STORAGE_DIRS = getStorageDirs();

export function ensureStorageDirectories() {
  const dirs = getStorageDirs();
  const names = ['documents', 'assets', 'thumbnails'];
  return names.map((name) => {
    const dirPath = dirs[name];
    fs.mkdirSync(dirPath, { recursive: true });
    return {
      name,
      ready: fs.existsSync(dirPath),
    };
  });
}

export function resolveSafeStoragePath(bucket, relativeTarget) {
  const dirs = getStorageDirs();
  const baseDir = dirs[bucket];
  if (!baseDir) {
    throw new Error(`Unknown storage bucket "${bucket}"`);
  }
  if (
    typeof relativeTarget !== 'string'
    || relativeTarget.trim() === ''
    || relativeTarget.includes('\0')
    || relativeTarget.includes('\\')
  ) {
    throw new Error(`Invalid storage target for ${bucket}`);
  }
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, relativeTarget);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Invalid storage path outside ${bucket} directory`);
  }
  return resolved;
}
