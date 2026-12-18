// Foundry DragDrop.bind rewrites draggable and replaces both handlers on
// every target. Svelte keeps the surviving DOM nodes when an item is deleted.
// Track nodes, not item ids: a newly mounted row still needs its first bind.
const bindings = new WeakMap();

export function bindActorDragDrop(controller, root) {
  const { dragSelector, dropSelector } = controller;
  // Classic drops are on the frame itself. Other configurations may have
  // independent drop targets which change without any drag targets changing.
  if (!dragSelector || dropSelector || typeof controller.can !== 'function') {
    bindings.delete(controller);
    return controller.bind(root);
  }

  const drag = !!controller.can('dragstart', dragSelector);
  const drop = !!controller.can('drop', dropSelector);
  const previous = bindings.get(controller);
  const targets = root.querySelectorAll(dragSelector);
  if (previous?.root === root && previous.dragSelector === dragSelector &&
      previous.drag === drag && previous.drop === drop) {
    const expected = String(drag);
    const unchanged = Array.prototype.every.call(targets, target =>
      previous.nodes.has(target) && target.getAttribute('draggable') === expected);
    if (unchanged) return;
  }

  controller.bind(root);
  bindings.set(controller, { root, dragSelector, drag, drop, nodes: new WeakSet(targets) });
}
