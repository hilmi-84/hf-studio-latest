function normalizeHex(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

function toggleClass(el, className, active) {
  if (!el || !el.classList || typeof el.classList.toggle !== 'function') return;
  const next = Boolean(active);
  if (typeof el.classList.contains === 'function' && el.classList.contains(className) === next) {
    return;
  }
  el.classList.toggle(className, next);
}

export function setColorControlValue(controlEl, color, options = {}) {
  if (!controlEl) return;
  const {
    disabled = false,
    mixed = false,
    incompatible = false,
    preserveFocus = true,
  } = options;

  const swatchEl = controlEl.querySelector('.color-swatch-box');
  const nativeInput = controlEl.querySelector('.color-native-input');
  const hexInput = controlEl.querySelector('.color-hex-input');
  const presetButtons = controlEl.querySelectorAll('[data-color-preset]');

  const isMixed = mixed || color === 'Mixed';
  const isNone = !isMixed && (color === 'None' || color === '' || color === null || color === undefined);
  const normalized = !isMixed && !isNone ? normalizeHex(color) : null;
  const isLockedOut = Boolean(disabled || incompatible);

  toggleClass(controlEl, 'is-disabled', disabled);
  toggleClass(controlEl, 'is-incompatible', incompatible);
  toggleClass(controlEl, 'is-mixed', isMixed);

  if (swatchEl) {
    const nextBg = normalized || 'transparent';
    if (swatchEl.style && swatchEl.style.backgroundColor !== nextBg) {
      swatchEl.style.backgroundColor = nextBg;
    }
    toggleClass(swatchEl, 'is-mixed', isMixed);
    toggleClass(swatchEl, 'is-none', isNone && !incompatible);
  }

  if (nativeInput) {
    if (nativeInput.disabled !== isLockedOut) nativeInput.disabled = isLockedOut;
    if (normalized && nativeInput.value !== normalized) {
      nativeInput.value = normalized;
    }
  }

  if (hexInput) {
    if (hexInput.disabled !== isLockedOut) hexInput.disabled = isLockedOut;
    const isFocused = preserveFocus && typeof document !== 'undefined' && document.activeElement === hexInput;
    if (!isFocused) {
      let nextVal = '';
      let nextPlaceholder = 'RRGGBB';
      if (isMixed) {
        nextPlaceholder = 'Mixed';
      } else if (incompatible) {
        nextPlaceholder = '—';
      } else if (isNone) {
        nextPlaceholder = 'None';
      } else {
        nextVal = normalized ? normalized.slice(1) : String(color || '');
      }
      if (hexInput.value !== nextVal) hexInput.value = nextVal;
      if (hexInput.placeholder !== nextPlaceholder) hexInput.placeholder = nextPlaceholder;
    }
    if (normalized) {
      if (hexInput.dataset.lastValidColor !== normalized) {
        hexInput.dataset.lastValidColor = normalized;
      }
    } else if (isMixed || isNone) {
      if (hexInput.dataset.lastValidColor !== '') {
        hexInput.dataset.lastValidColor = '';
      }
    }
  }

  for (const presetBtn of presetButtons) {
    if (presetBtn.disabled !== isLockedOut) presetBtn.disabled = isLockedOut;
  }
}

export function initColorPickers({ onColorChange, onColorPreviewCancel, onColorEditStart, onColorEditEnd } = {}) {
  const controls = document.querySelectorAll('[data-component="color-control"]');

  for (const controlEl of controls) {
    if (controlEl.dataset.initialized === 'true') continue;
    controlEl.dataset.initialized = 'true';

    const key = controlEl.dataset.colorKey || '';
    const swatchEl = controlEl.querySelector('.color-swatch-box');
    const nativeInput = controlEl.querySelector('.color-native-input');
    const hexInput = controlEl.querySelector('.color-hex-input');
    const presetButtons = controlEl.querySelectorAll('[data-color-preset]');

    if (swatchEl) {
      const initial = nativeInput?.value || hexInput?.value || '';
      const norm = normalizeHex(initial);
      if (norm) swatchEl.style.backgroundColor = norm;
    }

    for (const presetBtn of presetButtons) {
      const presetColor = normalizeHex(presetBtn.dataset.colorPreset || '');
      if (presetColor) {
        presetBtn.style.backgroundColor = presetColor;
      }
      presetBtn.addEventListener('click', () => {
        if (presetBtn.disabled || !presetColor) return;
        setColorControlValue(controlEl, presetColor);
        if (typeof onColorChange === 'function') {
          onColorChange({ key, color: presetColor, controlEl, committed: true });
        }
      });
    }

    if (nativeInput) {
      nativeInput.addEventListener('pointerdown', () => {
        if (nativeInput.disabled) return;
        if (typeof onColorEditStart === 'function') {
          onColorEditStart({ key, controlEl });
        }
      });

      nativeInput.addEventListener('input', () => {
        if (nativeInput.disabled) return;
        const normalized = normalizeHex(nativeInput.value);
        if (!normalized) return;
        setColorControlValue(controlEl, normalized);
        if (typeof onColorChange === 'function') {
          onColorChange({ key, color: normalized, controlEl, committed: false });
        }
      });

      nativeInput.addEventListener('change', () => {
        if (nativeInput.disabled) return;
        const normalized = normalizeHex(nativeInput.value);
        if (!normalized) return;
        setColorControlValue(controlEl, normalized);
        if (typeof onColorChange === 'function') {
          onColorChange({ key, color: normalized, controlEl, committed: true });
        }
      });
    }

    if (hexInput) {
      let startColor = '';

      hexInput.addEventListener('focus', () => {
        startColor = hexInput.dataset.lastValidColor || '';
        if (typeof onColorEditStart === 'function') {
          onColorEditStart({ key, controlEl });
        }
      });

      hexInput.addEventListener('input', () => {
        if (hexInput.disabled) return;
        const normalized = normalizeHex(hexInput.value);
        if (!normalized) return;
        hexInput.dataset.lastValidColor = normalized;
        if (swatchEl) {
          swatchEl.style.backgroundColor = normalized;
          toggleClass(swatchEl, 'is-mixed', false);
          toggleClass(swatchEl, 'is-none', false);
        }
        toggleClass(controlEl, 'is-mixed', false);
        if (nativeInput) nativeInput.value = normalized;
        if (typeof onColorChange === 'function') {
          onColorChange({ key, color: normalized, controlEl, committed: false });
        }
      });

      hexInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (typeof onColorPreviewCancel === 'function') {
            onColorPreviewCancel({ key, controlEl });
          } else if (startColor) {
            setColorControlValue(controlEl, startColor, { preserveFocus: false });
          }
          hexInput.blur();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const normalized = normalizeHex(hexInput.value);
          if (normalized && typeof onColorChange === 'function') {
            hexInput.dataset.lastValidColor = normalized;
            onColorChange({ key, color: normalized, controlEl, committed: true });
          }
          hexInput.blur();
        }
      });

      hexInput.addEventListener('blur', () => {
        const normalized = normalizeHex(hexInput.value);
        if (normalized) {
          setColorControlValue(controlEl, normalized, { preserveFocus: false });
        } else if (hexInput.dataset.lastValidColor) {
          setColorControlValue(controlEl, hexInput.dataset.lastValidColor, { preserveFocus: false });
        } else if (hexInput.placeholder === 'Mixed') {
          setColorControlValue(controlEl, 'Mixed', { mixed: true, preserveFocus: false });
        } else if (hexInput.placeholder === 'None') {
          setColorControlValue(controlEl, 'None', { preserveFocus: false });
        }
        if (typeof onColorEditEnd === 'function') {
          onColorEditEnd({ key, controlEl });
        }
      });
    }
  }
}
