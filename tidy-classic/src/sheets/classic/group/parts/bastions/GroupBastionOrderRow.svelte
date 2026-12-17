<script lang="ts">
  import Dnd5eIcon from 'src/components/icon/Dnd5eIcon.svelte';
  import TidyTableCell from 'src/components/table/TidyTableCell.svelte';
  import { getTidyFacilityIcon } from 'src/features/facility/facility';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { EventHelper } from 'src/utils/events';
  import { settings } from 'src/settings/settings.svelte';
  import type { GroupBastionOrderContext } from 'src/types/group.types';
  import GroupBastionProgress from './GroupBastionProgress.svelte';

  interface Props {
    order: GroupBastionOrderContext;
  }

  let { order }: Props = $props();

  let icon = $derived(getTidyFacilityIcon(order.key));
</script>

<TidyTableCell primary={true} class="text-cell bastion-order-label">
  <span class="bastion-order truncate" title={order.label}>
    {#if icon?.type === 'fa-icon-class'}
      <i class={icon.className}></i>
    {:else if icon?.type === 'dnd5e-icon'}
      <Dnd5eIcon src={icon.src}></Dnd5eIcon>
    {/if}
    <!-- Order labels already localized by the system -->
    <span class="truncate">{order.label}</span>
  </span>
</TidyTableCell>

<TidyTableCell class="bastion-order-member" title={order.member.name}>
  <span class="truncate">{order.member.name}</span>
</TidyTableCell>

<TidyTableCell class="bastion-order-facility" title={order.facilityName}>
  <button
    type="button"
    class="inline-transparent-button truncate"
    onclick={() => order.facility.sheet.render(true)}
    tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
    data-info-card={'item'}
    data-info-card-entity-uuid={order.facility.uuid}
  >
    {order.facilityName}
  </button>
</TidyTableCell>

<TidyTableCell class="bastion-order-progress">
  <GroupBastionProgress
    disabled={order.facility.system.disabled}
    progress={order.progress}
    craft={order.craft}
    memberUuid={order.member.uuid}
    facilityId={order.facility.id}
  />
</TidyTableCell>

<TidyTableCell class="bastion-order-cost">
  {#if order.cost !== null}
    <span title={order.key === 'craft' ? FoundryAdapter.localize('TIDY5E.ClassicCraftEstimate') : undefined}>
      {FoundryAdapter.formatNumber(order.cost)}
    </span>
  {:else}
    <span class="text-body-tertiary">&mdash;</span>
  {/if}
</TidyTableCell>

<TidyTableCell class="bastion-order-actions">
  <button
    type="button"
    aria-haspopup="menu"
    aria-label={order.facilityName}
    class="inline-icon-button"
    onclick={(ev) =>
      EventHelper.triggerContextMenu(ev, '[data-context-menu]')}
    tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
  >
    <i class="fas fa-ellipsis-vertical"></i>
  </button>
</TidyTableCell>

<style>
  .bastion-order {
    display: inline-flex;
    gap: 0.25rem;
    align-items: center;
  }
</style>
