/** Keep Foundry's legacy image migration out of ProseMirror's live DOM reads. */
export function feProtectProseMirrorInput() {
  if (game.release?.generation !== 14) return;
  const pm = foundry.prosemirror;
  const parser = pm?.dom?.parser;
  const corePrototype = pm?.DOMParser?.prototype;
  if (!parser || !corePrototype || parser.parse !== corePrototype.parse) return;
  const modelParse = Object.getPrototypeOf(corePrototype)?.parse;
  if (typeof modelParse !== "function" || modelParse === parser.parse) return;

  // v14.371 hoists every <p> image, including Chrome's caret separator between
  // hard breaks. Skip the workaround on builds that leave that separator alone.
  const probe = document.createElement("div");
  probe.innerHTML = '<p><br><img class="ProseMirror-separator" alt=""><br></p>';
  const separator = probe.querySelector("img");
  parser.parse(probe);
  if (separator.parentNode !== probe) return;

  const coreParse = parser.parse;
  parser.parse = function(dom, options) {
    // The view has already measured child offsets and mapped the selection.
    // Reparenting any of those nodes now can turn one typed letter into a deletion.
    if (options?.topNode && typeof options.ruleFromNode === "function" && dom.closest?.(".ProseMirror")) {
      return modelParse.call(this, dom, options);
    }
    return coreParse.call(this, dom, options);
  };
}
