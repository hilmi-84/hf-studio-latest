import { CanvasEngineError } from './errors.js';

/**
 * Validate that a value is a finite number within optional bounds.
 * @param {unknown} value
 * @param {string} fieldName
 * @param {{ min?: number, max?: number, exclusiveMin?: number }} [bounds]
 * @returns {number}
 */
export function assertFiniteNumber(value, fieldName, bounds = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CanvasEngineError('INVALID_NUMBER', `${fieldName} must be a finite number.`, {
      fieldName,
      value,
    });
  }
  if (bounds.exclusiveMin !== undefined && value <= bounds.exclusiveMin) {
    throw new CanvasEngineError(
      'OUT_OF_RANGE',
      `${fieldName} must be greater than ${bounds.exclusiveMin}.`,
      { fieldName, value, exclusiveMin: bounds.exclusiveMin },
    );
  }
  if (bounds.min !== undefined && value < bounds.min) {
    throw new CanvasEngineError('OUT_OF_RANGE', `${fieldName} must be >= ${bounds.min}.`, {
      fieldName,
      value,
      min: bounds.min,
    });
  }
  if (bounds.max !== undefined && value > bounds.max) {
    throw new CanvasEngineError('OUT_OF_RANGE', `${fieldName} must be <= ${bounds.max}.`, {
      fieldName,
      value,
      max: bounds.max,
    });
  }
  return value;
}

/**
 * Clamp a numeric value within [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Convert degrees to radians.
 * @param {number} degrees
 * @returns {number}
 */
export function degToRad(degrees) {
  return (degrees * Math.PI) / 180;
}

/**
 * Parse a hex color string (#RGB, #RRGGBB, #RRGGBBAA) into RGBA channels (0..255, alpha 0..1).
 * @param {string} color
 * @returns {{ r: number, g: number, b: number, a: number } | null}
 */
export function parseHexColor(color) {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim();
  if (!trimmed.startsWith('#')) return null;
  const hex = trimmed.slice(1);

  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
      a: 1,
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 1,
    };
  }
  if (/^[0-9a-fA-F]{8}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: parseInt(hex.slice(6, 8), 16) / 255,
    };
  }
  return null;
}

/**
 * Apply an opacity multiplier (0..1) to a CSS/hex color string cleanly.
 * @param {string} color
 * @param {number} [opacity]
 * @returns {string}
 */
export function resolveColorWithOpacity(color, opacity = 1) {
  if (typeof color !== 'string' || color.trim() === '') {
    return 'transparent';
  }
  const safeOpacity = Number.isFinite(opacity) ? clamp(opacity, 0, 1) : 1;
  if (safeOpacity >= 1) {
    return color.trim();
  }
  const parsed = parseHexColor(color);
  if (parsed) {
    const finalAlpha = Number((parsed.a * safeOpacity).toFixed(4));
    return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${finalAlpha})`;
  }
  return color.trim();
}
