// Per component, deliberately non-reactive. A sheet render can arrive while
// the user is already editing the next value in the same DOM element.
export function createFieldDraft() {
  let revision;
  let pendingText;
  let failedText;
  return {
    edit(field) {
      revision = { field };
    },
    isEditing(field) {
      if (revision?.field !== field) revision = undefined;
      return !!revision;
    },
    discard() {
      revision = undefined;
    },
    pendingValue(field) {
      return pendingText?.field === field ? pendingText.value : undefined;
    },
    failedValue(field) {
      return failedText?.field === field ? failedText.value : undefined;
    },
    saveText(field, original, value, write, { queued = false } = {}) {
      // The displayed document is one write behind during a pending update.
      // Returning to the displayed value must undo that write, in order.
      const previous = pendingText?.field === field ? pendingText : undefined;
      failedText = undefined;
      if (!previous && value === original) {
        this.discard();
        return Promise.resolve(true);
      }
      const result = this.save(field, async () => {
        if (previous && value === previous.value) return previous.result;
        // Array handlers already serialize writes across the whole document.
        // Enqueue immediately so a later period change cannot jump ahead.
        if (previous && !queued) await previous.result;
        return write(value);
      });
      pendingText = { field, value, result };
      result.then(saved => {
        if (pendingText?.result !== result) return;
        pendingText = undefined;
        if (!saved) failedText = { field, value };
      });
      return result;
    },
    async save(field, write) {
      const submitted = { field };
      revision = submitted;
      try {
        // Custom form handlers can return void. Direct document updates
        // explicitly report false if a pre-update hook cancelled the write.
        if (await write() === false) return false;
        if (revision === submitted) revision = undefined;
        return true;
      } catch (error) {
        console.error(error);
        return false;
      }
    },
  };
}

// Foundry replaces these arrays in full. Read the document inside write(),
// after previous edits from this client have reached the local document.
const pending = new WeakMap();
export function queueArrayEdit(document, write) {
  const previous = pending.get(document) ?? Promise.resolve();
  const result = previous.then(write, write);
  pending.set(document, result);
  const release = () => {
    if (pending.get(document) === result) pending.delete(document);
  };
  result.then(release, release);
  return result;
}

// Recovery profiles have no document IDs. Keep keys off the item, shared by
// all of its Classic sheets, and resolve a queued edit by key at write time.
const recoveryKeys = new WeakMap();
let nextKey = 0;
const newRowKey = () => `recovery-${++nextKey}`;

// Compare source data, not prepared values (e.g. @scale periods resolve
// during preparation). A newly appended {} receives the schema defaults.
function recoverySignatures(rows) {
  return rows.map(({ period = "lr", type = "recoverAll", formula }) =>
    JSON.stringify([period, type, String(formula ?? "").trim()]));
}

function sameRows(a, b) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export function recoveryRowKeys(item) {
  const rows = recoverySignatures((item.system._source ?? item.system.toObject()).uses?.recovery ?? []);
  let state = recoveryKeys.get(item);
  if (!state) {
    state = { rows, keys: rows.map(newRowKey) };
    recoveryKeys.set(item, state);
  } else if (state.incoming && sameRows(rows, state.incoming.rows)) {
    // Foundry may render our own change before update() resolves.
    state.keys = state.incoming.keys;
    state.rows = rows;
  } else if (!sameRows(rows, state.rows)) {
    // External edits can reorder or replace entries without changing length.
    // Only carry a draft across a unique, unchanged match. Never guess by slot.
    state.keys = rows.map((row, index) => {
      const old = state.rows.indexOf(row);
      if (old < 0 || old !== state.rows.lastIndexOf(row)
          || index !== rows.indexOf(row) || index !== rows.lastIndexOf(row)) return newRowKey();
      return state.keys[old];
    });
    state.rows = rows;
  }
  return state.keys;
}

/**
 * @param {object} item
 * @param {{ type: 'add' } | { type: 'remove', row: string | number } |
 *   { type: 'update', row: string | number, prop: string, value: string,
 *     confirmRecharge?: () => Promise<boolean | null> }} edit
 */
export function queueRecoveryEdit(item, edit) {
  // Legacy callers may still pass a visible index. Capture its key now.
  const row = edit.type === "add" ? undefined : edit.row;
  const key = typeof row === "number" ? recoveryRowKeys(item)[row] : row;
  return queueArrayEdit(item, async () => {
    const originalKeys = recoveryRowKeys(item);
    const keys = originalKeys.slice();
    const state = recoveryKeys.get(item);
    const recovery = item.system.toObject().uses.recovery;
    if (recovery.length !== keys.length) return false;
    if (edit.type === "add") {
      recovery.push({});
      keys.push(newRowKey());
    } else {
      const index = keys.indexOf(key);
      if (index < 0) return false;
      if (edit.type === "remove") {
        recovery.splice(index, 1);
        keys.splice(index, 1);
      } else if (edit.type === "update") {
        const { prop, value, confirmRecharge } = edit;
        const profile = recovery[index];
        // Recharge shares the formula field but uses parseInt as a d6 target.
        // Never let "2d12" silently become "recharge on a 2+".
        if (prop === "period" && value === "recharge" && !/^[2-6]$/.test(profile.formula)) {
          if (profile.formula) {
            if (!confirmRecharge) return false;
            if (!await confirmRecharge()) return null;
            // The dialog yielded to other clients. Do not submit a stale array.
            if (recoveryRowKeys(item) !== originalKeys) return false;
          }
          profile.formula = "6";
          profile.type = "recoverAll";
        }
        if (profile.period === "recharge" && prop === "formula" && !/^[2-6]$/.test(value)) return false;
        profile[prop] = value;
      } else return false;
    }
    state.incoming = { keys, rows: recoverySignatures(recovery) };
    try {
      if (!await item.update({ "system.uses.recovery": recovery })) return false;
      return recoveryRowKeys(item) === keys;
    } finally {
      delete state.incoming;
    }
  });
}
