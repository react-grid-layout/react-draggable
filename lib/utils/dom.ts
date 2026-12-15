import type {Bounds, PositionOffsetControlPosition, MouseTouchEvent} from './types';

/* oxlint-disable no-console */
export const log =
  typeof process !== 'undefined' && process.env.DRAGGABLE_DEBUG
    ? console.log.bind(console)
    : (): void => {};

const int = (s: string): number => parseInt(s, 10);
export const isNum = (n: unknown): n is number => typeof n === 'number' && !Number.isNaN(n);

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

export function getTouch(e: MouseTouchEvent, id: number): {clientX: number, clientY: number} | undefined {
  for (const list of [e.targetTouches, e.changedTouches]) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
  }
}

export function resolveStringBounds(node: HTMLElement, bounds: string): Bounds {
  const win = node.ownerDocument.defaultView;
  if (!win) throw new Error('Cannot resolve the owner window of the draggable node.');
  const boundNode = bounds === 'parent'
    ? node.parentNode
    : (node.getRootNode() as unknown as Element).querySelector(bounds);
  if (!(boundNode instanceof win.HTMLElement)) {
    throw new Error(`Bounds selector "${bounds}" could not find an element.`);
  }
  const ns = win.getComputedStyle(node);
  const bs = win.getComputedStyle(boundNode);
  const pl = int(bs.paddingLeft);
  const pt = int(bs.paddingTop);
  return {
    left: -node.offsetLeft + pl + int(ns.marginLeft),
    top: -node.offsetTop + pt + int(ns.marginTop),
    right: boundNode.clientWidth - pl - node.clientWidth - int(ns.borderLeftWidth) - int(ns.borderRightWidth) - node.offsetLeft - int(ns.marginRight),
    bottom: boundNode.clientHeight - pt - node.clientHeight - int(ns.borderTopWidth) - int(ns.borderBottomWidth) - node.offsetTop - int(ns.marginBottom),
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
    el.innerHTML =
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
