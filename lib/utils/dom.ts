import type {Bounds, PositionOffsetControlPosition, MouseTouchEvent} from './types';

/* oxlint-disable no-console */
export const log =
  typeof process !== 'undefined' && process.env.DRAGGABLE_DEBUG
    ? console.log.bind(console)
    : (): void => {};

const int = (s: string): number => parseInt(s, 10);
export const isNum = (n: unknown): n is number => typeof n === 'number' && !Number.isNaN(n);

export type BoxInsets = {
  pl: number, pt: number,
  ml: number, mt: number, mr: number, mb: number,
  contentPadding?: {x: number, y: number},
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const HTML_NS = 'http://www.w3.org/1999/xhtml';

export const isNode = (t: unknown): t is Node => typeof (t as Node | null)?.nodeType === 'number';
const isElementIn = (t: unknown, ns: string): boolean =>
  isNode(t) && t.nodeType === 1 && (t as Element).namespaceURI === ns;
export const isSVGElement = (t: unknown): boolean => isElementIn(t, SVG_NS);
const isHTMLElement = (t: unknown): t is HTMLElement => isElementIn(t, HTML_NS);

export function matchesSelectorAndParentsTo(el: Node, selector: string, baseNode: Node): boolean {
  for (let node: Node | null = el; node; node = node.parentNode) {
    if (typeof (node as Element).matches === 'function' && (node as Element).matches(selector)) return true;
    if (node === baseNode) return false;
  }
  return false;
}

export function getTranslation(
  x: number,
  y: number,
  offset: PositionOffsetControlPosition | undefined,
  unit: string
): string {
  const base = `translate(${x}${unit},${y}${unit})`;
  if (!offset) return base;
  const ox = typeof offset.x === 'string' ? offset.x : `${offset.x}${unit}`;
  const oy = typeof offset.y === 'string' ? offset.y : `${offset.y}${unit}`;
  return `translate(${ox}, ${oy})${base}`;
}

export function hasChangedTouch(e: MouseTouchEvent, id: number): boolean {
  return Array.from(e.changedTouches ?? []).some((t) => t.identifier === id);
}

export function getTouch(e: MouseTouchEvent, id: number): {clientX: number, clientY: number} | undefined {
  for (const list of [e.targetTouches, e.changedTouches]) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
  }
}

export function resolveBoundNode(node: HTMLElement, bounds: string): HTMLElement {
  const boundNode = bounds === 'parent'
    ? node.parentNode
    : (node.getRootNode() as unknown as Element).querySelector(bounds);
  if (!isHTMLElement(boundNode)) {
    throw new Error(`Bounds selector "${bounds}" could not find an element.`);
  }
  return boundNode;
}

export function readBoxInsets(node: HTMLElement, boundNode: HTMLElement): BoxInsets {
  const win = node.ownerDocument.defaultView!;
  const ns = win.getComputedStyle(node);
  const bs = win.getComputedStyle(boundNode);
  // For elements with a CSS layout box, fill-box maps to content-box.
  const contentBox = ns.transformBox === 'content-box' || ns.transformBox === 'fill-box';
  return {
    pl: int(bs.paddingLeft),
    pt: int(bs.paddingTop),
    ml: int(ns.marginLeft),
    mt: int(ns.marginTop),
    mr: int(ns.marginRight),
    mb: int(ns.marginBottom),
    contentPadding: contentBox ? {
      x: parseFloat(ns.paddingLeft) + parseFloat(ns.paddingRight),
      y: parseFloat(ns.paddingTop) + parseFloat(ns.paddingBottom),
    } : undefined,
  };
}

function offsetPixels(value: number | string | undefined, size: number): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  const match = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(%|px)$/i.exec(value.trim());
  if (!match) return 0;
  const n = Number(match[1]);
  return match[2] === '%' ? n * size / 100 : n;
}

export function computeBounds(
  node: HTMLElement,
  boundNode: HTMLElement,
  i: BoxInsets,
  offset?: PositionOffsetControlPosition
): Bounds {
  // Contain the entire border box, including scrollbars. Percentage offsets
  // use the live transform reference box, which can be smaller.
  const width = node.offsetWidth;
  const height = node.offsetHeight;
  const padding = i.contentPadding;
  const refWidth = padding ? node.clientWidth - padding.x : width;
  const refHeight = padding ? node.clientHeight - padding.y : height;
  const left = node.offsetLeft + offsetPixels(offset?.x, refWidth);
  const top = node.offsetTop + offsetPixels(offset?.y, refHeight);
  return {
    left: -left + i.pl + i.ml,
    top: -top + i.pt + i.mt,
    right: boundNode.clientWidth - i.pl - width - left - i.mr,
    bottom: boundNode.clientHeight - i.pt - height - top - i.mb,
  };
}

declare const __webpack_nonce__: string | undefined;
const USER_SELECT_CLASS = 'react-draggable-transparent-selection';

export function addUserSelectStyles(doc: Document | null | undefined, nonce?: string | null): void {
  if (!doc) return;
  if (!doc.getElementById('react-draggable-style-el')) {
    const el = doc.createElement('style');
    el.type = 'text/css';
    el.id = 'react-draggable-style-el';
    const n = nonce ?? (typeof __webpack_nonce__ !== 'undefined' ? __webpack_nonce__ : undefined);
    if (n) el.setAttribute('nonce', n);
    el.textContent =
      `.${USER_SELECT_CLASS} *::-moz-selection {all: inherit;}\n` +
      `.${USER_SELECT_CLASS} *::selection {all: inherit;}\n`;
    doc.getElementsByTagName('head')[0].appendChild(el);
  }
  doc.body?.classList.add(USER_SELECT_CLASS);
}

export function scheduleRemoveUserSelectStyles(doc: Document | null | undefined): void {
  const remove = () => {
    if (!doc) return;
    doc.body?.classList.remove(USER_SELECT_CLASS);
    const sel = (doc.defaultView || window).getSelection?.();
    if (sel && sel.type !== 'Caret') sel.removeAllRanges();
  };
  if (typeof window !== 'undefined' && window.requestAnimationFrame) {
    window.requestAnimationFrame(remove);
  } else {
    remove();
  }
}
