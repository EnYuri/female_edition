<script lang="ts">
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { getSheetContext } from 'src/sheets/sheet-context.svelte';
  import type {
    ContainerSheetClassicContext,
    ItemSheetContext,
  } from 'src/types/item.types';
  import type {
    CharacterSheetContext,
    NpcSheetContext,
    VehicleSheetContext,
  } from 'src/types/types';
  import { ActiveEffectsHelper } from 'src/utils/active-effect';
  import { toNumber } from 'src/utils/numbers';
  import { createFieldDraft } from 'src/utils/field-draft.js';

  interface Props {
    element: keyof HTMLElementTagNameMap;
    document: any;
    field: string;
    value: string;
    editable: boolean;
    cssClass?: string;
    spellcheck?: boolean;
    dataMaxLength?: number;
    placeholder?: string | null;
    saveAs?: 'string' | 'number';
    title?: string | null;
    selectOnFocus?: boolean;
  }

  let {
    element,
    document,
    field,
    value,
    editable,
    cssClass = '',
    spellcheck = false,
    dataMaxLength = 40,
    placeholder = null,
    saveAs = 'string',
    title = null,
    selectOnFocus = false,
  }: Props = $props();

  let draftValue = $state('');
  const draft = createFieldDraft();
  // A successful write can precede the render updating the value prop.
  let lastCommitted = '';

  $effect(() => {
    const incoming = String(value ?? '');
    lastCommitted = incoming;
    if (!draft.isEditing(field)) draftValue = incoming;
  });

  async function update() {
    const original = lastCommitted;
    if (draftValue !== original) {
      const text = draftValue.replace(/[\r\n]+/g, ' ').trim();
      draftValue = Array.from(text).slice(0, dataMaxLength).join('').trimEnd();
    }
    const owner = document;
    const path = field;
    const numeric = saveAs === 'number';
    const saved = await draft.saveText(path, original, draftValue, async text => {
      const updated = await owner.update({ [path]: numeric ? toNumber(text) : text });
      if (updated && owner === document && path === field) lastCommitted = text;
      return !!updated;
    });
    if (!saved) ui.notifications.error(localize('FE.Sheet.InputSaveFailed'));
  }

  function submitWhenEnterKey(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    // Commit once through blur, also when Enter is held down.
    e.currentTarget.blur();
  }

  function onFocus(ev: Event & { currentTarget: HTMLElement }) {
    if (selectOnFocus && window.getSelection) {
      const selection = window.getSelection();
      const range = window.document.createRange();
      range.selectNodeContents(ev.currentTarget);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }

  const context =
    $derived(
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
</script>

{#if editable && !activeEffectApplied}
  <svelte:element
    this={element}
    contenteditable="plaintext-only"
    class={cssClass}
    bind:textContent={draftValue}
    oninput={() => draft.edit(field)}
    onblur={update}
    onkeydown={submitWhenEnterKey}
    onfocus={onFocus}
    role="textbox"
    tabindex="0"
    {spellcheck}
    data-max-length={dataMaxLength}
    data-placeholder={placeholder}
    {title}
    data-tidy-field={field}
  ></svelte:element>
{:else}
  <svelte:element
    this={element}
    class={cssClass}
    {title}
    data-tidy-field={field}
    data-tooltip={activeEffectApplied ? overrideTooltip : null}
  >
    {value}
  </svelte:element>
{/if}

<style lang="less">
  [contenteditable] {
    border: none;
    outline: none;
    border-radius: 0.1875rem;
    -moz-user-select: text;
    -khtml-user-select: text;
    -webkit-user-select: text;
    -o-user-select: text;
    user-select: text;

    &:empty::before {
      content: attr(data-placeholder);
      pointer-events: none;
      display: block; // For Firefox
      color: var(--t5e-tertiary-color);
    }
  }
</style>
