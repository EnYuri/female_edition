<script lang="ts">
  import TidyTable from 'src/components/table/TidyTable.svelte';
  import TidyTableHeaderRow from 'src/components/table/TidyTableHeaderRow.svelte';
  import TidyTableHeaderCell from 'src/components/table/TidyTableHeaderCell.svelte';
  import TidyTableRow from 'src/components/table/TidyTableRow.svelte';
  import { CONSTANTS } from 'src/constants';
  import { FoundryAdapter } from 'src/foundry/foundry-adapter';
  import { getGroupSheetClassicContext } from 'src/sheets/sheet-context.svelte';
  import { getSearchResultsContext } from 'src/features/search/search.svelte';
  import { isNil } from 'src/utils/data';
  import { settings } from 'src/settings/settings.svelte';
  import { EventHelper } from 'src/utils/events';
  import type { GroupMemberBastionContext } from 'src/types/group.types';
  import GroupBastionFacilityRow from './GroupBastionFacilityRow.svelte';
  import GroupBastionOccupancy from './GroupBastionOccupancy.svelte';

  interface Props {
    member: GroupMemberBastionContext;
  }

  let { member }: Props = $props();

  const localize = FoundryAdapter.localize;

  let context = $derived(getGroupSheetClassicContext());

  const searchResults = getSearchResultsContext();

  let actor = $derived(member.actor);

  const facilityColumns = [
    { name: 'Facility', width: 'minmax(0, 1fr)' },
    { name: 'Progress', width: 'minmax(12rem, 40%)' },
    { name: 'Hirelings', width: '4rem' },
    { name: 'Defenders', width: '4rem' },
    { name: 'Controls', width: '1.5rem' },
  ];

  let memberTitle = $derived(
    isNil(member.name, '') ? actor.name : `${actor.name} — ${member.name}`,
  );

  /** Special facilities first, mirroring the character sheet's bastion tab. */
  let facilities = $derived([
    ...member.facilities.special.chosen,
    ...member.facilities.basic.chosen,
  ]);

  let visibleFacilityCount = $derived(
    facilities.filter((chosen) => searchResults.show(chosen.facility.uuid))
      .length,
  );

  let subtitleParts = $derived(
    [
      `${member.facilities.special.value}/${member.facilities.special.max} ${localize(
        'DND5E.FACILITY.Types.Special.Label.other',
      )}`,
      `${member.facilities.basic.value} ${localize(
        'DND5E.FACILITY.Types.Basic.Label.other',
      )}`,
      localize('DND5E.LevelNumber', { level: member.level }),
    ].filter((part) => !!part),
  );
</script>

<TidyTable
  key={actor.uuid}
  class="bastion-member-section"
  gridTemplateColumns={facilityColumns}
  expandedOverride={searchResults.isSearching ? visibleFacilityCount > 0 : undefined}
>
  {#snippet header()}
    <TidyTableHeaderRow>
      <TidyTableHeaderCell primary={true} class="member-heading">
        <div
          class="bastion-member-header flex-row small-gap align-items-center"
          data-member-uuid={actor.uuid}
          data-context-menu={CONSTANTS.CONTEXT_MENU_TYPE_GROUP_BASTION_MEMBER}
        >
          <img class="member-portrait" src={actor.img} alt={actor.name} />
          <div class="flex-column no-gap flex-1 min-width-0">
            <button
              type="button"
              class="inline-transparent-button highlight-on-hover member-name"
              title={memberTitle}
              onclick={() => context.actor.sheet.viewBastionMember(actor)}
              tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
            >
              <span class="truncate">{memberTitle}</span>
            </button>
            <div class="member-subtitle truncate" title={subtitleParts.join(' • ')}>
              {subtitleParts.join(' • ')}
            </div>
          </div>
        </div>
      </TidyTableHeaderCell>

      <TidyTableHeaderCell
        title={localize('DND5E.FACILITY.FIELDS.hirelings.max.label')}
      >
        <i class="fas fa-user" aria-hidden="true"></i>
        <GroupBastionOccupancy
          occupancy={member.hirelings}
          memberUuid={actor.uuid}
        />
      </TidyTableHeaderCell>

      <TidyTableHeaderCell
        title={localize('DND5E.FACILITY.FIELDS.defenders.max.label')}
      >
        <i class="fas fa-shield" aria-hidden="true"></i>
        <GroupBastionOccupancy
          occupancy={member.defenders}
          memberUuid={actor.uuid}
        />
      </TidyTableHeaderCell>

      <TidyTableHeaderCell class="header-cell-actions">
        <button
          type="button"
          class="inline-icon-button"
          data-member-uuid={actor.uuid}
          data-context-menu={CONSTANTS.CONTEXT_MENU_TYPE_GROUP_BASTION_MEMBER}
          aria-haspopup="menu"
          aria-label={memberTitle}
          onclick={(ev) =>
            EventHelper.triggerContextMenu(ev, '[data-context-menu]')}
          tabindex={settings.value.useAccessibleKeyboardSupport ? 0 : -1}
        >
          <i class="fas fa-ellipsis-vertical"></i>
        </button>
      </TidyTableHeaderCell>
    </TidyTableHeaderRow>
  {/snippet}
  {#snippet body()}
    {#each facilities as chosen (chosen.id)}
      <TidyTableRow
        hidden={!searchResults.show(chosen.facility.uuid)}
        rowClass={[
          'bastion-facility-row',
          chosen.isSpecial ? CONSTANTS.FACILITY_TYPE_SPECIAL : CONSTANTS.FACILITY_TYPE_BASIC,
          chosen.disabled ? 'disabled' : '',
          chosen.building.built === false ? 'building' : '',
        ].join(' ')}
        rowAttributes={{
          'data-item-id': chosen.id,
          'data-facility-id': chosen.id,
          'data-member-uuid': actor.uuid,
          'data-context-menu': CONSTANTS.CONTEXT_MENU_TYPE_GROUP_BASTION_FACILITY,
        }}
      >
        <GroupBastionFacilityRow {member} {chosen} />
      </TidyTableRow>
    {:else}
      <div class="bastion-empty-note">
        {localize('TIDY5E.BASTION.Group.Facilities.Empty')}
      </div>
    {/each}
  {/snippet}
</TidyTable>

<style lang="less">
  .bastion-member-header {
    .member-portrait {
      --img-size: 2rem;
      width: var(--img-size);
      height: var(--img-size);
      border-radius: 0.1875rem;
      object-fit: cover;
      flex: none;
    }

    .member-name {
      justify-content: flex-start;
      font: inherit;
      line-height: 1rem;
    }

    .member-subtitle {
      line-height: 1rem;
      font-weight: 400;
      color: var(--t5e-secondary-color);
    }
  }
</style>
