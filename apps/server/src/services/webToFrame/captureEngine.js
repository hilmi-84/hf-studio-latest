import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppHttpError } from '../../security/crypto.js';
import {
  WEB_TO_FRAME_LIMITS,
  WEB_TO_FRAME_VIEWPORTS,
} from '../../../../../packages/editor-core/src/webToFrame/constants.js';
import { validatePublicWebUrl } from './urlValidator.js';

const CANDIDATE_CHROMIUM_PATHS = [
  process.env.CHROMIUM_EXECUTABLE_PATH,
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
].filter(Boolean);

/**
 * Detect preinstalled headless Chromium binary and return real runtime capabilities.
 */
export function detectBrowserAvailability() {
  let executablePath = null;
  for (const candidate of CANDIDATE_CHROMIUM_PATHS) {
    try {
      if (fs.existsSync(candidate)) {
        executablePath = candidate;
        break;
      }
    } catch {
      // ignore stat errors
    }
  }

  if (!executablePath) {
    return {
      available: false,
      executablePath: null,
      version: null,
      transport: 'cdp-websocket',
      reason: 'Headless Chromium binary was not found on this host.',
    };
  }

  let version = null;
  try {
    version = execFileSync(executablePath, ['--version'], {
      timeout: 2500,
      encoding: 'utf8',
    }).trim();
  } catch {
    version = 'Detected';
  }

  return {
    available: Boolean(executablePath && typeof globalThis.WebSocket === 'function'),
    executablePath,
    version,
    transport: 'cdp-native-websocket',
    sandboxMode: 'no-sandbox-container',
    reason: typeof globalThis.WebSocket === 'function'
      ? null
      : 'Native WebSocket client is unavailable in the active Node.js runtime.',
  };
}

/**
 * Lightweight zero-dependency Chrome DevTools Protocol client over Node 22 native WebSocket.
 */
function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new globalThis.WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();
    let closed = false;

    const cleanupPending = (err) => {
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.reject(err);
      }
      pending.clear();
    };

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}, sessionId = undefined, timeoutMs = 15000) {
          if (closed) {
            return Promise.reject(new Error(`CDP closed before sending ${method}`));
          }
          const id = nextId++;
          return new Promise((resCmd, rejCmd) => {
            const timer = setTimeout(() => {
              pending.delete(id);
              rejCmd(new Error(`CDP command timeout: ${method}`));
            }, timeoutMs);
            pending.set(id, { resolve: resCmd, reject: rejCmd, timer });
            const payload = { id, method, params };
            if (sessionId) payload.sessionId = sessionId;
            ws.send(JSON.stringify(payload));
          });
        },
        on(method, fn) {
          if (!listeners.has(method)) listeners.set(method, new Set());
          listeners.get(method).add(fn);
          return () => listeners.get(method)?.delete(fn);
        },
        close() {
          if (closed) return;
          closed = true;
          cleanupPending(new Error('CDP connection closed'));
          try {
            ws.close();
          } catch {
            // ignore
          }
        },
      });
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP command error'));
        } else {
          entry.resolve(msg.result || {});
        }
        return;
      }
      if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) {
          try {
            fn(msg.params || {}, msg.sessionId);
          } catch {
            // ignore listener error
          }
        }
      }
    });

    ws.addEventListener('error', () => {
      const err = new Error('CDP WebSocket connection error');
      cleanupPending(err);
      reject(err);
    });

    ws.addEventListener('close', () => {
      closed = true;
      cleanupPending(new Error('CDP WebSocket closed unexpectedly'));
    });
  });
}

function launchIsolatedChromium(executablePath, userDataDir) {
  return new Promise((resolve, reject) => {
    const args = [
      '--headless',
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-sync',
      '--metrics-recording-only',
      '--no-first-run',
      '--mute-audio',
      '--remote-debugging-port=0',
      '--js-flags=--max-old-space-size=256',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ];

    const proc = spawn(executablePath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: userDataDir,
        TMPDIR: userDataDir,
      },
    });

    let stderrBuf = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      reject(new Error(`Timed out waiting for headless Chromium startup (${stderrBuf.slice(0, 240)})`));
    }, 10000);

    const onChunk = (chunk) => {
      stderrBuf += String(chunk);
      const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ proc, wsUrl: m[1] });
      }
    };

    proc.stderr.on('data', onChunk);
    proc.stdout.on('data', onChunk);
    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    proc.on('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Headless Chromium exited early (${code}): ${stderrBuf.slice(0, 240)}`));
    });
  });
}

function buildDomExtractionScript(maxNodes, maxDepth, maxHeight) {
  return `(() => {
    const MAX_NODES = ${Number(maxNodes)};
    const MAX_DEPTH = ${Number(maxDepth)};
    const MAX_HEIGHT = ${Number(maxHeight)};
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'TITLE', 'BASE', 'HEAD', 'TEMPLATE']);
    const INTERACTIVE_BLOCKED = new Set(['IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'VIDEO', 'AUDIO', 'CANVAS', 'MAP', 'AREA']);
    const INLINE_PHRASING_TAGS = new Set(['SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS', 'MARK', 'CODE', 'SMALL', 'SUB', 'SUP', 'A', 'FONT', 'ABBR', 'TIME', 'CITE', 'Q', 'BR', 'WBR']);
    const RICH_TEXT_BLOCK_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'FIGCAPTION', 'LABEL', 'BUTTON', 'DT', 'DD', 'TD', 'TH', 'DIV', 'A']);

    const finalPageUrl = window.location.href;
    const rootEl = document.body || document.documentElement;
    if (!rootEl) {
      return { pageTitle: document.title || '', finalUrl: finalPageUrl, pageBackgroundColor: 'rgb(255, 255, 255)', rawDocumentHeight: 900, documentHeight: 900, truncatedHeight: false, domTruncated: false, nodes: [], svgPayloads: [], fontsDetected: [], fontFaces: [], fontStylesheetUrls: [] };
    }

    function resolveUrlSafe(rawRef) {
      if (typeof rawRef !== 'string') return '';
      const trimmed = rawRef.trim();
      if (!trimmed || trimmed.startsWith('#')) return '';
      if (/^data:/i.test(trimmed)) return trimmed;
      if (/^(javascript|vbscript|blob|file|about):/i.test(trimmed)) return '';
      try {
        return new URL(trimmed, finalPageUrl).href;
      } catch {
        return trimmed;
      }
    }

    function pickBestSrcFromSrcset(srcset) {
      if (typeof srcset !== 'string' || !srcset.trim()) return '';
      const candidates = [];
      for (const part of srcset.split(',')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const pieces = trimmed.split(/\\s+/);
        const urlPart = pieces[0];
        if (!urlPart) continue;
        let score = 1;
        const desc = pieces[1] || '';
        if (desc.endsWith('w')) {
          score = parseFloat(desc) || 1;
        } else if (desc.endsWith('x')) {
          score = (parseFloat(desc) || 1) * 1000;
        }
        candidates.push({ url: urlPart, score });
      }
      if (candidates.length === 0) return '';
      candidates.sort((a, b) => b.score - a.score);
      return candidates[0].url;
    }

    function extractImageCandidates(el) {
      const candidates = [];
      const pushUnique = (raw) => {
        if (typeof raw !== 'string') return;
        const trimmed = raw.trim();
        if (!trimmed) return;
        const resolved = resolveUrlSafe(trimmed);
        if (resolved && !candidates.includes(resolved)) candidates.push(resolved);
      };

      if (el.currentSrc) pushUnique(el.currentSrc);
      const rawSrc = el.getAttribute('src');
      if (rawSrc) pushUnique(rawSrc);
      const dataSrc = el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || el.getAttribute('data-original') || el.getAttribute('data-lazy');
      if (dataSrc) pushUnique(dataSrc);
      const srcsetAttr = el.getAttribute('srcset') || el.getAttribute('data-srcset');
      if (srcsetAttr) pushUnique(pickBestSrcFromSrcset(srcsetAttr));
      const picture = el.parentElement?.tagName === 'PICTURE' ? el.parentElement : null;
      if (picture) {
        for (const source of picture.querySelectorAll('source')) {
          const sSet = source.getAttribute('srcset') || source.getAttribute('data-srcset');
          if (sSet) pushUnique(pickBestSrcFromSrcset(sSet));
        }
      }
      return candidates;
    }

    function resolveCssBackgroundImage(rawBg) {
      if (typeof rawBg !== 'string' || !rawBg || rawBg === 'none') return rawBg || 'none';
      return rawBg.replace(/url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)/gi, (_m, quote, ref) => {
        const resolved = resolveUrlSafe(ref);
        return resolved ? 'url("' + resolved + '")' : _m;
      });
    }

    function extractFontFacesAndStylesheets() {
      const fontFaces = [];
      const seenFaces = new Set();
      const fontStylesheetUrls = [];
      const seenSheets = new Set();

      const addFontFaceFromRule = (rule, baseHref) => {
        try {
          const rawFam = rule.style?.getPropertyValue('font-family') || '';
          const family = rawFam.trim().replace(/^['"]|['"]$/g, '');
          const src = rule.style?.getPropertyValue('src') || '';
          if (!family || !src) return;
          const weight = (rule.style?.getPropertyValue('font-weight') || '400').trim();
          const style = (rule.style?.getPropertyValue('font-style') || 'normal').trim();
          const unicodeRange = (rule.style?.getPropertyValue('unicode-range') || '').trim();
          const urlMatches = [];
          const re = /url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)(?:\\s*format\\(\\s*(['"]?)([^'")]+)\\3\\s*\\))?/gi;
          let m;
          while ((m = re.exec(src)) !== null) {
            const rawUrl = String(m[2] || '').trim();
            if (!rawUrl || /^data:/i.test(rawUrl)) continue;
            let absUrl = rawUrl;
            try { absUrl = new URL(rawUrl, baseHref || finalPageUrl).href; } catch { continue; }
            urlMatches.push({ url: absUrl, format: String(m[4] || '').toLowerCase() });
          }
          if (urlMatches.length === 0) return;
          const key = family.toLowerCase() + '|' + weight + '|' + style + '|' + unicodeRange;
          if (seenFaces.has(key)) return;
          seenFaces.add(key);
          fontFaces.push({ family, weight, style, unicodeRange, sources: urlMatches });
        } catch {
          // ignore unreadable rule
        }
      };

      const scanCssRules = (rules, baseHref) => {
        if (!rules) return;
        for (const rule of rules) {
          if (rule.type === CSSRule.FONT_FACE_RULE) {
            addFontFaceFromRule(rule, baseHref);
          } else if (rule.type === CSSRule.IMPORT_RULE && rule.href) {
            try {
              const abs = new URL(rule.href, baseHref || finalPageUrl).href;
              if (!seenSheets.has(abs) && /font|googleapis|typekit|bunny|fontshare/i.test(abs)) {
                seenSheets.add(abs);
                fontStylesheetUrls.push(abs);
              }
            } catch { /* ignore */ }
            if (rule.styleSheet) {
              try { scanCssRules(rule.styleSheet.cssRules, rule.styleSheet.href || baseHref); } catch { /* cross-origin */ }
            }
          } else if (rule.cssRules) {
            scanCssRules(rule.cssRules, baseHref);
          }
        }
      };

      for (const sheet of document.styleSheets || []) {
        const href = sheet.href || finalPageUrl;
        if (sheet.href && !seenSheets.has(sheet.href)) {
          if (/fonts\\.googleapis\\.com|fonts\\.bunny\\.net|api\\.fontshare\\.com|fonts\\.css/i.test(sheet.href)) {
            seenSheets.add(sheet.href);
            fontStylesheetUrls.push(sheet.href);
          }
        }
        try {
          scanCssRules(sheet.cssRules, href);
        } catch {
          // Cross-origin stylesheet — capture public font stylesheet href if applicable
          if (sheet.href && !seenSheets.has(sheet.href) && /font/i.test(sheet.href)) {
            seenSheets.add(sheet.href);
            fontStylesheetUrls.push(sheet.href);
          }
        }
      }

      for (const link of document.querySelectorAll('link[rel~="stylesheet"][href]')) {
        const rawHref = link.getAttribute('href') || '';
        const abs = resolveUrlSafe(rawHref);
        if (abs && !seenSheets.has(abs) && /fonts\\.googleapis\\.com|fonts\\.bunny\\.net|api\\.fontshare\\.com|font/i.test(abs)) {
          seenSheets.add(abs);
          fontStylesheetUrls.push(abs);
        }
      }

      const loadedFontFamilies = [];
      try {
        if (document.fonts) {
          for (const ff of document.fonts) {
            if (ff.status === 'loaded' && ff.family) {
              loadedFontFamilies.push({
                family: String(ff.family).replace(/^['"]|['"]$/g, ''),
                weight: String(ff.weight || '400'),
                style: String(ff.style || 'normal'),
              });
            }
          }
        }
      } catch { /* ignore */ }

      return {
        fontFaces: fontFaces.slice(0, 60),
        fontStylesheetUrls: fontStylesheetUrls.slice(0, 8),
        loadedFontFamilies: loadedFontFamilies.slice(0, 40),
      };
    }

    const BUILT_IN_RESOLUTION_FONTS = new Set([
      'inter', 'arial', 'helvetica', 'georgia', 'times new roman', 'courier new',
      'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui',
      'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
    ]);
    const loadedFacesForResolution = [];
    try {
      if (document.fonts) {
        for (const ff of document.fonts) {
          if (ff.status === 'loaded' && ff.family) {
            const clean = String(ff.family).replace(/^['"]|['"]$/g, '').trim();
            const nums = String(ff.weight || '400').match(/\\d{2,4}/g)?.map(Number) || [400];
            loadedFacesForResolution.push({
              family: clean,
              familyLower: clean.toLowerCase(),
              weightMin: Math.min(...nums),
              weightMax: Math.max(...nums),
              style: String(ff.style || 'normal').toLowerCase() === 'italic' ? 'italic' : 'normal',
            });
          }
        }
      }
    } catch { /* ignore */ }

    function resolveActualFontFamily(cssFontFamily, cssWeight, cssStyle) {
      if (typeof cssFontFamily !== 'string' || !cssFontFamily.trim()) return '';
      const targetWeight = (() => {
        const n = Number(cssWeight);
        if (Number.isFinite(n)) return n;
        return String(cssWeight || '').toLowerCase() === 'bold' ? 700 : 400;
      })();
      const targetStyle = String(cssStyle || 'normal').toLowerCase() === 'italic' ? 'italic' : 'normal';
      const cands = cssFontFamily.split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      for (const cand of cands) {
        const lower = cand.toLowerCase();
        const loaded = loadedFacesForResolution.find((f) => (
          f.familyLower === lower
          && f.style === targetStyle
          && f.weightMin <= targetWeight
          && f.weightMax >= targetWeight
        )) || loadedFacesForResolution.find((f) => f.familyLower === lower);
        if (loaded) return loaded.family;
        if (BUILT_IN_RESOLUTION_FONTS.has(lower)) return cand;
      }
      return cands[0] || '';
    }

    function canCollapseAsRichText(el) {
      const tag = String(el.tagName || '').toUpperCase();
      if (!RICH_TEXT_BLOCK_TAGS.has(tag)) return false;
      if (el.children.length === 0) return false;
      let hasNonEmptyText = false;
      for (const child of el.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          if ((child.textContent || '').trim()) hasNonEmptyText = true;
          continue;
        }
        if (child.nodeType === Node.ELEMENT_NODE) {
          const cTag = String(child.tagName || '').toUpperCase();
          if (!INLINE_PHRASING_TAGS.has(cTag)) return false;
          const cSt = getComputedStyle(child);
          if (cSt.display !== 'inline' && cSt.display !== 'inline-block' && cTag !== 'BR') return false;
          if (cTag !== 'BR' && ((cSt.backgroundColor && cSt.backgroundColor !== 'rgba(0, 0, 0, 0)' && cSt.backgroundColor !== 'transparent') || parseFloat(cSt.borderTopWidth) > 0 || parseFloat(cSt.paddingLeft) > 2 || parseFloat(cSt.paddingRight) > 2)) {
            return false;
          }
          if (child.querySelector('img, svg, video, iframe, canvas, button, input')) return false;
          if ((child.textContent || '').trim()) hasNonEmptyText = true;
        }
      }
      return hasNonEmptyText;
    }

    function extractInlineRichRuns(el) {
      const rawPieces = [];
      const collect = (node, inheritedEl) => {
        for (const child of node.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) {
            const raw = (child.textContent || '').replace(/\\s+/g, ' ');
            if (!raw) continue;
            const st = getComputedStyle(inheritedEl);
            rawPieces.push({
              text: raw,
              styles: {
                color: st.color,
                fontFamily: st.fontFamily,
                resolvedFontFamily: resolveActualFontFamily(st.fontFamily, st.fontWeight, st.fontStyle),
                fontVariationSettings: st.fontVariationSettings || 'normal',
                fontSize: st.fontSize,
                fontWeight: st.fontWeight,
                fontStyle: st.fontStyle,
                letterSpacing: st.letterSpacing,
                textDecoration: st.textDecoration,
                textDecorationLine: st.textDecorationLine,
                lineHeight: st.lineHeight,
              },
            });
          } else if (child.nodeType === Node.ELEMENT_NODE) {
            const cTag = String(child.tagName || '').toUpperCase();
            if (cTag === 'BR') {
              rawPieces.push({ text: '\\n', styles: null, isBreak: true });
            } else if (getComputedStyle(child).display !== 'none') {
              collect(child, child);
            }
          }
        }
      };
      collect(el, el);

      // Trim leading/trailing whitespace cleanly while preserving interior spacing
      let fullText = '';
      const segments = [];
      for (const piece of rawPieces) {
        if (piece.isBreak) {
          fullText += '\\n';
          continue;
        }
        let txt = piece.text;
        if (!fullText) txt = txt.replace(/^\\s+/, '');
        if (!txt) continue;
        const start = fullText.length;
        fullText += txt;
        segments.push({ start, end: start + txt.length, styles: piece.styles });
      }
      const trimmedEnd = fullText.replace(/\\s+$/, '');
      const finalLen = trimmedEnd.length;
      if (!finalLen) return null;

      const clippedSegments = [];
      for (const seg of segments) {
        if (seg.start >= finalLen) break;
        const end = Math.min(seg.end, finalLen);
        if (end > seg.start) {
          clippedSegments.push({ start: seg.start, end, styles: seg.styles });
        }
      }

      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      range.detach?.();

      return {
        text: trimmedEnd,
        rect: {
          x: Math.round((r.left + window.scrollX) * 100) / 100,
          y: Math.round((r.top + window.scrollY) * 100) / 100,
          width: Math.max(8, Math.round(r.width * 100) / 100),
          height: Math.max(12, Math.round(r.height * 100) / 100),
        },
        segments: clippedSegments,
      };
    }

    const htmlStyle = getComputedStyle(document.documentElement);
    const bodyStyle = document.body ? getComputedStyle(document.body) : null;
    const isNonTransparent = (c) => c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent';
    const pageBackgroundColor = isNonTransparent(bodyStyle?.backgroundColor)
      ? bodyStyle.backgroundColor
      : (isNonTransparent(htmlStyle?.backgroundColor) ? htmlStyle.backgroundColor : 'rgb(255, 255, 255)');

    const rawDocHeight = Math.max(
      document.documentElement.scrollHeight || 0,
      document.body?.scrollHeight || 0,
      window.innerHeight || 900
    );
    const documentHeight = Math.min(MAX_HEIGHT, Math.max(window.innerHeight || 400, Math.round(rawDocHeight)));
    const truncatedHeight = rawDocHeight > MAX_HEIGHT;

    const extractedNodes = [];
    const svgPayloads = [];
    const fontSet = new Set();
    let seq = 1;
    let svgSeq = 1;
    let domTruncated = false;

    const serializer = new XMLSerializer();

    function parseZIndex(raw) {
      if (!raw || raw === 'auto') return 0;
      const n = Number(raw);
      return Number.isFinite(n) ? n : 0;
    }

    function isElementVisible(el, st) {
      if (!st) return false;
      if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse') return false;
      if (Number(st.opacity) === 0) return false;
      return true;
    }

    function extractDirectTextRuns(el) {
      const runs = [];
      for (const child of el.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE) continue;
        const text = (child.textContent || '').replace(/\\s+/g, ' ').trim();
        if (!text) continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        const r = range.getBoundingClientRect();
        range.detach?.();
        const x = r.left + window.scrollX;
        const y = r.top + window.scrollY;
        if (r.width <= 0 && r.height <= 0) continue;
        if (y > MAX_HEIGHT) continue;
        runs.push({
          text,
          rect: {
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
            width: Math.max(4, Math.round(r.width * 100) / 100),
            height: Math.max(8, Math.round(r.height * 100) / 100),
          },
        });
      }
      return runs;
    }

    function walk(el, parentCaptureId, depth) {
      if (!el || el.nodeType !== 1) return;
      if (extractedNodes.length >= MAX_NODES) {
        domTruncated = true;
        return;
      }
      if (depth > MAX_DEPTH) return;

      const tag = String(el.tagName || '').toUpperCase();
      if (SKIP_TAGS.has(tag)) return;

      if (INTERACTIVE_BLOCKED.has(tag)) {
        const rect = el.getBoundingClientRect();
        let iframeMeta = null;
        if (tag === 'IFRAME') {
          let safeSrc = '';
          const rawSrc = el.getAttribute('src') || '';
          if (rawSrc.trim()) {
            try {
              const parsed = new URL(rawSrc.trim(), finalPageUrl);
              if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                parsed.username = '';
                parsed.password = '';
                safeSrc = parsed.href;
              }
            } catch {
              safeSrc = '';
            }
          }
          iframeMeta = {
            src: safeSrc,
            title: String(el.getAttribute('title') || el.getAttribute('aria-label') || '').trim().slice(0, 120),
            sandbox: String(el.getAttribute('sandbox') || '').trim().slice(0, 120),
          };
        }
        extractedNodes.push({
          captureId: 'c_' + (seq++),
          parentCaptureId,
          tag,
          idAttr: el.id || '',
          className: typeof el.className === 'string' ? el.className : '',
          ...(iframeMeta ? { iframe: iframeMeta } : {}),
          rect: {
            x: Math.round((rect.left + window.scrollX) * 100) / 100,
            y: Math.round((rect.top + window.scrollY) * 100) / 100,
            width: Math.round(rect.width * 100) / 100,
            height: Math.round(rect.height * 100) / 100,
          },
          styles: {},
          textRuns: [],
        });
        return;
      }

      const st = getComputedStyle(el);
      if (!isElementVisible(el, st)) return;

      const rect = el.getBoundingClientRect();
      const absX = rect.left + window.scrollX;
      const absY = rect.top + window.scrollY;
      if (absY > MAX_HEIGHT && el !== document.body) return;

      const captureId = 'c_' + (seq++);
      if (st.fontFamily) fontSet.add(st.fontFamily);

      if (tag === 'SVG') {
        const svgKey = 'svg-inline://' + (svgSeq++);
        let svgText = '';
        try {
          svgText = serializer.serializeToString(el);
        } catch {
          svgText = '';
        }
        svgPayloads.push({
          key: svgKey,
          name: (el.getAttribute('aria-label') || el.id || 'icon') + '.svg',
          svgText,
        });
        extractedNodes.push({
          captureId,
          parentCaptureId,
          tag: 'SVG',
          idAttr: el.id || '',
          className: typeof el.className?.baseVal === 'string' ? el.className.baseVal : '',
          svgKey,
          zIndexNumeric: parseZIndex(st.zIndex),
          rect: {
            x: Math.round(absX * 100) / 100,
            y: Math.round(absY * 100) / 100,
            width: Math.round(rect.width * 100) / 100,
            height: Math.round(rect.height * 100) / 100,
          },
          styles: {
            opacity: st.opacity,
          },
          textRuns: [],
        });
        return;
      }

      const imageCandidates = tag === 'IMG' ? extractImageCandidates(el) : [];
      const hasImageUrl = imageCandidates[0] || '';
      const richText = (tag !== 'IMG' && canCollapseAsRichText(el)) ? extractInlineRichRuns(el) : null;
      const hasStyleDiff = Boolean(richText && richText.segments.length > 1 && richText.segments.some((s) => (
        s.styles.color !== st.color
        || s.styles.fontWeight !== st.fontWeight
        || s.styles.fontStyle !== st.fontStyle
        || s.styles.fontSize !== st.fontSize
        || s.styles.fontFamily !== st.fontFamily
        || (s.styles.textDecorationLine || s.styles.textDecoration) !== (st.textDecorationLine || st.textDecoration)
      )));

      const textRuns = tag === 'IMG' ? [] : (hasStyleDiff ? [] : extractDirectTextRuns(el));

      extractedNodes.push({
        captureId,
        parentCaptureId,
        tag,
        idAttr: el.id || '',
        className: typeof el.className === 'string' ? el.className : '',
        alt: tag === 'IMG' ? (el.getAttribute('alt') || '') : '',
        imageUrl: hasImageUrl,
        imageCandidates,
        zIndexNumeric: parseZIndex(st.zIndex),
        rect: {
          x: Math.round(absX * 100) / 100,
          y: Math.round(absY * 100) / 100,
          width: Math.round(rect.width * 100) / 100,
          height: Math.round(rect.height * 100) / 100,
        },
        styles: {
          display: st.display,
          position: st.position,
          top: st.top,
          right: st.right,
          bottom: st.bottom,
          left: st.left,
          flexDirection: st.flexDirection,
          justifyContent: st.justifyContent,
          justifyItems: st.justifyItems,
          alignItems: st.alignItems,
          alignContent: st.alignContent,
          gap: st.gap,
          rowGap: st.rowGap,
          columnGap: st.columnGap,
          gridTemplateColumns: st.gridTemplateColumns,
          gridTemplateRows: st.gridTemplateRows,
          gridAutoFlow: st.gridAutoFlow,
          gridColumnStart: st.gridColumnStart,
          gridColumnEnd: st.gridColumnEnd,
          gridRowStart: st.gridRowStart,
          gridRowEnd: st.gridRowEnd,
          justifySelf: st.justifySelf,
          alignSelf: st.alignSelf,
          zIndex: st.zIndex,
          paddingTop: st.paddingTop,
          paddingRight: st.paddingRight,
          paddingBottom: st.paddingBottom,
          paddingLeft: st.paddingLeft,
          overflow: st.overflow,
          overflowX: st.overflowX,
          overflowY: st.overflowY,
          opacity: st.opacity,
          color: st.color,
          backgroundColor: st.backgroundColor,
          backgroundImage: resolveCssBackgroundImage(st.backgroundImage),
          backgroundSize: st.backgroundSize,
          objectFit: st.objectFit,
          borderTopWidth: st.borderTopWidth,
          borderTopStyle: st.borderTopStyle,
          borderTopColor: st.borderTopColor,
          borderRightWidth: st.borderRightWidth,
          borderRightStyle: st.borderRightStyle,
          borderRightColor: st.borderRightColor,
          borderBottomWidth: st.borderBottomWidth,
          borderBottomStyle: st.borderBottomStyle,
          borderBottomColor: st.borderBottomColor,
          borderLeftWidth: st.borderLeftWidth,
          borderLeftStyle: st.borderLeftStyle,
          borderLeftColor: st.borderLeftColor,
          borderTopLeftRadius: st.borderTopLeftRadius,
          borderTopRightRadius: st.borderTopRightRadius,
          borderBottomRightRadius: st.borderBottomRightRadius,
          borderBottomLeftRadius: st.borderBottomLeftRadius,
          boxShadow: st.boxShadow,
          fontFamily: st.fontFamily,
          resolvedFontFamily: resolveActualFontFamily(st.fontFamily, st.fontWeight, st.fontStyle),
          fontVariationSettings: st.fontVariationSettings || 'normal',
          fontSize: st.fontSize,
          fontWeight: st.fontWeight,
          fontStyle: st.fontStyle,
          lineHeight: st.lineHeight,
          letterSpacing: st.letterSpacing,
          textAlign: st.textAlign,
          textDecoration: st.textDecoration,
          textDecorationLine: st.textDecorationLine,
          textTransform: st.textTransform,
          filter: st.filter,
          backdropFilter: st.backdropFilter,
          hasUnsupportedFilter: (st.filter && st.filter !== 'none') || (st.backdropFilter && st.backdropFilter !== 'none'),
          hasUnsupportedAnimation: Boolean(st.animationName && st.animationName !== 'none'),
          hasTransition: Boolean(st.transitionDuration && st.transitionDuration !== '0s'),
          transitionProperty: st.transitionProperty || '',
          transitionDuration: st.transitionDuration || '',
          transitionTimingFunction: st.transitionTimingFunction || '',
          transitionDelay: st.transitionDelay || '',
        },
        textRuns,
        ...(hasStyleDiff ? { richText } : {}),
      });

      if (hasStyleDiff) {
        return;
      }

      for (const child of el.children) {
        if (extractedNodes.length >= MAX_NODES) {
          domTruncated = true;
          break;
        }
        walk(child, captureId, depth + 1);
      }
    }

    for (const topChild of rootEl.children) {
      if (extractedNodes.length >= MAX_NODES) {
        domTruncated = true;
        break;
      }
      walk(topChild, '__ROOT__', 1);
    }

    const fontInfo = extractFontFacesAndStylesheets();
    return {
      pageTitle: document.title || '',
      finalUrl: finalPageUrl,
      pageBackgroundColor,
      rawDocumentHeight: Math.round(rawDocHeight),
      documentHeight,
      truncatedHeight,
      domTruncated,
      nodes: extractedNodes,
      svgPayloads,
      fontsDetected: Array.from(fontSet).slice(0, 24),
      fontFaces: fontInfo.fontFaces,
      fontStylesheetUrls: fontInfo.fontStylesheetUrls,
      loadedFontFamilies: fontInfo.loadedFontFamilies,
    };
  })()`;
}

/**
 * Capture one or more viewports of a public URL inside a freshly spawned, strictly isolated
 * headless Chromium session. Zero cookies, sessions, auth tokens, or local files are shared.
 */
export async function captureWebPage({
  url,
  viewports = ['desktop', 'mobile'],
  allowLocalTestUrls = false,
} = {}) {
  const browserInfo = detectBrowserAvailability();
  if (!browserInfo.available) {
    throw new AppHttpError(
      503,
      browserInfo.reason || 'Headless Chromium capture runtime is unavailable.',
      'BROWSER_UNAVAILABLE',
    );
  }

  const initialValidation = await validatePublicWebUrl(url, { allowLocalTestUrls });
  const requestedViewportIds = Array.isArray(viewports) && viewports.length > 0
    ? viewports.filter((id) => WEB_TO_FRAME_VIEWPORTS[id])
    : ['desktop', 'mobile'];
  if (requestedViewportIds.length === 0) {
    throw new AppHttpError(400, 'At least one valid capture viewport (desktop or mobile) is required.', 'INVALID_VIEWPORT');
  }

  const tempUserDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-web2frame-'));
  let proc = null;
  let cdp = null;
  let blockedRequestCount = 0;

  try {
    const launched = await launchIsolatedChromium(browserInfo.executablePath, tempUserDataDir);
    proc = launched.proc;
    cdp = await createCdpClient(launched.wsUrl);

    const { targetInfos } = await cdp.send('Target.getTargets', {});
    const pageTarget = (targetInfos || []).find((t) => t.type === 'page')
      || (await cdp.send('Target.createTarget', { url: 'about:blank' }));
    const targetId = pageTarget.targetId;
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);

    // Strip any credentials/cookies and strictly SSRF-validate EVERY subresource/navigation URL
    cdp.on('Fetch.requestPaused', async (params, evtSessionId) => {
      if (evtSessionId && evtSessionId !== sessionId) return;
      const reqUrl = String(params?.request?.url || '');
      try {
        if (reqUrl === 'about:blank' || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
          await cdp.send('Fetch.continueRequest', { requestId: params.requestId }, sessionId, 3000);
          return;
        }
        await validatePublicWebUrl(reqUrl, { allowLocalTestUrls });
        const headers = [];
        for (const [k, v] of Object.entries(params.request?.headers || {})) {
          const lower = k.toLowerCase();
          if (lower === 'cookie' || lower === 'authorization' || lower === 'proxy-authorization') {
            continue;
          }
          headers.push({ name: k, value: String(v) });
        }
        await cdp.send('Fetch.continueRequest', { requestId: params.requestId, headers }, sessionId, 5000);
      } catch {
        blockedRequestCount += 1;
        try {
          await cdp.send('Fetch.failRequest', {
            requestId: params.requestId,
            errorReason: 'BlockedByClient',
          }, sessionId, 3000);
        } catch {
          // ignore if request expired
        }
      }
    });

    const captures = {};
    for (const vpId of requestedViewportIds) {
      const vp = WEB_TO_FRAME_VIEWPORTS[vpId];
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.deviceScaleFactor,
        mobile: vp.mobile,
      }, sessionId);

      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      }, sessionId);

      // Navigate per viewport so CSS media queries & responsive JS settle cleanly
      let loadedResolve;
      const loadDone = new Promise((res) => { loadedResolve = res; });
      const offLoad = cdp.on('Page.loadEventFired', (_p, evtSessionId) => {
        if (!evtSessionId || evtSessionId === sessionId) {
          loadedResolve();
        }
      });

      const navRes = await cdp.send('Page.navigate', { url: initialValidation.normalizedUrl }, sessionId, WEB_TO_FRAME_LIMITS.NAVIGATION_TIMEOUT_MS);
      if (navRes?.errorText) {
        offLoad();
        throw new AppHttpError(502, `Could not load website (${navRes.errorText}).`, 'NAVIGATION_FAILED');
      }

      await Promise.race([
        loadDone,
        new Promise((res) => setTimeout(res, WEB_TO_FRAME_LIMITS.NAVIGATION_TIMEOUT_MS)),
      ]);
      offLoad();

      // Scroll progressively to trigger lazy images/sections, await fonts & visible images, then reset to top
      await cdp.send('Runtime.evaluate', {
        expression: `new Promise((resolve) => {
          const maxH = Math.min(document.body?.scrollHeight || 900, ${WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT});
          const steps = [];
          for (let y = 0; y <= maxH; y += 900) steps.push(y);
          let idx = 0;
          const finish = () => {
            window.scrollTo(0, 0);
            const fontsReady = (async () => {
              try {
                if (document.fonts?.ready) await document.fonts.ready;
                if (document.fonts) {
                  await Promise.all(Array.from(document.fonts).slice(0, 40).map((f) => (
                    f.status === 'loading' && f.loaded ? f.loaded.catch(() => {}) : Promise.resolve()
                  )));
                }
              } catch { /* ignore */ }
            })();
            const imgs = Array.from(document.querySelectorAll('img')).slice(0, 60).map((img) => {
              if (img.complete && img.naturalWidth > 0) return Promise.resolve();
              return new Promise((resImg) => {
                const t = setTimeout(resImg, 1200);
                img.addEventListener('load', () => { clearTimeout(t); resImg(); }, { once: true });
                img.addEventListener('error', () => { clearTimeout(t); resImg(); }, { once: true });
              });
            });
            Promise.race([
              Promise.all([fontsReady, ...imgs]),
              new Promise((r) => setTimeout(r, 3000)),
            ]).then(() => setTimeout(resolve, ${WEB_TO_FRAME_LIMITS.SETTLE_DELAY_MS}));
          };
          const stepScroll = () => {
            if (idx >= steps.length || idx >= 8) {
              finish();
              return;
            }
            window.scrollTo(0, steps[idx++]);
            setTimeout(stepScroll, 90);
          };
          stepScroll();
        })`,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId, 12000);

      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: buildDomExtractionScript(
          WEB_TO_FRAME_LIMITS.MAX_DOM_NODES,
          WEB_TO_FRAME_LIMITS.MAX_DOM_DEPTH,
          WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT,
        ),
        returnByValue: true,
      }, sessionId, 15000);

      const domData = evalRes?.result?.value;
      if (!domData) {
        throw new AppHttpError(502, 'Failed to extract DOM structure from target webpage.', 'EXTRACTION_FAILED');
      }

      // Final URL check after any client redirects
      await validatePublicWebUrl(domData.finalUrl || initialValidation.normalizedUrl, { allowLocalTestUrls });

      const shotHeight = Math.min(
        WEB_TO_FRAME_LIMITS.MAX_PAGE_CAPTURE_HEIGHT,
        Math.max(vp.height, Number(domData.documentHeight || vp.height)),
      );
      const shotRes = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 80,
        clip: {
          x: 0,
          y: 0,
          width: vp.width,
          height: shotHeight,
          scale: 1,
        },
        captureBeyondViewport: true,
      }, sessionId, 15000);

      captures[vpId] = {
        viewport: vp,
        ...domData,
        screenshotDataUri: shotRes?.data ? `data:image/jpeg;base64,${shotRes.data}` : null,
      };
    }

    const finalUrl = captures.desktop?.finalUrl
      || captures.mobile?.finalUrl
      || initialValidation.normalizedUrl;

    return {
      sourceUrl: initialValidation.normalizedUrl,
      finalUrl,
      captures,
      blockedRequestCount,
      browserVersion: browserInfo.version,
    };
  } finally {
    try {
      cdp?.close();
    } catch {
      // ignore
    }
    if (proc && !proc.killed) {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }
  }
}
