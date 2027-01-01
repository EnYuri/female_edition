// Active modules can omit a setting on some versions or clients. Foundry
// throws on a missing key. Never register a replacement on another module's behalf.
export function readOptionalSetting(namespace, key) {
  if (!game.settings?.settings?.has(`${namespace}.${key}`)) return undefined;
  try {
    return game.settings.get(namespace, key);
  } catch (error) {
    console.warn(`female_edition | Classic could not read ${namespace}.${key}`, error);
    return undefined;
  }
}
