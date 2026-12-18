// A resolved promise still runs in the same frame. Give the browser a paint
// before Foundry synchronously resets the actor and its embedded documents.
// A hidden or detached window may stop delivering animation frames.
export function afterSheetPaint(win) {
  if (!win?.requestAnimationFrame || win.document.hidden) return Promise.resolve();
  return new Promise(resolve => {
    const frame = win.requestAnimationFrame(() => {
      clearTimeout(timeout);
      setTimeout(resolve, 0);
    });
    const timeout = setTimeout(() => {
      win.cancelAnimationFrame(frame);
      resolve();
    }, 64);
  });
}

const deleting = new WeakSet();

// Only used for plain confirmations. Leave classes, advancements, container
// contents and third-party delete workflows entirely in their own dialogs.
export async function deleteClassicActorItem(item, deleteDialog) {
  const actor = item.actor;
  if (deleting.has(item)) return;
  let submitted;
  const confirmed = await deleteDialog.call(item, {
    form: { closeOnSubmit: false },
    yes: { callback: () => true },
    submit: (_result, dialog) => { submitted = dialog; },
  });
  // DialogV2.wait resolves on submit, or on dismissal without submitting.
  if (submitted) await submitted.close({ submitted: true, animate: false });
  if (confirmed !== true) return confirmed;
  if (deleting.has(item) || actor.items.get(item.id) !== item) return;

  deleting.add(item);
  const rows = [];
  try {
    // Let Svelte own removal of the keyed nodes. A veto or failed operation
    // should restore the existing controls, expanded details and listeners.
    for (const app of Object.values(actor.apps ?? {})) {
      const root = app.element;
      if (app.document !== actor || !root?.matches?.('.fe-tidy-sheet.classic')) continue;
      for (const row of root.querySelectorAll(`[data-item-id="${CSS.escape(item.id)}"]`)) {
        rows.push(row);
        row.setAttribute('data-fe-deleting', '');
      }
    }
    if (rows.length) await afterSheetPaint(rows[0].ownerDocument.defaultView);
    if (actor.items.get(item.id) !== item) return;
    return await item.delete();
  } finally {
    deleting.delete(item);
    if (actor.items.has(item.id)) {
      for (const row of rows) row.removeAttribute('data-fe-deleting');
    }
  }
}
