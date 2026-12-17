export class Tooltip {
  static show(target: HTMLElement, markup: string, theme: string) {
    // Core mounts the tooltip outside the sheet. Carry the source layout with it
    // and keep official Tidy's Quadrone selectors off Classic summaries.
    const sheet = target.closest('.fe-tidy-sheet.classic');
    const layout = sheet ? 'classic' : 'quadrone';
    const legacy = !sheet || sheet.classList.contains('tidy5e-sheet');
    game.tooltip.activate(target, {
      html: markup,
      cssClass: `fe-tidy-sheet ${legacy ? 'tidy5e-sheet ' : ''}application ${layout} tooltip themed theme-${theme}`,
    });
  }
  static hide() {
    game.tooltip.deactivate();
  }
}
