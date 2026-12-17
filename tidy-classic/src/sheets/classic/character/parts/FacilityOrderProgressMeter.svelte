<script lang="ts">
  import Dnd5eIcon from 'src/components/icon/Dnd5eIcon.svelte';
  import { getTidyFacilityIcon } from 'src/features/facility/facility';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import type { ChosenFacilityContext } from 'src/types/types';

  interface Props {
    chosen: Pick<ChosenFacilityContext, 'progress' | 'craft' | 'disabled'>;
    showWhenDisabled?: boolean;
    tooltip?: string;
    showCraftName?: boolean;
    [key: string]: any;
  }

  let {
    chosen,
    showCraftName = true,
    showWhenDisabled = false,
    tooltip,
    ...rest
  }: Props = $props();

  let icon = $derived(getTidyFacilityIcon(chosen.progress.order));

  let orderLabel = $derived(
    CONFIG.DND5E.facilities.orders[chosen.progress.order]?.label ??
      chosen.progress.order,
  );

  const showProgress = $derived(!chosen.disabled || showWhenDisabled);
  const label = $derived(
    showProgress && chosen.craft && showCraftName
      ? FoundryAdapter.localize('TIDY5E.Facilities.Progress.OrderAndCraftLabel', {
          orderName: orderLabel,
          craftingItemName: chosen.craft.name,
        })
      : orderLabel,
  );
</script>

<div
  class="facility-progress-meter {rest.class ?? ''}"
  role="meter"
  aria-valuemin="0"
  aria-valuenow={chosen.progress.value}
  aria-label={label}
  data-tooltip={tooltip}
  aria-valuetext={chosen.progress.value?.toString()}
  aria-valuemax={chosen.progress.max}
  style="--bar-percentage: {chosen.progress.pct}%"
>
  <div class="label">
    <span class="order">
      {#if icon?.type === 'fa-icon-class'}
        <i class={icon.className}></i>
      {:else if icon?.type === 'dnd5e-icon'}
        <Dnd5eIcon src={icon.src}></Dnd5eIcon>
      {/if}
      <span class="progress-meter-label truncate" title={label}>{label}</span>
    </span>
    {#if showProgress}
      <span class="counter">
        <span class="value">{chosen.progress.value}</span> &sol;
        <span class="max">{chosen.progress.max}</span>
      </span>
    {/if}
  </div>
</div>
