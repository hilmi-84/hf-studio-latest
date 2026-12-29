import path from 'node:path';

export const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..');

const configuredDbPath = process.env.HF_STUDIO_DB_PATH
  ?? process.env.HF_FIG_DB_PATH
  ?? process.env.FIGMI_DB_PATH;
const configuredStorageDir = process.env.HF_STUDIO_STORAGE_DIR
  ?? process.env.HF_FIG_STORAGE_DIR;

function resolveConfiguredPath(rawPath, fallbackPath) {
  if (typeof rawPath === 'string' && rawPath.trim() !== '') {
    const trimmed = rawPath.trim();
    return path.isAbsolute(trimmed) ? trimmed : path.resolve(WORKSPACE_ROOT, trimmed);
  }
  return fallbackPath;
}

const rawSessionTtl = Number(
  process.env.HF_STUDIO_SESSION_TTL_HOURS
    ?? process.env.HF_FIG_SESSION_TTL_HOURS
    ?? 168,
);
const rawBootstrapSecret = process.env.HF_STUDIO_BOOTSTRAP_SECRET
  ?? process.env.HF_FIG_BOOTSTRAP_SECRET;
const rawTrustProxy = process.env.HF_STUDIO_TRUST_PROXY
  ?? process.env.HF_FIG_TRUST_PROXY;
const rawCookieSecure = process.env.HF_STUDIO_COOKIE_SECURE
  ?? process.env.HF_FIG_COOKIE_SECURE;

const configuredPort = process.env.DEFAULT_APP_PORT
  || (process.env.PORT && process.env.PORT !== '8080' ? process.env.PORT : 3000);

export const ENV = {
  PORT: Number(configuredPort),
  HOST: '0.0.0.0',
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  DB_PATH: resolveConfiguredPath(
    configuredDbPath,
    path.join(WORKSPACE_ROOT, 'storage', 'hf-studio.db'),
  ),
  STORAGE_DIR: resolveConfiguredPath(
    configuredStorageDir,
    path.join(WORKSPACE_ROOT, 'storage'),
  ),
  BOOTSTRAP_SECRET: typeof rawBootstrapSecret === 'string'
    ? rawBootstrapSecret.trim()
    : '',
  SESSION_TTL_HOURS: Number.isFinite(rawSessionTtl) && rawSessionTtl >= 1 && rawSessionTtl <= 8760
    ? rawSessionTtl
    : 168,
  TRUST_PROXY: rawTrustProxy === '1' || rawTrustProxy === 'true' || Boolean(process.env.APP_URL),
  COOKIE_SECURE: rawCookieSecure === '1' || rawCookieSecure === 'true'
    ? true
    : rawCookieSecure === '0' || rawCookieSecure === 'false'
      ? false
      : null,
};
