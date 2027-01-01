import type { Tidy5eSheetsApi } from 'src/api/Tidy5eSheetsApi';
import type { ModuleIntegrationBase } from 'src/integration/integration-classes';
import DrakkenheimCoreContaminationTab from './DrakkenheimCoreContaminationTab.svelte';
import { FoundryAdapter } from 'src/foundry/foundry-adapter';
import { contaminationTabVersion, DRAKKENHEIM_CORE_CONSTANTS } from './DrakkenheimCoreConstants';

export class DrakkenheimCoreModuleIntegration implements ModuleIntegrationBase {
  get moduleId(): string {
    return DRAKKENHEIM_CORE_CONSTANTS.MODULE_ID;
  }

  init(api: Tidy5eSheetsApi): void {
    const version = contaminationTabVersion(this.moduleId);
    if (!version) return;

    import('./DrakkenheimContaminationTabClassic.less');

    const contaminationTab = new api.models.SvelteTab({
      title: () => FoundryAdapter.localize('DRAKKENHEIM.CONTAMINATION.tab'),
      tabId: 'drakkenheim-contamination-tab',
      component: DrakkenheimCoreContaminationTab,
      getContext(context: Map<string, any>) {
        context ??= new Map<string, any>();
        context.set(DRAKKENHEIM_CORE_CONSTANTS.SVELTE_CONTEXT.VERSION, version);
        return context;
      },
      iconClass: 'fa-solid fa-meteor',
    });

    // Classic only: this fork registers no Quadrone sheets, so a Quadrone registration
    // would be inert here and duplicates what tidy5e-sheet 14 already does.
    api.registerCharacterTab(contaminationTab, { layout: ['classic'] });
    api.registerNpcTab(contaminationTab, { layout: ['classic'] });
  }
}
