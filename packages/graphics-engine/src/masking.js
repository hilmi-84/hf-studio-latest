import { MASK_ELIGIBLE_NODE_TYPES, MASK_TYPES } from './constants.js';

const MASK_ELIGIBLE_SET = new Set(MASK_ELIGIBLE_NODE_TYPES);
const MASK_TYPE_SET = new Set(Object.values(MASK_TYPES));

export function isMaskEligibleNode(node) {
  return Boolean(node && MASK_ELIGIBLE_SET.has(node.type));
}

export function isMaskNode(node) {
  return Boolean(node && isMaskEligibleNode(node) && node.metadata?.isMask === true);
}

export function getNodeMaskType(node) {
  const raw = String(node?.metadata?.maskType || '').toUpperCase();
  return MASK_TYPE_SET.has(raw) ? raw : MASK_TYPES.VECTOR;
}

/**
 * Group a sibling list (following HF Fig DEC-010 revised: index 0 is frontmost / rendered LAST,
 * last index is backmost / rendered FIRST) into painting runs with explicit mask scopes.
 *
 * Mask semantics (matching Figma Layers panel convention):
 *   A mask node at index `m` clips every sibling visually ABOVE it (`m - 1`, `m - 2`, ...)
 *   up to the next mask node at index `< m` (or top of the container/page at index `0`).
 *
 * Returns painting runs in bottom-to-top render order:
 *   Array<{ maskBranch: object | null, branches: Array<object> }>
 */
export function buildSiblingMaskRuns(branches) {
  if (!Array.isArray(branches) || branches.length === 0) return [];
  const runs = [];
  let currentMask = null;
  let currentBranches = [];

  // Walk from bottommost (length - 1) to topmost (0)
  for (let i = branches.length - 1; i >= 0; i -= 1) {
    const branch = branches[i];
    const node = branch?.node;
    if (!node) continue;

    if (isMaskNode(node)) {
      if (currentMask || currentBranches.length > 0) {
        runs.push({ maskBranch: currentMask, branches: currentBranches });
      }
      currentMask = branch;
      currentBranches = [];
    } else {
      currentBranches.push(branch);
    }
  }

  if (currentMask || currentBranches.length > 0) {
    runs.push({ maskBranch: currentMask, branches: currentBranches });
  }

  return runs;
}

/**
 * Compute the set of node IDs that are currently clipped by a mask sibling
 * (used by Layers Panel to display masked indicators accurately).
 */
export function collectMaskedSiblingIds(siblings) {
  const maskedIds = new Map(); // childId -> maskNodeId
  if (!Array.isArray(siblings) || siblings.length === 0) return maskedIds;

  let activeMaskId = null;
  for (let i = siblings.length - 1; i >= 0; i -= 1) {
    const node = siblings[i];
    if (!node) continue;
    if (isMaskNode(node)) {
      activeMaskId = node.id;
    } else if (activeMaskId) {
      maskedIds.set(node.id, activeMaskId);
    }
  }
  return maskedIds;
}

/**
 * Return the active mask node clipping `targetNode` within its sibling list, or null if unmasked.
 */
export function findMaskForSiblingIndex(siblings, targetIndex) {
  if (!Array.isArray(siblings) || targetIndex < 0 || targetIndex >= siblings.length) return null;
  const target = siblings[targetIndex];
  if (isMaskNode(target)) return null;
  for (let i = targetIndex + 1; i < siblings.length; i += 1) {
    if (isMaskNode(siblings[i])) {
      return siblings[i];
    }
  }
  return null;
}
