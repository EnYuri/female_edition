<script lang="ts">
  import FacilityOrderProgressMeter from 'src/sheets/classic/character/parts/FacilityOrderProgressMeter.svelte';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { getGroupSheetClassicContext } from 'src/sheets/sheet-context.svelte';
  import type { Item5e } from 'src/types/item.types';

  interface Props {
    progress: {
      value: number;
      max: number;
      pct: number;
      order: string;
    };
    disabled: boolean;
    craft?: Item5e | null;
    /** Present when the row can identify a member-owned facility. */
    memberUuid?: string;
    facilityId?: string;
  }

  let { progress, disabled, craft = null, memberUuid, facilityId }: Props = $props();

  let context = $derived(getGroupSheetClassicContext());

  const localize = FoundryAdapter.localize;

  // Nudging an order along is a GM correction, so it stays out of the way
  // until the sheet is unlocked. Facilities without an order have nothing to
  // step. The sheet re-checks all of this before it writes.
  let canAdjustProgress = $derived(
    FoundryAdapter.userIsGm() &&
      context.unlocked &&
      !disabled &&
      progress.max > 0 &&
      !!memberUuid &&
      !!facilityId,
  );

  function adjust(toAdjust: number) {
    context.actor.sheet.adjustMemberFacilityProgress({
      memberUuid,
      facilityId,
      toAdjust,
    });
  }

  function editCraftingItem() {
    craft?.sheet.render(true);
  }
</script>

{#snippet meter()}
  <FacilityOrderProgressMeter
    chosen={{ progress, craft, disabled }}
    showWhenDisabled
    tooltip={localize('DND5E.TimeDay')}
  />
{/snippet}

{#if progress.order}
  <div class="craft-and-meter">
    {#if craft}
      <button
        type="button"
        class="inline-transparent-button"
        onclick={editCraftingItem}
        data-info-card={'item'}
        data-info-card-entity-uuid={craft.uuid}
      >
        <img
          class="crafting-item"
          data-uuid={craft.uuid}
          src={craft.img}
          alt={craft.name}
        />
      </button>
    {/if}

    {#if canAdjustProgress}
      <div class="facility-progress-adjust">
        <button
          type="button"
          class="command decrementer inline-transparent-button"
          disabled={progress.value <= 0}
          onclick={() => adjust(-1)}
          aria-label="{localize('DND5E.FACILITY.Progress')} −1"
        >
          <i class="fa-solid fa-minus"></i>
        </button>

        {@render meter()}

        <button
          type="button"
          class="command incrementer inline-transparent-button"
          disabled={progress.value >= progress.max}
          onclick={() => adjust(1)}
          aria-label="{localize('DND5E.FACILITY.Progress')} +1"
        >
          <i class="fa-solid fa-plus"></i>
        </button>
      </div>
    {:else}
      {@render meter()}
    {/if}
  </div>
{/if}

<style lang="less">
  .craft-and-meter {
    display: flex;
    gap: 0.125rem;
    align-items: center;
    flex: 1;
    min-width: 0;

    :global(.facility-progress-meter) {
      flex: 1;
    }

    .crafting-item {
      --img-size: 1.5rem;
      width: var(--img-size);
      height: var(--img-size);
      margin-inline-end: 0.125rem;
      border-radius: 0.1875rem;
    }

    .facility-progress-adjust {
      display: flex;
      min-width: 0;
      align-items: center;
      gap: 0.125rem;
      flex: 1;

      .command {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0.25rem;
        color: var(--t5e-tertiary-color);
        transition: color 0.3s ease;

        &:hover {
          color: var(--t5e-primary-font-color);
        }

        &:disabled {
          opacity: 0.4;
          pointer-events: none;
        }
      }
    }
  }
</style>
