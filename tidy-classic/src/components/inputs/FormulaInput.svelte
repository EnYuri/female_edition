<script lang="ts">
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { ActiveEffectsHelper } from 'src/utils/active-effect';
  import { createFieldDraft } from 'src/utils/field-draft.js';
  import { getSheetContext } from 'src/sheets/sheet-context.svelte';
  import type { Attachment } from 'svelte/attachments';
  import type {
    ContainerSheetClassicContext,
    ItemSheetContext,
  } from 'src/types/item.types';
  import type {
    CharacterSheetContext,
    NpcSheetContext,
    VehicleSheetContext,
  } from 'src/types/types';

  interface Props {
    value?: string | null;
    placeholder?: string | null;
    field: string;
    /** Stable identity when the array index in field can change. */
    draftKey?: string;
    document: any;
    tooltip?: string | null;
    id?: string | null;
    disabled?: boolean;
    /** Override persistence — defaults to `document.update({[field]: value})`. */
    onSave?: (value: string) => boolean | Promise<boolean>;
    [key: string]: any;
  }

  let {
    value = null,
    placeholder = null,
    field,
    draftKey,
    document,
    tooltip = null,
    id = null,
    disabled = false,
    onSave,
    ...rest
  }: Props = $props();

  const context = $derived(
    getSheetContext<
      | CharacterSheetContext
      | NpcSheetContext
      | VehicleSheetContext
      | ContainerSheetClassicContext
      | ItemSheetContext
    >(),
  );

  const localize = FoundryAdapter.localize;

  let activeEffectApplied = $derived(
    ActiveEffectsHelper.isActiveEffectAppliedToField(document, field),
  );
  let isEnchanted = $derived(
    'itemOverrides' in context &&
      context.itemOverrides instanceof Set &&
      context.itemOverrides.has(field),
  );
  let overrideTooltip = $derived(
    isEnchanted
      ? localize('DND5E.ENCHANTMENT.Warning.Override')
      : localize('DND5E.ActiveEffectOverrideWarning'),
  );

  const draft = createFieldDraft();

  async function saveChange(newValue: string, previous: string) {
    const owner = document;
    const path = field;
    const write = onSave ?? (async (text: string) => !!(await owner.update({ [path]: text })));
    const saved = await draft.saveText(draftKey ?? path, previous, newValue, write, {
      queued: !!onSave,
    });
    if (!saved) ui.notifications.error(localize('FE.Sheet.InputSaveFailed'));
    return saved;
  }

  /**
   * Capture the inner change before Foundry stops it. Some builds also
   * dispatch change on the host when setting value, including on editor
   * close. Keep the editor fallback for builds that assign silently.
   */
  const bindFormulaInput: Attachment<HTMLElement> = (element) => {
    const controller = new AbortController();
    const el = element as HTMLElement & {
      value: string;
      editor?: EventTarget;
      disabled: boolean;
    };

    // Read props synchronously so Svelte reruns the attachment when the
    // document changes and reuses the same input.
    let committed = value ?? '';
    const isDisabled = disabled || activeEffectApplied;
    const path = draftKey ?? field;
    // A pending value may be rejected after this attachment is recreated.
    // Read it at event time, never treat it as a successful write.
    const current = () => draft.pendingValue(path) ?? committed;

    // A Classic item sheet can still be detached after the first microtask.
    // Foundry reads the value attribute on connection. Its property setter
    // calls _refresh immediately, before a detached field has an inner input.
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      el.toggleAttribute('disabled', isDisabled);

      let retry: HTMLInputElement | undefined;
      const commit = async (input = el) => {
        retry = undefined;
        if (isDisabled) return;
        const newValue = (input.value ?? '').trim();
        const previous = current();
        // Start the write before the host setter can emit another change.
        const write = newValue !== previous && saveChange(newValue, previous);
        if (input.value !== newValue) input.value = newValue;
        if (write && await write) committed = newValue;
      };

      element.addEventListener('input', (ev) => {
        if (ev.target === el && el.tagName !== 'INPUT') return;
        const input = ev.target as HTMLInputElement;
        const text = input.value.trim();
        retry = text === draft.failedValue(path) ? input : undefined;
        if (text === current()) draft.discard();
        else draft.edit(path);
      }, { capture: true, signal: controller.signal });

      // Retyping the exact rejected text produces input but no change.
      // A normal change already cleared retry. Ignore a DOM move or removal.
      element.addEventListener('blur', (ev) => {
        if (!retry || ev.target !== retry) return;
        const input = retry;
        retry = undefined;
        const renderedField = field;
        queueMicrotask(() => {
          if (controller.signal.aborted || !input.isConnected || field !== renderedField) return;
          if (input.value.trim() === draft.failedValue(path)) void commit(input);
        });
      }, { capture: true, signal: controller.signal });

      // Capture phase: fires before the inner input's own change handler stops
      // propagation; el.value is not yet updated, so read the inner input's value.
      element.addEventListener(
        'change',
        (ev) => {
          // saveChange owns this field. A second sheet-wide auto-submit
          // would also submit unrelated inputs and bypass a custom onSave.
          if (ev.target === el) ev.stopPropagation();
          commit(ev.target as HTMLInputElement);
        },
        { capture: true, signal: controller.signal },
      );
      const display = current();
      if (!el.isConnected) el.setAttribute('value', display);
      else if (!draft.isEditing(path) && el.value !== display) el.value = display;

      element.addEventListener(
        'click',
        (ev) => {
          if ((ev.target as HTMLElement).tagName !== 'BUTTON') return;
          // Foundry registers its value assignment on close before the
          // button click bubbles here. A cancelled edit has no editor.
          el.editor?.addEventListener('close', () => {
            if (!controller.signal.aborted) void commit();
          }, { once: true });
        },
        { signal: controller.signal },
      );
    });

    return () => controller.abort();
  };
</script>

<!-- saveChange writes this field. A name would also serialize a partial
     recovery/member array on unrelated form submissions and sheet close. -->
{#if customElements.get('formula-input')}
  <formula-input
    {id}
    data-tidy-field={field}
    {placeholder}
    data-tooltip={activeEffectApplied ? overrideTooltip : tooltip}
    class={rest.class ?? ''}
    {@attach bindFormulaInput}
  ></formula-input>
{:else}
  <input
    type="text"
    {id}
    data-tidy-field={field}
    {placeholder}
    data-tooltip={activeEffectApplied ? overrideTooltip : tooltip}
    class={rest.class ?? ''}
    disabled={disabled || activeEffectApplied}
    {@attach bindFormulaInput}
  />
{/if}
