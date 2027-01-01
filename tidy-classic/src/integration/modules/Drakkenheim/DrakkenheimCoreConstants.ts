import { readOptionalSetting } from '../../optional-settings.js';

export const DRAKKENHEIM_CORE_CONSTANTS = {
  MODULE_ID: 'drakkenheim-core',
  SEBASTIAN_CROWE_MODULE_ID: 'drakkenheim-scgd',
  MONSTERS_OF_DRAKKENHEIM_MODULE_ID: 'drakkenheim-monsters',
  SETTING_VERSION: 'VERSION',
  SETTING_DISABLE_TAB: 'DISABLE_TAB',
  CONTAMINATION_LEVEL_FLAG_PROP: `flags.drakkenheim.contamination`,
  VERSION_MODERN: 'modern',
  VERSION_LEGACY: 'legacy',
  SVELTE_CONTEXT: {
    VERSION: 'drakkenheimVersion'
  }
} as const;

// All three providers implement the same optional tab. A partial installation
// cannot provide its localized level descriptions without the version setting.
export function contaminationTabVersion(moduleId: string) {
  const keys = DRAKKENHEIM_CORE_CONSTANTS;
  if (readOptionalSetting(moduleId, keys.SETTING_DISABLE_TAB) !== false) return;
  const version = readOptionalSetting(moduleId, keys.SETTING_VERSION);
  if (typeof version === 'string' && version) return version;
}
