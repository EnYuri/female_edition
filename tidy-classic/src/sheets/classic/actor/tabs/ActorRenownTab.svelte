<script lang="ts">
  import ItemDeleteControl from 'src/components/item-list/controls/ItemDeleteControl.svelte';
  import ItemTable from 'src/components/item-list/v1/ItemTable.svelte';
  import ItemTableCell from 'src/components/item-list/v1/ItemTableCell.svelte';
  import ItemTableColumn from 'src/components/item-list/v1/ItemTableColumn.svelte';
  import ItemTableHeaderRow from 'src/components/item-list/v1/ItemTableHeaderRow.svelte';
  import ItemTableRow from 'src/components/item-list/v1/ItemTableRow.svelte';
  import { prepareRenownSections } from 'src/features/renown';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { getSheetContext } from 'src/sheets/sheet-context.svelte';
  import type { GroupSheetClassicContext } from 'src/types/group.types';
  import type { CharacterSheetContext } from 'src/types/types';

  const context = $derived(getSheetContext<CharacterSheetContext | GroupSheetClassicContext>());
  const sections = $derived(prepareRenownSections(context.items));
  const editable = $derived(context.editable && context.unlocked);
  const localize = FoundryAdapter.localize;
  const score = new Intl.NumberFormat(game.i18n.lang, { signDisplay: 'exceptZero' });

  async function addRenown() {
    if (!editable) return;
    const items = await FoundryAdapter.createItem({ type: 'renown' }, context.actor);
    items?.[0]?.sheet.render({ force: true, renderContext: 'createItem' });
  }
</script>

<div class="scroll-container flex-column small-gap">
  {#each sections as section (section.faction)}
    <ItemTable key={'renown-' + section.faction}>
      {#snippet header()}
        <ItemTableHeaderRow>
          <ItemTableColumn primary={true}><span class="faction-name">{section.label}</span></ItemTableColumn>
          <ItemTableColumn baseWidth="3rem">{section.faction ? score.format(section.total) : ''}</ItemTableColumn>
          {#if editable}<ItemTableColumn baseWidth="1.5rem" />{/if}
        </ItemTableHeaderRow>
      {/snippet}
      {#snippet body()}
        {#each section.entries as { item, value } (item.id)}
          <ItemTableRow {item}>
            <ItemTableCell primary={true}>
              <button type="button" class="transparent-button renown-name" title={item.name}
                onclick={() => item.sheet.render({ force: true, mode: editable ? item.sheet.constructor.MODES?.EDIT : undefined })}>
                <span class="truncate">{item.name}</span>
              </button>
            </ItemTableCell>
            <ItemTableCell baseWidth="3rem">{section.faction ? score.format(value) : ''}</ItemTableCell>
            {#if editable}
              <ItemTableCell baseWidth="1.5rem"><ItemDeleteControl {item} /></ItemTableCell>
            {/if}
          </ItemTableRow>
        {/each}
      {/snippet}
    </ItemTable>
  {:else}
    <p class="renown-empty-note">{localize('TIDY5E.ClassicRenownEmpty')}</p>
  {/each}
  {#if editable}
    <button type="button" class="item-list-footer-button" onclick={addRenown}>
      <i class="fas fa-plus-circle" aria-hidden="true"></i>
      {localize('DND5E.Add')}
    </button>
  {/if}
</div>

<style>
  .faction-name {
    overflow-wrap: anywhere;
  }
</style>
