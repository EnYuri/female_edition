<script lang="ts">
  import SelectOptions from 'src/components/inputs/SelectOptions.svelte';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import NumberInput from 'src/components/inputs/NumberInput.svelte';
  import Checkbox from 'src/components/inputs/Checkbox.svelte';
  import FormulaInput from 'src/components/inputs/FormulaInput.svelte';
  import TextInput from 'src/components/inputs/TextInput.svelte';
  import { settings } from 'src/settings/settings.svelte';
  import { getItemSheetContext } from 'src/sheets/sheet-context.svelte';
  import { recoveryRowKeys } from 'src/utils/field-draft.js';

  let context = $derived(getItemSheetContext());

  let appId = $derived(context.document.id);

  const localize = FoundryAdapter.localize;

  async function saveRecovery(write: () => Promise<boolean | null>) {
    try {
      const result = await write();
      if (result === null) return false; // User cancelled the recharge conversion.
      if (result) return true;
    } catch (error) {
      console.error(error);
    }
    ui.notifications.error(localize('FE.Sheet.InputSaveFailed'));
    return false;
  }

  const pendingSelections = new WeakMap<HTMLSelectElement, Promise<boolean>>();
  async function selectRecovery(event: Event, row: string | undefined, prop: 'period' | 'type' | 'formula') {
    event.stopPropagation();
    if (!row) return;
    const select = event.currentTarget as HTMLSelectElement;
    const item = context.item;
    const value = select.value;
    const result = saveRecovery(() => context.sheet.updateRecovery(row, prop, value));
    pendingSelections.set(select, result);
    const saved = await result;
    if (pendingSelections.get(select) !== result) return;
    pendingSelections.delete(select);
    if (saved || !select.isConnected || select.value !== value) return;
    const index = recoveryRowKeys(item).indexOf(row);
    const current = item.system.uses.recovery[index];
    if (current) select.value = current[prop] ?? '';
  }

  // Moving an input can fire change before the DOM reflects the new order.
  // Don't commit a partial formula from a stale row or replay the event.
  function guardRecoveryChange(event: Event, row: string | undefined) {
    const input = event.target as HTMLElement;
    if (input.tagName !== 'INPUT') return;
    const index = input.closest('[data-index]')?.getAttribute('data-index');
    if (row && index != null && recoveryRowKeys(context.item)[Number(index)] === row) return;
    event.stopPropagation();
    ui.notifications.warn(localize('FE.Sheet.RecoveryChanged'));
  }
</script>

<h3 class="form-header">{localize('DND5E.Usage')}</h3>

<!-- Uses -->
<div class="form-group split-group">
  <label for="{appId}-uses-spent">{localize('DND5E.LimitedUses')}</label>
  <div class="form-fields">
    <!-- Spent  -->
    <div class="form-group label-top">
      <label for="{appId}-uses-spent">{localize('DND5E.Spent')}</label>
      <NumberInput
        id="{appId}-uses-spent"
        document={context.item}
        field="system.uses.spent"
        value={context.source.uses.spent}
        disabled={!context.editable}
      />
    </div>

    <!-- Max -->
    <div class="form-group label-top">
      <label for="{appId}-uses-max">{localize('DND5E.Max')}</label>
      <TextInput
        id="{appId}-uses-max"
        document={context.item}
        field="system.uses.max"
        value={context.source.uses.max}
        disabled={!context.editable}
      />
    </div>
  </div>
</div>

<!-- Auto-Destroy -->
{#if context.system.schema.fields.uses?.fields?.autoDestroy}
  <div class="form-group">
    <label for="{appId}-uses-autoDestroy"
      >{localize('DND5E.CONSUMABLE.FIELDS.uses.autoDestroy.label')}</label
    >
    <Checkbox
      id="{appId}-uses-autoDestroy"
      document={context.item}
      field="system.uses.autoDestroy"
      checked={context.source.uses.autoDestroy}
      disabled={!context.editable}
    />
    <p class="hint">
      {localize('DND5E.CONSUMABLE.FIELDS.uses.autoDestroy.hint')}
    </p>
  </div>
{/if}

{#if context.item.hasLimitedUses}
  <h3 class="form-header">
    <span>
      {localize('DND5E.Recovery')}
    </span>
    {#if context.editable}
      <button
        type="button"
        class="inline-icon-button create-recovery-button"
        data-tooltip="DND5E.USES.Recovery.Action.Create"
        aria-label={localize('DND5E.USES.Recovery.Action.Create')}
        onclick={() => saveRecovery(() => context.sheet.addRecovery())}
        tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
      >
        <i class="fas fa-plus"></i>
      </button>
    {/if}
  </h3>

  {#each context.usesRecovery as recovery, index (recovery.rowKey)}
    <div class="form-group split-group full-width card" data-index={index}>
      <div class="form-fields">
        <!-- Period -->
        <div class="form-group label-top">
          <label for="{appId}-uses-recovery-{index}-period">
            {localize('DND5E.USES.FIELDS.uses.recovery.FIELDS.period.label')}
          </label>
          <select
            id="{appId}-uses-recovery-{index}-period"
            data-tidy-field="system.uses.recovery.{index}.period"
            value={recovery.data.period}
            onchange={(ev) => selectRecovery(ev, recovery.rowKey, 'period')}
            disabled={!context.editable}
          >
            <SelectOptions
              data={context.recoveryPeriods}
              labelProp="label"
              valueProp="value"
            />
          </select>
        </div>

        <!-- Type -->
        {#if recovery.data.period !== 'recharge'}
          <div class="form-group label-top">
            <label for="{appId}-uses-recovery-{index}-type">
              {localize('DND5E.USES.FIELDS.uses.recovery.FIELDS.type.label')}
            </label>
            <select
              id="{appId}-uses-recovery-{index}-type"
              data-tidy-field="system.uses.recovery.{index}.type"
              value={recovery.data.type}
              onchange={(ev) => selectRecovery(ev, recovery.rowKey, 'type')}
              disabled={!context.editable}
            >
              <SelectOptions
                data={context.recoveryTypes}
                labelProp="label"
                valueProp="value"
              />
            </select>
          </div>
        {/if}

        <!-- Formula -->
        {#if recovery.data.type === 'formula' || recovery.formulaOptions}
          <div class="form-group label-top" onchangecapture={(ev) => guardRecoveryChange(ev, recovery.rowKey)}>
            <label for="{appId}-uses-recovery-{index}-formula">
              {localize('DND5E.USES.FIELDS.uses.recovery.FIELDS.formula.label')}
            </label>
            {#if recovery.formulaOptions}
              <select
                id="{appId}-uses-recovery-{index}-formula"
                data-tidy-field="system.uses.recovery.{index}.formula"
                onchange={(ev) => selectRecovery(ev, recovery.rowKey, 'formula')}
                value={recovery.data.formula}
                disabled={!context.editable}
              >
                <SelectOptions
                  data={recovery.formulaOptions}
                  labelProp="label"
                  valueProp="value"
                />
              </select>
            {:else if recovery.data.type === 'formula'}
              <FormulaInput
                id="{appId}-uses-recovery-{index}-formula"
                document={context.item}
                field="system.uses.recovery.{index}.formula"
                draftKey={recovery.rowKey}
                onSave={async (v) => !!recovery.rowKey && !!(await context.sheet.updateRecovery(recovery.rowKey, 'formula', v))}
                disabled={!context.editable}
                value={recovery.data.formula ?? ''}
              />
            {/if}
          </div>
        {/if}

        {#if context.editable}
          <button
            type="button"
            class="inline-icon-button align-self-stretch"
            data-action="deleteRecovery"
            title={localize('DND5E.USES.Recovery.Action.Delete')}
            aria-label={localize('DND5E.USES.Recovery.Action.Delete')}
            onclick={() => saveRecovery(async () => !!recovery.rowKey && context.sheet.deleteRecovery(recovery.rowKey))}
            tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
          >
            <i class="fas fa-minus"></i>
          </button>
        {/if}
      </div>
    </div>
  {:else}
    <div class="empty">{localize('DND5E.USES.Recovery.Never')}</div>
  {/each}
{/if}
