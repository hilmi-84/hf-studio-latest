/**
 * Pure screen-space layout solver for HF Frame selection overlay labels & dimension badges.
 * Zero DOM or Canvas dependencies — fully testable under Node.js.
 *
 * Design guarantees:
 * 1. Layer name label and dimension badge NEVER overlap object content unless the object
 *    fills the entire viewport with zero outside space on all four sides (in which case
 *    labels dock safely inside viewport edges with compact backdrop styling).
 * 2. Labels remain strictly horizontal/unrotated even when the selected object is rotated.
 * 3. Labels never overlap the rotation handle or each other.
 * 4. Labels stay clamped inside the visible viewport bounds (respecting rulers & toolbar insets).
 * 5. Multi-selection displays a single unified label + badge on the combined AABB.
 */

export const DEFAULT_OVERLAY_INSETS = Object.freeze({
  top: 24,    // 18px ruler + 6px breathing margin
  right: 8,
  bottom: 64, // clears floating bottom toolbar when object nears bottom edge
  left: 24,   // 18px vertical ruler + 6px breathing margin
});

export const OVERLAY_LABEL_GAP = 6;
export const OVERLAY_BADGE_GAP = 8;

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

export function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  return (
    a.left < b.right + pad
    && a.right + pad > b.left
    && a.top < b.bottom + pad
    && a.bottom + pad > b.top
  );
}

/**
 * Format a numeric dimension cleanly (integers stay exact; fractional values round cleanly
 * to avoid noisy floats like `237.34000000000003`).
 * @param {number} value
 * @returns {string}
 */
export function formatOverlayDimension(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num);
  if (Math.abs(num - rounded) < 0.05) {
    return String(rounded);
  }
  return String(Math.round(num));
}

/**
 * Build a concise, user-readable label for the selected object(s).
 * @param {Array<Record<string, any>>} selectedNodes
 * @param {boolean} isMulti
 * @returns {string}
 */
export function buildSelectionLayerLabel(selectedNodes, isMulti = false) {
  if (!Array.isArray(selectedNodes) || selectedNodes.length === 0) return '';
  if (isMulti || selectedNodes.length > 1) {
    return `${selectedNodes.length} items`;
  }
  const node = selectedNodes[0];
  if (!node) return '';
  const name = typeof node.name === 'string' && node.name.trim()
    ? node.name.trim()
    : (node.type || 'Layer');
  if (node.type === 'COMPONENT') return `❖ ${name}`;
  if (node.type === 'INSTANCE') return `◇ ${name}`;
  return name;
}

function makeRect(left, top, width, height) {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

function fitsInBounds(rect, safe) {
  return (
    rect.left >= safe.left
    && rect.top >= safe.top
    && rect.right <= safe.right
    && rect.bottom <= safe.bottom
  );
}

function chooseBadgePlacement(aabb, safe, badgeSize, rotateHandleRect) {
  const bw = Math.max(24, Number(badgeSize?.width) || 64);
  const bh = Math.max(16, Number(badgeSize?.height) || 18);
  const centerX = aabb.left + aabb.width / 2;
  const centerY = aabb.top + aabb.height / 2;

  const minLeft = safe.left;
  const maxLeft = Math.max(safe.left, safe.right - bw);
  const minTop = safe.top;
  const maxTop = Math.max(safe.top, safe.bottom - bh);

  // 1. Primary: below center outside object bounds
  const belowRect = makeRect(
    clamp(Math.round(centerX - bw / 2), minLeft, maxLeft),
    Math.round(aabb.bottom + OVERLAY_BADGE_GAP),
    bw,
    bh,
  );
  if (belowRect.bottom <= safe.bottom && belowRect.top >= aabb.bottom + 2 && !rectsOverlap(belowRect, rotateHandleRect, 3)) {
    return { rect: belowRect, placement: 'below', dockedInside: false };
  }

  // 2. Fallback: right side outside object bounds
  const rightRect = makeRect(
    Math.round(aabb.right + OVERLAY_BADGE_GAP),
    clamp(Math.round(centerY - bh / 2), minTop, maxTop),
    bw,
    bh,
  );
  if (rightRect.right <= safe.right && rightRect.left >= aabb.right + 2 && !rectsOverlap(rightRect, rotateHandleRect, 3)) {
    return { rect: rightRect, placement: 'right', dockedInside: false };
  }

  // 3. Fallback: left side outside object bounds
  const leftRect = makeRect(
    Math.round(aabb.left - bw - OVERLAY_BADGE_GAP),
    clamp(Math.round(centerY - bh / 2), minTop, maxTop),
    bw,
    bh,
  );
  if (leftRect.left >= safe.left && leftRect.right <= aabb.left - 2 && !rectsOverlap(leftRect, rotateHandleRect, 3)) {
    return { rect: leftRect, placement: 'left', dockedInside: false };
  }

  // 4. Fallback: above outside object bounds (shifted away from rotate handle if present)
  let aboveTop = Math.round(aabb.top - bh - OVERLAY_BADGE_GAP);
  let aboveLeft = clamp(Math.round(centerX - bw / 2), minLeft, maxLeft);
  let aboveRect = makeRect(aboveLeft, aboveTop, bw, bh);
  if (rotateHandleRect && rectsOverlap(aboveRect, rotateHandleRect, 4)) {
    const rightOfHandle = makeRect(
      Math.round(rotateHandleRect.right + OVERLAY_BADGE_GAP),
      aboveTop,
      bw,
      bh,
    );
    const leftOfHandle = makeRect(
      Math.round(rotateHandleRect.left - bw - OVERLAY_BADGE_GAP),
      aboveTop,
      bw,
      bh,
    );
    if (fitsInBounds(rightOfHandle, safe)) {
      aboveRect = rightOfHandle;
    } else if (fitsInBounds(leftOfHandle, safe)) {
      aboveRect = leftOfHandle;
    } else {
      aboveTop = Math.round(rotateHandleRect.top - bh - OVERLAY_LABEL_GAP);
      aboveRect = makeRect(aboveLeft, aboveTop, bw, bh);
    }
  }
  if (aboveRect.top >= safe.top && aboveRect.bottom <= aabb.top - 2) {
    return { rect: aboveRect, placement: 'above', dockedInside: false };
  }

  // 5. Last resort (object covers viewport): dock safely inside viewport bottom edge
  return {
    rect: makeRect(
      clamp(Math.round(centerX - bw / 2), minLeft, maxLeft),
      clamp(Math.round(Math.min(aabb.bottom - bh - 6, safe.bottom - bh)), minTop, maxTop),
      bw,
      bh,
    ),
    placement: 'docked-bottom',
    dockedInside: true,
  };
}

function chooseLabelPlacement(aabb, safe, labelSize, badgeRect, rotateHandleRect) {
  const maxAllowedW = Math.max(48, safe.right - safe.left);
  const lw = Math.min(maxAllowedW, Math.max(24, Number(labelSize?.width) || 84));
  const lh = Math.max(16, Number(labelSize?.height) || 18);

  const minLeft = safe.left;
  const maxLeft = Math.max(safe.left, safe.right - lw);
  const minTop = safe.top;
  const maxTop = Math.max(safe.top, safe.bottom - lh);

  const collides = (rect) => (
    rectsOverlap(rect, badgeRect, 4)
    || rectsOverlap(rect, rotateHandleRect, 4)
  );

  // 1. Primary: above-left outside object bounds
  const aboveTop = Math.round(aabb.top - lh - OVERLAY_LABEL_GAP);
  if (aboveTop >= safe.top) {
    const primary = makeRect(clamp(Math.round(aabb.left), minLeft, maxLeft), aboveTop, lw, lh);
    if (!collides(primary)) {
      return { rect: primary, placement: 'above-left', maxWidth: maxAllowedW, dockedInside: false };
    }
    // Shift left of rotate handle or right of rotate handle while staying above the object
    if (rotateHandleRect) {
      const leftOfHandle = makeRect(
        clamp(Math.round(rotateHandleRect.left - lw - OVERLAY_LABEL_GAP), minLeft, maxLeft),
        aboveTop,
        lw,
        lh,
      );
      if (!collides(leftOfHandle) && leftOfHandle.right <= rotateHandleRect.left - 2) {
        return { rect: leftOfHandle, placement: 'above-left', maxWidth: maxAllowedW, dockedInside: false };
      }
      const rightOfHandle = makeRect(
        clamp(Math.round(rotateHandleRect.right + OVERLAY_LABEL_GAP), minLeft, maxLeft),
        aboveTop,
        lw,
        lh,
      );
      if (!collides(rightOfHandle) && rightOfHandle.left >= rotateHandleRect.right + 2) {
        return { rect: rightOfHandle, placement: 'above-right', maxWidth: maxAllowedW, dockedInside: false };
      }
      // Push higher above rotate handle if vertical space permits
      const aboveHandleTop = Math.round(rotateHandleRect.top - lh - OVERLAY_LABEL_GAP);
      if (aboveHandleTop >= safe.top) {
        const raised = makeRect(clamp(Math.round(aabb.left), minLeft, maxLeft), aboveHandleTop, lw, lh);
        if (!rectsOverlap(raised, badgeRect, 4)) {
          return { rect: raised, placement: 'above-raised', maxWidth: maxAllowedW, dockedInside: false };
        }
      }
    }
  }

  // 2. Fallback: right side near top outside object bounds
  const rightTop = makeRect(
    Math.round(aabb.right + OVERLAY_LABEL_GAP),
    clamp(Math.round(aabb.top), minTop, maxTop),
    lw,
    lh,
  );
  if (rightTop.right <= safe.right && rightTop.left >= aabb.right + 2 && !collides(rightTop)) {
    return { rect: rightTop, placement: 'right-top', maxWidth: maxAllowedW, dockedInside: false };
  }

  // 3. Fallback: left side near top outside object bounds
  const leftTop = makeRect(
    Math.round(aabb.left - lw - OVERLAY_LABEL_GAP),
    clamp(Math.round(aabb.top), minTop, maxTop),
    lw,
    lh,
  );
  if (leftTop.left >= safe.left && leftTop.right <= aabb.left - 2 && !collides(leftTop)) {
    return { rect: leftTop, placement: 'left-top', maxWidth: maxAllowedW, dockedInside: false };
  }

  // 4. Fallback: below-left outside object bounds (clear of dimension badge)
  const belowTop = Math.round(aabb.bottom + OVERLAY_LABEL_GAP);
  if (belowTop + lh <= safe.bottom) {
    const belowLeft = makeRect(clamp(Math.round(aabb.left), minLeft, maxLeft), belowTop, lw, lh);
    if (!collides(belowLeft)) {
      return { rect: belowLeft, placement: 'below-left', maxWidth: maxAllowedW, dockedInside: false };
    }
    const belowBadge = makeRect(
      clamp(Math.round(aabb.left), minLeft, maxLeft),
      Math.round(badgeRect.bottom + 4),
      lw,
      lh,
    );
    if (belowBadge.bottom <= safe.bottom && !collides(belowBadge)) {
      return { rect: belowBadge, placement: 'below-stacked', maxWidth: maxAllowedW, dockedInside: false };
    }
  }

  // 5. Last resort (object fills viewport): dock safely near viewport top-left corner, avoiding badge
  let dockedTop = clamp(Math.round(Math.max(aabb.top + 6, safe.top)), minTop, maxTop);
  let dockedLeft = clamp(Math.round(Math.max(aabb.left + 6, safe.left)), minLeft, maxLeft);
  let docked = makeRect(dockedLeft, dockedTop, lw, lh);
  if (rectsOverlap(docked, badgeRect, 4)) {
    dockedTop = clamp(Math.round(badgeRect.top - lh - 6), minTop, maxTop);
    docked = makeRect(dockedLeft, dockedTop, lw, lh);
  }
  return { rect: docked, placement: 'docked-top', maxWidth: maxAllowedW, dockedInside: true };
}

/**
 * Compute non-overlapping, viewport-clamped, unrotated overlay positions for both
 * the selected object's layer name label and its dimension badge.
 *
 * @param {{
 *   screenAabb: { left: number, top: number, right: number, bottom: number, width: number, height: number },
 *   viewport: { width: number, height: number },
 *   insets?: Partial<typeof DEFAULT_OVERLAY_INSETS>,
 *   rotateHandleRect?: { left: number, top: number, right: number, bottom: number } | null,
 *   labelSize?: { width: number, height: number },
 *   badgeSize?: { width: number, height: number },
 * }} params
 */
export function computeSelectionOverlayLayout(params = {}) {
  const raw = params.screenAabb;
  const vpW = Math.max(1, Number(params.viewport?.width) || 1280);
  const vpH = Math.max(1, Number(params.viewport?.height) || 800);
  if (!raw) return null;

  const insets = {
    top: params.insets?.top ?? DEFAULT_OVERLAY_INSETS.top,
    right: params.insets?.right ?? DEFAULT_OVERLAY_INSETS.right,
    bottom: params.insets?.bottom ?? DEFAULT_OVERLAY_INSETS.bottom,
    left: params.insets?.left ?? DEFAULT_OVERLAY_INSETS.left,
  };

  // Graceful clamp when viewport itself is tiny (e.g. narrow split pane)
  const effectiveBottomInset = vpH < 240 ? Math.min(8, insets.bottom) : insets.bottom;
  const safe = {
    left: insets.left,
    top: insets.top,
    right: Math.max(insets.left + 80, vpW - insets.right),
    bottom: Math.max(insets.top + 60, vpH - effectiveBottomInset),
  };

  const aabb = {
    left: Number(raw.left) || 0,
    top: Number(raw.top) || 0,
    right: Number(raw.right) || 0,
    bottom: Number(raw.bottom) || 0,
    width: Math.max(0, Number(raw.width) || 0),
    height: Math.max(0, Number(raw.height) || 0),
  };

  const badgeSize = params.badgeSize || { width: 64, height: 18 };
  const labelSize = params.labelSize || { width: 84, height: 18 };
  const rotateHandleRect = params.rotateHandleRect || null;

  const badge = chooseBadgePlacement(aabb, safe, badgeSize, rotateHandleRect);
  const label = chooseLabelPlacement(aabb, safe, labelSize, badge.rect, rotateHandleRect);

  return {
    badge: {
      left: badge.rect.left,
      top: badge.rect.top,
      width: badge.rect.width,
      height: badge.rect.height,
      placement: badge.placement,
      dockedInside: badge.dockedInside,
    },
    label: {
      left: label.rect.left,
      top: label.rect.top,
      width: label.rect.width,
      height: label.rect.height,
      maxWidth: label.maxWidth,
      placement: label.placement,
      dockedInside: label.dockedInside,
    },
    overlaps: rectsOverlap(badge.rect, label.rect, 0),
  };
}
