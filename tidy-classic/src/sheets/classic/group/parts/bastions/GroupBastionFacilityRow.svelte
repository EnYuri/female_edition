<script lang="ts">
  import TidyTableCell from 'src/components/table/TidyTableCell.svelte';
  import InlineSvg from 'src/components/utility/InlineSvg.svelte';
  import { calculateOccupancy } from 'src/features/facility/Bastion';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { getGroupSheetClassicContext } from 'src/sheets/sheet-context.svelte';
  import { EventHelper } from 'src/utils/events';
  import { settings } from 'src/settings/settings.svelte';
  import type {
    ChosenFacilityContext,
  } from 'src/types/types';
  import type { GroupMemberBastionContext } from 'src/types/group.types';
  import GroupBastionOccupancy from './GroupBastionOccupancy.svelte';
  import GroupBastionProgress from './GroupBastionProgress.svelte';

  interface Props {
    member: GroupMemberBastionContext;
    chosen: ChosenFacilityContext;
  }

  let { member, chosen }: Props = $props();

  const localize = FoundryAdapter.localize;

  let context = $derived(getGroupSheetClassicContext());

  let memberUuid = $derived(member.actor.uuid);

  // Disabled facilities show the repair icon like on character sheets
  let img = $derived(
    !chosen.disabled
      ? chosen.img
      : CONFIG.DND5E.facilities.orders.repair.icon,
  );

  const basicSvgFilePathRegex = /\.svg$/i;

  function isSvg(iconPath: string) {
    return basicSvgFilePathRegex.test(iconPath?.trim());
  }

  function useFacility(ev: MouseEvent) {
    if (!context.editable) {
      return;
    }

    context.actor.sheet.useMemberFacility(member.actor, chosen.id, ev);
  }

  let hirelingsOccupancy = $derived(calculateOccupancy([chosen], 'hirelings'));
  let defendersOccupancy = $derived(calculateOccupancy([chosen], 'defenders'));
</script>

<TidyTableCell primary={true} class="text-cell facility-label">
  <button
    type="button"
    class="inline-transparent-button facility-use-button"
    onmousedown={(ev) => FoundryAdapter.editOnMiddleClick(ev, chosen.facility)}
    onclick={useFacility}
    tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
  >
    <span data-info-card="item" data-info-card-entity-uuid={chosen.facility.uuid}>
      {#if isSvg(img)}
        <InlineSvg class="facility-image" svgUrl={img} />
      {:else}
        <img class="facility-image" src={img} alt="" />
      {/if}
    </span>
    <span class="facility-name">
      <span class="truncate" title={chosen.name}>{chosen.name}</span>
      <span class="subtitle truncate">{@html chosen.subtitle}</span>
    </span>
  </button>
</TidyTableCell>

<TidyTableCell class="bastion-facility-progress">
  <GroupBastionProgress
    disabled={chosen.disabled}
    progress={chosen.progress}
    craft={chosen.craft}
    {memberUuid}
    facilityId={chosen.id}
  />
</TidyTableCell>

<TidyTableCell
  class="bastion-facility-occupancy"
  title={localize('DND5E.FACILITY.FIELDS.hirelings.max.label')}
>
  <GroupBastionOccupancy
    occupancy={hirelingsOccupancy}
    {memberUuid}
    facilityId={chosen.id}
  />
</TidyTableCell>

<TidyTableCell
  class="bastion-facility-occupancy"
  title={localize('DND5E.FACILITY.FIELDS.defenders.max.label')}
>
  <GroupBastionOccupancy
    occupancy={defendersOccupancy}
    {memberUuid}
    facilityId={chosen.id}
  />
</TidyTableCell>

<TidyTableCell class="bastion-facility-actions">
  <button
    type="button"
    aria-haspopup="menu"
    aria-label={chosen.name}
    class="inline-icon-button"
    onclick={(ev) =>
      EventHelper.triggerContextMenu(ev, '[data-context-menu]')}
    tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
  >
    <i class="fas fa-ellipsis-vertical"></i>
  </button>
</TidyTableCell>

<style lang="less">
  .facility-use-button {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.375rem;
    text-align: left;
    font: inherit;

    [data-info-card] {
      display: flex;
      flex: none;
    }
  }

  .facility-name {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1rem;

    .subtitle {
      color: var(--t5e-secondary-color);
    }
  }
</style>
