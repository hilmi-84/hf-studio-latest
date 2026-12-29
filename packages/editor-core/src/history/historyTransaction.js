import { HistoryError } from './historyErrors.js';
import { createCompositeCommand } from './historyCommand.js';

/**
 * Create a transaction controller supporting explicit nested transaction semantics:
 * - Nested `begin()` calls increment depth and join the active root transaction.
 * - Only the outermost `commit()` produces a single committed command.
 * - Any `rollback()` marks the transaction aborted so all recorded commands unwind
 *   in reverse order on rollback (leaving zero history entries).
 */
export function createTransactionController() {
  let active = null;

  function begin({ description = 'Edit', selectionBefore = null, metadata = {} } = {}) {
    if (active) {
      active.depth += 1;
      if (active.description === 'Edit' && description) {
        active.description = description;
      }
      return { joined: true, depth: active.depth };
    }
    active = {
      depth: 1,
      description,
      selectionBefore: Array.isArray(selectionBefore) ? [...selectionBefore] : null,
      metadata: { ...metadata },
      commands: [],
      aborted: false,
    };
    return { joined: false, depth: 1 };
  }

  function addCommand(command) {
    if (!active) {
      throw new HistoryError('NO_ACTIVE_TRANSACTION', 'Cannot record transaction command when no transaction is active.');
    }
    active.commands.push(command);
  }

  function isActive() {
    return Boolean(active);
  }

  function getDepth() {
    return active ? active.depth : 0;
  }

  function unwindCurrent(tx) {
    const errors = [];
    for (let i = tx.commands.length - 1; i >= 0; i -= 1) {
      try {
        tx.commands[i].undo();
      } catch (err) {
        errors.push(err);
      }
    }
    return errors;
  }

  function commit({ description, selectionAfter = null, metadata = {} } = {}) {
    if (!active) {
      return { committed: false, nested: false, command: null, rolledBack: false };
    }
    if (active.depth > 1) {
      active.depth -= 1;
      return { committed: false, nested: true, command: null, rolledBack: false };
    }

    const tx = active;
    active = null;

    if (tx.aborted) {
      const errors = unwindCurrent(tx);
      if (errors.length > 0) {
        throw new HistoryError(
          'TRANSACTION_ROLLBACK_FAILED',
          'Failed to cleanly roll back aborted transaction.',
          { causeCount: errors.length, firstError: errors[0]?.message || String(errors[0]) },
        );
      }
      return { committed: false, nested: false, command: null, rolledBack: true };
    }

    if (tx.commands.length === 0) {
      return { committed: false, nested: false, command: null, rolledBack: false };
    }

    const finalDescription = description || tx.description;
    const finalSelectionAfter = Array.isArray(selectionAfter) ? [...selectionAfter] : null;
    const command = tx.commands.length === 1
      ? {
          ...tx.commands[0],
          description: description || tx.commands[0].description,
          selectionBefore: tx.commands[0].selectionBefore ?? tx.selectionBefore,
          selectionAfter: finalSelectionAfter ?? tx.commands[0].selectionAfter,
          metadata: { ...tx.commands[0].metadata, ...tx.metadata, ...metadata },
        }
      : createCompositeCommand({
          description: finalDescription,
          commands: tx.commands,
          selectionBefore: tx.selectionBefore,
          selectionAfter: finalSelectionAfter,
          metadata: { ...tx.metadata, ...metadata },
        });

    return { committed: true, nested: false, command, rolledBack: false };
  }

  function rollback() {
    if (!active) {
      return { rolledBack: false, nested: false };
    }
    if (active.depth > 1) {
      active.aborted = true;
      active.depth -= 1;
      return { rolledBack: false, nested: true, markedAborted: true };
    }

    const tx = active;
    active = null;
    const errors = unwindCurrent(tx);
    if (errors.length > 0) {
      throw new HistoryError(
        'TRANSACTION_ROLLBACK_FAILED',
        'Failed to cleanly roll back transaction.',
        { causeCount: errors.length, firstError: errors[0]?.message || String(errors[0]) },
      );
    }
    return { rolledBack: true, nested: false };
  }

  function reset() {
    active = null;
  }

  return {
    begin,
    addCommand,
    commit,
    rollback,
    isActive,
    getDepth,
    reset,
  };
}
