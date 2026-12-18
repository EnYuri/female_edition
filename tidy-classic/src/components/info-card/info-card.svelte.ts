import type { Component, ComponentProps } from 'svelte';
import { warn } from 'src/utils/logging';
import { clamp } from 'src/utils/numbers';
import { FoundryAdapter } from 'src/foundry/foundry-adapter';

export type InfoCardState<T extends Component<any>> = {
  component: T;
  props: ComponentProps<T>;
  title: string;
};

type InfoCardWatcherArgs = {
  hoverOn: (event: MouseEvent, target: HTMLElement) => void;
  hoverOff: (event: MouseEvent) => void;
  dragStart: (event: DragEvent, isWatchedElement: boolean) => void;
  inspectKeyUp: (event: KeyboardEvent) => void;
  inspectKey: string;
  selector: string;
};

const cardWidthRem: number = 17.5;
const cardHeightRem: number = 28.75;

export type InfoCardDimensions = {
  widthRem: string;
  heightRem: string;
  rootFontSize: number;
  cardWidthAbsolute: number;
  cardHeightAbsolute: number;
  widthPx: string;
  heightPx: string;
};

export function getInfoCardDimensions(): InfoCardDimensions {
  const rootFontSize = getRootFontSizePx();

  return {
    widthRem: `${cardWidthRem}rem`,
    heightRem: `${cardHeightRem}rem`,
    rootFontSize: rootFontSize,
    cardWidthAbsolute: cardWidthRem * rootFontSize,
    cardHeightAbsolute: cardHeightRem * rootFontSize,
    widthPx: `${cardWidthRem * rootFontSize}px`,
    heightPx: `${cardHeightRem * rootFontSize}px`,
  };
}

type FloatingPositionParams = {
  event: MouseEvent;
  dimensions: InfoCardDimensions;
  card: HTMLElement;
};

type StaticCardPositionParams = {
  dimensions: InfoCardDimensions;
  sheetEl: HTMLElement;
};

const mouseCursorCardGapRem = 1.5;

export function getStaticCardPosition({
  sheetEl,
  dimensions,
}: StaticCardPositionParams): 'left' | 'right' {
  return sheetEl.offsetLeft >
    dimensions.cardWidthAbsolute +
      mouseCursorCardGapRem * dimensions.rootFontSize
    ? 'left'
    : 'right';
}

export function getInfoCardFloatingPosition({ event, dimensions, card }: FloatingPositionParams) {
  const parent = card.offsetParent as HTMLElement | null;
  if (!parent?.offsetWidth) return;
  const bounds = parent.getBoundingClientRect();
  const scale = bounds.width / parent.offsetWidth;
  if (!scale) return;
  const viewport = card.ownerDocument.defaultView!;
  const { clientX: x, clientY: y } = event;
  const gap = dimensions.rootFontSize * mouseCursorCardGapRem * scale;
  const width = card.offsetWidth * scale;
  const height = card.offsetHeight * scale;
  const roomOnRight = viewport.innerWidth - x;
  const left = roomOnRight >= width + gap || roomOnRight >= x
    ? x + gap
    : x - gap - width;
  const margin = Math.min(gap, Math.max(0, (viewport.innerHeight - height) / 2));
  const top = clamp(y - height / 2, margin, Math.max(margin, viewport.innerHeight - height - margin));

  // The mouse and viewport bounds are in screen pixels. CSS offsets start at
  // the containing block's padding edge, before Foundry scales the sheet.
  return {
    left: `${(left - bounds.left) / scale - parent.clientLeft + parent.scrollLeft}px`,
    top: `${(top - bounds.top) / scale - parent.clientTop + parent.scrollTop}px`,
  };
}

function getRootFontSizePx(): number {
  return document.documentElement.style.fontSize !== ''
    ? parseFloat(document.documentElement.style.fontSize)
    : parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/**
 * Monitors the sheet for hover events of interest and triggers a callback for hovering on and off.
 * This is designed to work in concert with the Info Card to determine what content to show, if any.
 * @param node the info card
 * @param args parameters for wiring up info card hover watch behavior
 */
export function infoCardEventWatcher(
  node: HTMLElement,
  args: InfoCardWatcherArgs
) {
  $effect(() => {
    const sheetNode = node.closest<HTMLElement>(`.fe-tidy-sheet`);

    if (!sheetNode) {
      warn('Unable to wire up info card watcher. Sheet element not found.');
      return;
    }

    const controller = new AbortController();

    // Closing a dialog or removing a row can fire mouseover under a stationary
    // pointer. Only prepare a card after movement, once per row. In particular
    // don't build chat data for the item beneath a delete confirmation.
    let current: HTMLElement | null = null;
    let pending = false;

    sheetNode?.addEventListener(
      'mouseover',
      (ev) => {
        const el = ev.target as HTMLElement;
        const target = el.closest('button.item-list-button')
          ? null
          : el.closest<HTMLElement>(args.selector);
        if (target === current) return;
        current = target;
        pending = !!target;
        args.hoverOff(ev);
      },
      { passive: true, signal: controller.signal }
    );

    sheetNode.addEventListener(
      'mousemove',
      (ev) => {
        if (!pending || !current) return;
        pending = false;
        args.hoverOn(ev, current);
      },
      { passive: true, signal: controller.signal }
    );

    sheetNode?.addEventListener(
      'mouseleave',
      (ev) => {
        current = null;
        pending = false;
        args.hoverOff(ev);
      },
      { passive: true, signal: controller.signal }
    );

    sheetNode?.addEventListener(
      'dragstart',
      (ev) => {
        pending = false;
        if (ev.target === null) {
          return;
        }

        const target = (ev.target as HTMLElement | undefined)?.closest?.(
          args.selector
        );

        args.dragStart(ev, !!target);
      },
      { signal: controller.signal }
    );

    document?.addEventListener(
      'keyup',
      (ev) => {
        if (ev.key.toUpperCase() === args.inspectKey.toUpperCase()) {
          args.inspectKeyUp(ev);
        }
      },
      { passive: true, signal: controller.signal }
    );

    return () => {
      controller.abort();
    };
  });
}
