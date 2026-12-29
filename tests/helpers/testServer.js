import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../../apps/server/src/app.js';
import { ENV } from '../../apps/server/src/config/env.js';
import { closeDatabase } from '../../apps/server/src/database/client.js';
import { resetRateLimiters } from '../../apps/server/src/middleware/rateLimit.js';

export function extractCsrfTokenFromHtml(html) {
  const metaMatch = html.match(/<meta\s+name="csrf-token"\s+content="([^"]*)"/i);
  if (metaMatch) return metaMatch[1];
  const inputMatch = html.match(/<input[^>]+name="_csrf"[^>]+value="([^"]*)"/i);
  return inputMatch ? inputMatch[1] : '';
}

export class TestHttpClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
    this.csrfToken = '';
  }

  _captureCookies(res) {
    const rawSetCookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [];

    for (const cookieStr of rawSetCookies) {
      const semiIdx = cookieStr.indexOf(';');
      const pair = semiIdx === -1 ? cookieStr : cookieStr.slice(0, semiIdx);
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      const isZeroAge = /Max-Age=0/i.test(cookieStr);
      if (isZeroAge || value === '') {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  _cookieHeader() {
    if (this.cookies.size === 0) return '';
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async request(urlPath, {
    method = 'GET',
    headers = {},
    body = undefined,
    redirect = 'manual',
    origin = null,
  } = {}) {
    const reqHeaders = { ...headers };
    const cookieHeader = this._cookieHeader();
    if (cookieHeader) {
      reqHeaders.Cookie = cookieHeader;
    }
    if (origin !== false) {
      reqHeaders.Origin = origin || this.baseUrl;
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body,
      redirect,
    });
    this._captureCookies(res);
    return res;
  }

  async getHtml(urlPath, opts = {}) {
    const res = await this.request(urlPath, { method: 'GET', ...opts });
    const text = await res.text();
    const csrf = extractCsrfTokenFromHtml(text);
    if (csrf) {
      this.csrfToken = csrf;
    }
    return { res, text };
  }

  async refreshCsrf(urlPath = '/login') {
    await this.getHtml(urlPath);
    return this.csrfToken;
  }

  async postForm(urlPath, fields = {}, { csrfToken = undefined, origin = null } = {}) {
    if (csrfToken === undefined && !this.csrfToken) {
      await this.refreshCsrf('/login');
    }
    const tokenToUse = csrfToken === undefined ? this.csrfToken : csrfToken;
    const params = new URLSearchParams();
    if (tokenToUse !== null) {
      params.set('_csrf', tokenToUse);
    }
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null) {
        params.set(k, String(v));
      }
    }
    return this.request(urlPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      origin,
    });
  }

  async apiJson(urlPath, { method = 'GET', json = undefined, csrfToken = undefined, origin = null } = {}) {
    const headers = {};
    let body;
    if (method !== 'GET' && method !== 'HEAD') {
      if (csrfToken === undefined && !this.csrfToken) {
        await this.refreshCsrf('/files');
      }
      const token = csrfToken === undefined ? this.csrfToken : csrfToken;
      if (token !== null) {
        headers['X-CSRF-Token'] = token;
      }
    }
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const res = await this.request(urlPath, { method, headers, body, origin });
    const data = await res.json().catch(() => null);
    return { res, data };
  }
}

export async function withIsolatedServer(run, { bootstrapSecret = '' } = {}) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-fig-test-'));
  const prevDbPath = ENV.DB_PATH;
  const prevStorageDir = ENV.STORAGE_DIR;
  const prevBootstrapSecret = ENV.BOOTSTRAP_SECRET;

  closeDatabase();
  resetRateLimiters();

  ENV.DB_PATH = path.join(tempRoot, 'hf-fig-test.db');
  ENV.STORAGE_DIR = path.join(tempRoot, 'storage');
  ENV.BOOTSTRAP_SECRET = bootstrapSecret;

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    return await run({ baseUrl, tempRoot, app });
  } finally {
    const closePromise = new Promise((resolve) => server.close(resolve));
    server.closeIdleConnections?.();
    server.closeAllConnections?.();
    await closePromise;
    closeDatabase();
    resetRateLimiters();
    ENV.DB_PATH = prevDbPath;
    ENV.STORAGE_DIR = prevStorageDir;
    ENV.BOOTSTRAP_SECRET = prevBootstrapSecret;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

export async function bootstrapAdminClient(baseUrl, {
  username = 'admin',
  email = 'admin@hf-fig.local',
  displayName = 'Admin User',
  password = 'AdminPass123!',
  secret = '',
} = {}) {
  const client = new TestHttpClient(baseUrl);
  await client.refreshCsrf('/setup');
  const res = await client.postForm('/setup', {
    username,
    email,
    displayName,
    password,
    secret,
  });
  if (res.status !== 302) {
    throw new Error(`Expected 302 on setup, got ${res.status}`);
  }
  await client.getHtml('/files');
  return client;
}

export async function createAuthenticatedEditorProject(client, {
  title = 'Content',
  template = 'showcase',
} = {}) {
  const { res, data } = await client.apiJson('/api/projects', {
    method: 'POST',
    json: { title, template },
  });
  if (res.status !== 201 || !data?.project?.slug) {
    throw new Error(`Failed creating project: status=${res.status}`);
  }
  return data.project;
}
