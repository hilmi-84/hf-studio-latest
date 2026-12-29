/**
 * Copies plain text to the system clipboard using the Clipboard API first,
 * with a synchronous textarea + execCommand('copy') fallback ONLY when the
 * modern Clipboard API is unavailable. Never reports success unless confirmed.
 *
 * @param {string} text
 * @param {{ nav?: any, doc?: any }} [env]
 * @returns {Promise<{ ok: boolean, method: string, error?: string }>}
 */
export async function copyTextToClipboard(
  text,
  { nav = globalThis.navigator, doc = globalThis.document } = {},
) {
  const payload = String(text ?? '');
  if (!payload) {
    return { ok: false, method: 'none', error: 'Nothing to copy.' };
  }

  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(payload);
      return { ok: true, method: 'clipboard-api' };
    } catch (err) {
      return {
        ok: false,
        method: 'clipboard-api',
        error: err?.message || 'Clipboard write permission denied.',
      };
    }
  }

  if (doc && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function' && doc.body) {
    const textarea = doc.createElement('textarea');
    textarea.value = payload;
    textarea.setAttribute('readonly', '');
    textarea.className = 'sr-only';
    const prevFocus = doc.activeElement;
    doc.body.appendChild(textarea);
    try {
      textarea.focus?.();
      textarea.select?.();
      if (typeof textarea.setSelectionRange === 'function') {
        textarea.setSelectionRange(0, payload.length);
      }
      const succeeded = Boolean(doc.execCommand('copy'));
      if (!succeeded) {
        return { ok: false, method: 'execCommand', error: 'Browser copy command returned false.' };
      }
      return { ok: true, method: 'execCommand' };
    } catch (err) {
      return { ok: false, method: 'execCommand', error: err?.message || 'Clipboard fallback failed.' };
    } finally {
      textarea.remove?.();
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus({ preventScroll: true });
      }
    }
  }

  return { ok: false, method: 'unsupported', error: 'Clipboard access is unavailable in this environment.' };
}
