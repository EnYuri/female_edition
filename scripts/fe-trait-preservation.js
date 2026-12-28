// TraitsConfig rebuilds the entire value array from checked fields on each
// change. DamagesConfig inherits the same render hook and submission logic.
export function fePreserveUnlistedTraits(traits, ids, configKey) {
  const bound = new WeakSet();
  Hooks.on("renderTraitsConfig", app => {
    const trait = app.options.trait;
    if (!traits.includes(trait) || !app.form) return;
    const form = app.form;

    function missingFields() {
      const saved = app.document._source.system?.traits?.[trait]?.value;
      if (!Array.isArray(saved)) return [];
      return ids.filter(id => saved.includes(id) && !CONFIG.DND5E[configKey]?.[id])
        .map(id => `system.traits.${trait}.value.${id}`)
        .filter(name => !form.elements.namedItem(name));
    }

    // v14 FormDataExtended dispatches formdata after reading all inputs.
    // Read the current document here: another edit can precede the next render.
    if (game.release?.generation >= 14) {
      if (bound.has(form)) return;
      bound.add(form);
      form.addEventListener("formdata", event => {
        if (event.target !== form || !event.formData.object) return;
        for (const name of missingFields()) {
          if (!event.formData.has(name)) event.formData.set(name, true);
        }
      });
      return;
    }

    // Retain regular fields on v13 without depending on a formdata event.
    function refresh() {
      for (const input of form.querySelectorAll("input[data-fe-preserved-trait]")) input.remove();
      for (const name of missingFields()) {
        const input = form.ownerDocument.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.dataset.fePreservedTrait = "";
        input.dataset.dtype = "Boolean";
        input.value = "true";
        form.append(input);
      }
    }
    refresh();
    if (!bound.has(form)) {
      bound.add(form);
      form.addEventListener("change", refresh, true);
      form.addEventListener("submit", refresh, true);
    }
  });
}
