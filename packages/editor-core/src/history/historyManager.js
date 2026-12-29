import {
  DEFAULT_HISTORY_LIMIT,
  DEFAULT_NUDGE_COALESCE_MS,
  HISTORY_COMMAND_TYPES,
} from './historyConstants.js';
import { HistoryError } from './historyErrors.js';
import { createHistoryCommand } from './historyCommand.js';
import { cloneHistoryValue, hasPatchSnapshotChanges } from './historySnapshots.js';
import { createTransactionController } from './historyTransaction.js';

const PAGE_HISTORY_TYPES = new Set([
  HISTORY_COMMAND_TYPES.UPDATE_PAGE,
  HISTORY_COMMAND_TYPES.ADD_PAGE,
  HISTORY_COMMAND_TYPES.RENAME_PAGE,
  HISTORY_COMMAND_TYPES.DELETE_PAGE,
  HISTORY_COMMAND_TYPES.DUPLICATE_PAGE,
  HISTORY_COMMAND_TYPES.REORDER_PAGES,
]);

/**
 * Create a centralized, framework-independent, transactional Undo/Redo History Manager.
 * Zero direct DOM, window, document, Canvas, Express, EJS, localStorage, or SQLite dependencies.
 *
 * @param {{
 *   maxEntries?: number,
 *   nudgeCoalesceMs?: number,
 *   clock?: () => number,
 *   getSelection?: () => string[],
 *   restoreSelection?: (nodeIds: string[] | null, meta: Record<string, any>) => void,
 *   onChange?: (state: Record<string, any>) => void,
 *   onAfterApply?: (payload: Record<string, any>) => void,
 *   onError?: (err: Error, context: Record<string, any>) => void,
 * }} [options={}]
 */
export function createHistoryManager(options = {}) {
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0
    ? options.maxEntries
    : DEFAULT_HISTORY_LIMIT;
  const nudgeCoalesceMs = Number.isFinite(options.nudgeCoalesceMs) && options.nudgeCoalesceMs >= 0
    ? options.nudgeCoalesceMs
    : DEFAULT_NUDGE_COALESCE_MS;
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now();
  const getSelection = typeof options.getSelection === 'function' ? options.getSelection : null;
  const restoreSelection = typeof options.restoreSelection === 'function' ? options.restoreSelection : null;
  const onAfterApply = typeof options.onAfterApply === 'function' ? options.onAfterApply : null;
  const onError = typeof options.onError === 'function' ? options.onError : null;

  const listeners = new Set();
  if (typeof options.onChange === 'function') {
    listeners.add(options.onChange);
  }

  let undoStack = [];
  let redoStack = [];
  let applying = false;
  let destroyed = false;
  let lastCommittedAt = 0;
  const txController = createTransactionController();

  function assertAlive() {
    if (destroyed) {
      throw new HistoryError('HISTORY_DESTROYED', 'History Manager has been destroyed.');
    }
  }

  function getHistoryState() {
    const topUndo = undoStack.length > 0 ? undoStack[undoStack.length - 1] : null;
    const topRedo = redoStack.length > 0 ? redoStack[redoStack.length - 1] : null;
    return {
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoCount: undoStack.length,
      redoCount: redoStack.length,
      undoDescription: topUndo ? topUndo.description : null,
      redoDescription: topRedo ? topRedo.description : null,
      limit: maxEntries,
      isTransactionActive: txController.isActive(),
      transactionDepth: txController.getDepth(),
      isApplying: applying,
      destroyed,
    };
  }

  function emitChange(reason, extra = {}) {
    if (destroyed) return;
    const snapshot = getHistoryState();
    const payload = { ...snapshot, reason, ...extra };
    for (const listener of listeners) {
      listener(payload);
    }
  }

  function enforceLimit() {
    if (undoStack.length > maxEntries) {
      const overflow = undoStack.length - maxEntries;
      undoStack.splice(0, overflow);
    }
  }

  function pushCommand(rawCommand, { coalesce = true } = {}) {
    const cmd = createHistoryCommand({
      ...rawCommand,
      timestamp: Number.isFinite(rawCommand.timestamp) ? rawCommand.timestamp : clock(),
    });

    const now = cmd.timestamp;
    if (
      coalesce
      && cmd.coalesceKey
      && undoStack.length > 0
      && redoStack.length === 0
      && now - lastCommittedAt <= nudgeCoalesceMs
    ) {
      const prev = undoStack[undoStack.length - 1];
      if (
        prev.coalesceKey === cmd.coalesceKey
        && prev.type === cmd.type
        && prev.metadata?.before
        && cmd.metadata?.after
        && typeof prev.merge === 'function'
      ) {
        const merged = prev.merge(cmd);
        // Check if coalesced result returned to original position (no-op cancellation)
        if (!hasPatchSnapshotChanges(prev.metadata.before, cmd.metadata.after)) {
          undoStack.pop();
          lastCommittedAt = 0;
          emitChange('coalesce:cancelled', { command: merged });
          return merged;
        }
        undoStack[undoStack.length - 1] = merged;
        lastCommittedAt = now;
        emitChange('coalesce', { command: merged });
        return merged;
      }
    }

    undoStack.push(cmd);
    redoStack.length = 0;
    enforceLimit();
    lastCommittedAt = now;
    emitChange('push', { command: cmd });
    return cmd;
  }

  function safeNotifySelection(targetIds, direction, command) {
    if (!restoreSelection || !Array.isArray(targetIds)) return;
    restoreSelection([...targetIds], { direction, command });
  }

  function notifyError(err, context) {
    if (onError) {
      onError(err, context);
    }
  }

  /**
   * Execute a validated command immediately and record it onto the undo stack.
   * On failure, stacks remain completely unchanged and the error is rethrown.
   */
  function execute(commandSpec) {
    assertAlive();
    const cmd = createHistoryCommand({
      ...commandSpec,
      selectionBefore: commandSpec?.selectionBefore ?? (getSelection ? getSelection() : null),
      timestamp: clock(),
    });

    if (applying) {
      return cmd.execute();
    }

    applying = true;
    let result;
    try {
      result = cmd.execute();
    } catch (err) {
      applying = false;
      notifyError(err, { action: 'execute', command: cmd });
      throw err;
    }
    applying = false;

    const finalCmd = {
      ...cmd,
      selectionAfter: commandSpec?.selectionAfter ?? (getSelection ? getSelection() : null),
    };

    if (txController.isActive()) {
      txController.addCommand(finalCmd);
      emitChange('transaction:record', { command: finalCmd });
      return result;
    }

    pushCommand(finalCmd);
    return result;
  }

  /**
   * Record an already-applied mutation as a single history command (used when a
   * live interactive gesture has already updated Document Engine).
   */
  function record(commandSpec, { coalesce = true } = {}) {
    assertAlive();
    if (applying) return null;

    const cmd = createHistoryCommand({
      ...commandSpec,
      timestamp: Number.isFinite(commandSpec?.timestamp) ? commandSpec.timestamp : clock(),
    });

    if (txController.isActive()) {
      txController.addCommand(cmd);
      emitChange('transaction:record', { command: cmd });
      return cmd;
    }

    return pushCommand(cmd, { coalesce });
  }

  /**
   * Undo the most recent committed command.
   * On failure, restores the command onto `undoStack` without corrupting stacks.
   */
  function undo() {
    assertAlive();
    if (txController.isActive()) {
      rollbackTransaction();
    }
    if (undoStack.length === 0) return null;

    const cmd = undoStack.pop();
    applying = true;
    try {
      cmd.undo();
      safeNotifySelection(cmd.selectionBefore, 'undo', cmd);
      redoStack.push(cmd);
      lastCommittedAt = 0;
    } catch (err) {
      undoStack.push(cmd);
      applying = false;
      notifyError(err, { action: 'undo', command: cmd });
      emitChange('undo:error', { error: err, command: cmd });
      throw err;
    }
    applying = false;

    const payload = {
      action: 'undo',
      command: cmd,
      affectedNodeIds: [...cmd.affectedNodeIds],
      structureChanged: Boolean(cmd.metadata?.structureChanged),
      pageChanged: PAGE_HISTORY_TYPES.has(cmd.type) || Boolean(cmd.metadata?.pageChanged),
    };
    if (onAfterApply) onAfterApply(payload);
    emitChange('undo', payload);
    return cmd;
  }

  /**
   * Redo the most recently undone command.
   * On failure, restores the command onto `redoStack` without corrupting stacks.
   */
  function redo() {
    assertAlive();
    if (txController.isActive()) {
      return null;
    }
    if (redoStack.length === 0) return null;

    const cmd = redoStack.pop();
    applying = true;
    try {
      cmd.redo();
      safeNotifySelection(cmd.selectionAfter, 'redo', cmd);
      undoStack.push(cmd);
      enforceLimit();
      lastCommittedAt = 0;
    } catch (err) {
      redoStack.push(cmd);
      applying = false;
      notifyError(err, { action: 'redo', command: cmd });
      emitChange('redo:error', { error: err, command: cmd });
      throw err;
    }
    applying = false;

    const payload = {
      action: 'redo',
      command: cmd,
      affectedNodeIds: [...cmd.affectedNodeIds],
      structureChanged: Boolean(cmd.metadata?.structureChanged),
      pageChanged: PAGE_HISTORY_TYPES.has(cmd.type) || Boolean(cmd.metadata?.pageChanged),
    };
    if (onAfterApply) onAfterApply(payload);
    emitChange('redo', payload);
    return cmd;
  }

  function beginTransaction(meta = {}) {
    assertAlive();
    const res = txController.begin({
      ...meta,
      selectionBefore: meta.selectionBefore ?? (getSelection ? getSelection() : null),
    });
    if (!res.joined) {
      emitChange('transaction:begin', { description: meta.description || 'Edit' });
    }
    return res;
  }

  function commitTransaction(meta = {}) {
    assertAlive();
    const res = txController.commit({
      ...meta,
      selectionAfter: meta.selectionAfter ?? (getSelection ? getSelection() : null),
    });
    if (res.committed && res.command) {
      pushCommand(res.command, { coalesce: false });
      return { committed: true, command: res.command };
    }
    if (res.rolledBack) {
      emitChange('transaction:rollback');
    }
    return { committed: false, nested: res.nested, rolledBack: res.rolledBack, command: null };
  }

  function rollbackTransaction() {
    assertAlive();
    applying = true;
    let res;
    try {
      res = txController.rollback();
    } catch (err) {
      applying = false;
      notifyError(err, { action: 'rollback' });
      throw err;
    }
    applying = false;
    if (res.rolledBack) {
      lastCommittedAt = 0;
      emitChange('transaction:rollback');
    }
    return res;
  }

  function clear() {
    if (destroyed) return;
    undoStack = [];
    redoStack = [];
    txController.reset();
    lastCommittedAt = 0;
    emitChange('clear');
  }

  function onChange(listener) {
    if (typeof listener !== 'function') {
      throw new HistoryError('INVALID_LISTENER', 'History onChange listener must be a function.');
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    undoStack = [];
    redoStack = [];
    txController.reset();
    listeners.clear();
  }

  return {
    execute,
    record,
    undo,
    redo,
    canUndo: () => !destroyed && undoStack.length > 0,
    canRedo: () => !destroyed && redoStack.length > 0,
    clear,
    getHistoryState,
    getUndoDescription: () => (undoStack.length > 0 ? undoStack[undoStack.length - 1].description : null),
    getRedoDescription: () => (redoStack.length > 0 ? redoStack[redoStack.length - 1].description : null),
    beginTransaction,
    commitTransaction,
    rollbackTransaction,
    isTransactionActive: () => txController.isActive(),
    isApplying: () => applying,
    onChange,
    destroy,
  };
}
