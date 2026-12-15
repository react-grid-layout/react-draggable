import type {ControlPosition, PositionOffsetControlPosition, MouseTouchEvent} from './types';

type EventListenerLike = (event: never) => void | false;

export function matchesSelector(el: Node, selector: string): boolean {
  return typeof (el as Element).matches === 'function' && (el as Element).matches(selector);
}

// Works up the tree to the draggable itself attempting to match selector.
export function matchesSelectorAndParentsTo(el: Node, selector: string, baseNode: Node): boolean {
  let node: Node | null = el;
  do {
    if (matchesSelector(node, selector)) return true;
    if (node === baseNode) return false;
    node = node.parentNode;
  } while (node);
  return false;
}

export function addEvent(
  el: EventTarget | null | undefined,
  event: string,
  handler: EventListenerLike,
  inputOptions?: AddEventListenerOptions
): void {
  if (!el) return;
  el.addEventListener(event, handler as EventListener, {capture: true, ...inputOptions});
}

export function removeEvent(
  el: EventTarget | null | undefined,
  event: string,
  handler: EventListenerLike,
  inputOptions?: AddEventListenerOptions
): void {
  if (!el) return;
  el.removeEventListener(event, handler as EventListener, {capture: true, ...inputOptions});
}

export function offsetXYFromParent(
  evt: {clientX: number, clientY: number},
  offsetParent: HTMLElement,
  scale: number
): ControlPosition {
  const isBody = offsetParent === offsetParent.ownerDocument.body;
  const rect = isBody ? null : offsetParent.getBoundingClientRect();
  return {
    x: (evt.clientX + offsetParent.scrollLeft - (rect ? rect.left : 0)) / scale,
    y: (evt.clientY + offsetParent.scrollTop - (rect ? rect.top : 0)) / scale,
  };
}

export function getTranslation(
  {x, y}: ControlPosition,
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
  const lists = [e.targetTouches, e.changedTouches];
  for (let l = 0; l < lists.length; l++) {
    const list = lists[l];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      if (list[i].identifier === identifier) return list[i];
    }
  }
}

export function getTouchIdentifier(e: MouseTouchEvent): number | undefined {
  if (e.targetTouches && e.targetTouches[0]) return e.targetTouches[0].identifier;
  if (e.changedTouches && e.changedTouches[0]) return e.changedTouches[0].identifier;
}

declare const __webpack_nonce__: string | undefined;

// Note we're passing `document` b/c we could be iframed
export function addUserSelectStyles(doc: Document | null | undefined, nonce?: string | null): void {
  if (!doc) return;
  let styleEl = doc.getElementById('react-draggable-style-el') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.type = 'text/css';
    styleEl.id = 'react-draggable-style-el';
    const resolvedNonce = nonce ?? (typeof __webpack_nonce__ !== 'undefined' ? __webpack_nonce__ : undefined);
    if (resolvedNonce) styleEl.setAttribute('nonce', resolvedNonce);
    styleEl.innerHTML =
      '.react-draggable-transparent-selection *::-moz-selection {all: inherit;}\n' +
      '.react-draggable-transparent-selection *::selection {all: inherit;}\n';
    doc.getElementsByTagName('head')[0].appendChild(styleEl);
  }
  if (doc.body) doc.body.classList.add('react-draggable-transparent-selection');
}

export function scheduleRemoveUserSelectStyles(doc: Document | null | undefined): void {
  const remove = () => {
    if (!doc) return;
    if (doc.body) doc.body.classList.remove('react-draggable-transparent-selection');
    const selection = (doc.defaultView || window).getSelection?.();
    if (selection && selection.type !== 'Caret') {
      selection.removeAllRanges();
    }
  };
  if (typeof window !== 'undefined' && window.requestAnimationFrame) {
    window.requestAnimationFrame(remove);
  } else {
    remove();
  }
}
