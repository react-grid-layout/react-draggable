import type {Bounds, PositionOffsetControlPosition, MouseTouchEvent} from './types';

/*eslint no-console:0*/
export const log =
  typeof process !== 'undefined' && process.env.DRAGGABLE_DEBUG
    ? console.log.bind(console)
    : function noop(): void {};

const int = (s: string): number => parseInt(s, 10);
export const isNum = (n: unknown): n is number => typeof n === 'number' && !Number.isNaN(n);

export function matchesSelectorAndParentsTo(el: Node, selector: string, baseNode: Node): boolean {
  let node: Node | null = el;
  do {
    if (typeof (node as Element).matches === 'function' && (node as Element).matches(selector)) return true;
    if (node === baseNode) return false;
    node = node.parentNode;
  } while (node);
  return false;
}

export function getTranslation(
  x: number,
  y: number,
  positionOffset: PositionOffsetControlPosition | undefined,
  unitSuffix: string
): string {
  const base = `translate(${x}${unitSuffix},${y}${unitSuffix})`;
  if (!positionOffset) return base;
  const ox = typeof positionOffset.x === 'string' ? positionOffset.x : `${positionOffset.x}${unitSuffix}`;
  const oy = typeof positionOffset.y === 'string' ? positionOffset.y : `${positionOffset.y}${unitSuffix}`;
  return `translate(${ox}, ${oy})${base}`;
}

export function getTouch(e: MouseTouchEvent, identifier: number): {clientX: number, clientY: number} | undefined {
  for (const list of [e.targetTouches, e.changedTouches]) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === identifier) return list[i];
    }
  }
}

export function getTouchIdentifier(e: MouseTouchEvent): number | undefined {
  return e.targetTouches?.[0]?.identifier ?? e.changedTouches?.[0]?.identifier;
}

export function resolveStringBounds(node: HTMLElement, bounds: string): Bounds {
  const ownerWindow = node.ownerDocument.defaultView;
  if (!ownerWindow) {
    throw new Error('Cannot resolve the owner window of the draggable node.');
  }
  const boundNode = bounds === 'parent'
    ? node.parentNode
    : (node.getRootNode() as unknown as Element).querySelector(bounds);
  if (!(boundNode instanceof ownerWindow.HTMLElement)) {
    throw new Error(`Bounds selector "${bounds}" could not find an element.`);
  }
  const ns = ownerWindow.getComputedStyle(node);
  const bs = ownerWindow.getComputedStyle(boundNode);
  const innerW = boundNode.clientWidth - int(bs.paddingLeft) - int(bs.paddingRight);
  const innerH = boundNode.clientHeight - int(bs.paddingTop) - int(bs.paddingBottom);
  const outerW = node.clientWidth + int(ns.borderLeftWidth) + int(ns.borderRightWidth);
  const outerH = node.clientHeight + int(ns.borderTopWidth) + int(ns.borderBottomWidth);
  return {
    left: -node.offsetLeft + int(bs.paddingLeft) + int(ns.marginLeft),
    top: -node.offsetTop + int(bs.paddingTop) + int(ns.marginTop),
    right: innerW - outerW - node.offsetLeft + int(bs.paddingRight) - int(ns.marginRight),
    bottom: innerH - outerH - node.offsetTop + int(bs.paddingBottom) - int(ns.marginBottom),
  };
}

export function clampToBounds(bounds: Bounds, x: number, y: number): [number, number] {
  if (isNum(bounds.right)) x = Math.min(x, bounds.right);
  if (isNum(bounds.bottom)) y = Math.min(y, bounds.bottom);
  if (isNum(bounds.left)) x = Math.max(x, bounds.left);
  if (isNum(bounds.top)) y = Math.max(y, bounds.top);
  return [x, y];
}

declare const __webpack_nonce__: string | undefined;
const USER_SELECT_CLASS = 'react-draggable-transparent-selection';

export function addUserSelectStyles(doc: Document | null | undefined, nonce?: string | null): void {
  if (!doc) return;
  if (!doc.getElementById('react-draggable-style-el')) {
    const styleEl = doc.createElement('style');
    styleEl.type = 'text/css';
    styleEl.id = 'react-draggable-style-el';
    const resolvedNonce = nonce ?? (typeof __webpack_nonce__ !== 'undefined' ? __webpack_nonce__ : undefined);
    if (resolvedNonce) styleEl.setAttribute('nonce', resolvedNonce);
    styleEl.innerHTML =
      `.${USER_SELECT_CLASS} *::-moz-selection {all: inherit;}\n` +
      `.${USER_SELECT_CLASS} *::selection {all: inherit;}\n`;
    doc.getElementsByTagName('head')[0].appendChild(styleEl);
  }
  doc.body?.classList.add(USER_SELECT_CLASS);
}

export function scheduleRemoveUserSelectStyles(doc: Document | null | undefined): void {
  const remove = () => {
    if (!doc) return;
    doc.body?.classList.remove(USER_SELECT_CLASS);
    const selection = (doc.defaultView || window).getSelection?.();
    if (selection && selection.type !== 'Caret') selection.removeAllRanges();
  };
  if (typeof window !== 'undefined' && window.requestAnimationFrame) {
    window.requestAnimationFrame(remove);
  } else {
    remove();
  }
}
