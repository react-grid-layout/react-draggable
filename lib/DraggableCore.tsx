import * as React from 'react';
import ReactDOM from 'react-dom';
import {
  addUserSelectStyles,
  getTouch,
  hasChangedTouch,
  isNode,
  isNum,
  log,
  matchesSelectorAndParentsTo,
  scheduleRemoveUserSelectStyles,
} from './utils/dom';
import type {DraggableEventHandler, EventHandler, MouseTouchEvent} from './utils/types';

export type {DraggableData, DraggableEventHandler, ControlPosition, PositionOffsetControlPosition} from './utils/types';

const eventsFor = {
  touch: {start: 'touchstart', move: 'touchmove', stop: 'touchend'},
  mouse: {start: 'mousedown', move: 'mousemove', stop: 'mouseup'},
};

const TOUCH_CANCEL = 'touchcancel';
const CAPTURE: AddEventListenerOptions = {capture: true};
const TOUCH_START_OPTS: AddEventListenerOptions = {passive: false};
const NODE_REF_REQUIRED = 'react-draggable: React 19 and later require a nodeRef prop attached to the draggable element. See https://github.com/react-grid-layout/react-draggable#using-noderef';
const legacyReactDOM = ReactDOM as unknown as {findDOMNode?: (instance: React.Component) => HTMLElement | null};
export const noop = (): void => {};

// Nested draggables share one touchstart, so its Touch object keys the drag. `last` is the
// latest touchmove any member saw: a member whose own record lags was cut off by
// stopImmediatePropagation and must not jump to the release point. A release ends every
// member, so a child stopping propagation cannot strand its parent. `released` is the native
// event already dispatched to the group, so a listener that outlives a vetoed stop cannot repeat it.
type TouchGroup = {last?: Event, released?: Event, stops: Set<EventHandler<MouseTouchEvent>>};
const touchGroups = new WeakMap<object, TouchGroup>();
const groupFor = (touch: object): TouchGroup => {
  let group = touchGroups.get(touch);
  if (!group) touchGroups.set(touch, (group = {stops: new Set()}));
  return group;
};

export type DraggableCoreDefaultProps = {
  allowAnyClick: boolean,
  allowMobileScroll: boolean,
  disabled: boolean,
  enableUserSelectHack: boolean,
  onStart: DraggableEventHandler,
  onDrag: DraggableEventHandler,
  onStop: DraggableEventHandler,
  onMouseDown: (e: MouseEvent) => void,
  scale: number,
};

export type DraggableCoreProps = DraggableCoreDefaultProps & {
  cancel: string,
  children?: React.ReactNode,
  offsetParent: HTMLElement,
  grid: [number, number],
  handle: string,
  nodeRef?: React.RefObject<HTMLElement | null> | null,
  nonce?: string,
};

export default class DraggableCore<
  P extends Partial<DraggableCoreProps> = Partial<DraggableCoreProps>,
  S = object
> extends React.Component<P, S> {
  declare props: Readonly<P> & DraggableCoreProps;

  static displayName: string | undefined = 'DraggableCore';

  static defaultProps: DraggableCoreProps = {
    allowAnyClick: false,
    allowMobileScroll: false,
    disabled: false,
    enableUserSelectHack: true,
    onStart: noop,
    onDrag: noop,
    onStop: noop,
    onMouseDown: noop,
    scale: 1,
  } as unknown as DraggableCoreProps;

  dragging = false;
  lastX = NaN;
  lastY = NaN;
  touchIdentifier: number | null | undefined = null;
  mounted = false;

  private _events = eventsFor.mouse;
  private _group?: TouchGroup;
  private _seenMove?: Event;
  private _coordinateParent?: HTMLElement;
  private _coordinateOrigin: [number, number] = [0, 0];
  private _coordinateScroll = new Map<Element, [number, number]>();
  private _coordinateOffset: [number, number] = [0, 0];
  private _warnedAboutNodeRef = false;

  protected _applyCoreScale = true;

  componentDidMount(): void {
    this.mounted = true;
    if (!this._warnedAboutNodeRef && this._isMissingNodeRef()) {
      this._warnedAboutNodeRef = true;
      // oxlint-disable-next-line no-console
      console.warn(NODE_REF_REQUIRED);
    }
    const node = this.findDOMNode();
    if (node) node.addEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this._coordinateParent = undefined;
    this._coordinateScroll.clear();
    this._group?.stops.delete(this._stop);
    const node = this.findDOMNode();
    if (!node) return;
    const doc = node.ownerDocument;
    doc.removeEventListener(eventsFor.mouse.move, this.handleDrag as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.touch.move, this.handleDrag as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.mouse.stop, this.handleDragStop as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.touch.stop, this.handleDragStop as EventListener, CAPTURE);
    doc.removeEventListener(TOUCH_CANCEL, this.handleDragStop as EventListener, CAPTURE);
    node.removeEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
    if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(doc);
  }

  private _isMissingNodeRef(): boolean {
    return !this.props.nodeRef && typeof legacyReactDOM.findDOMNode !== 'function';
  }

  findDOMNode(): HTMLElement | null {
    if (this.props?.nodeRef) return this.props.nodeRef.current;
    if (typeof legacyReactDOM.findDOMNode === 'function') return legacyReactDOM.findDOMNode(this);
    return null;
  }

  private _offsetParent(node: HTMLElement): HTMLElement {
    return (this.props.offsetParent || node.offsetParent || node.ownerDocument.body) as HTMLElement;
  }

  private _hasLayoutBox(op: HTMLElement): boolean {
    return op === op.ownerDocument.body || op.getClientRects().length > 0;
  }

  private _captureScroll(op: HTMLElement): Map<Element, [number, number]> {
    const positions = new Map<Element, [number, number]>();
    let element: Element | null = op;
    while (element) {
      positions.set(element, [element.scrollLeft, element.scrollTop]);
      element = element.parentElement ?? (element.getRootNode() as ShadowRoot).host ?? null;
    }
    return positions;
  }

  private _scrollInViewport(element: Element, dx: number, dy: number): [number, number] {
    // CSS transform matrices map local scroll vectors into viewport coordinates.
    // Translation components do not affect vectors.
    const view = element.ownerDocument.defaultView;
    let ancestor: Element | null = element;
    while (ancestor && view) {
      const style = view.getComputedStyle(ancestor);
      if (style.transform && style.transform !== 'none' && view.DOMMatrixReadOnly) {
        const matrix = new view.DOMMatrixReadOnly(style.transform);
        [dx, dy] = [matrix.a * dx + matrix.c * dy, matrix.b * dx + matrix.d * dy];
      }
      if ((ancestor as HTMLElement).offsetParent === null && style.position === 'fixed') break;
      ancestor = ancestor.parentElement ?? (ancestor.getRootNode() as ShadowRoot).host ?? null;
    }
    return [dx, dy];
  }

  private _readOrigin(op: HTMLElement): [number, number] {
    const rect = op === op.ownerDocument.body ? null : op.getBoundingClientRect();
    return [op.scrollLeft - (rect ? rect.left : 0), op.scrollTop - (rect ? rect.top : 0)];
  }

  private _readPoint(pt: {clientX: number, clientY: number}, origin: [number, number]): [number, number] {
    const scale = this._applyCoreScale ? this.props.scale : 1;
    return [(pt.clientX + origin[0]) / scale, (pt.clientY + origin[1]) / scale];
  }

  private _callHandler(
    fn: DraggableEventHandler,
    e: MouseTouchEvent,
    node: HTMLElement,
    x: number,
    y: number,
    dx: number,
    dy: number
  ): void | false {
    if (fn === noop) return;
    const isStart = !isNum(this.lastX);
    return fn(e, {
      node,
      deltaX: isStart ? 0 : dx,
      deltaY: isStart ? 0 : dy,
      lastX: isStart ? x : this.lastX,
      lastY: isStart ? y : this.lastY,
      x,
      y,
    });
  }

  protected _emitStart(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    return this._callHandler(this.props.onStart, e, node, x, y, dx, dy);
  }

  protected _emitDrag(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    return this._callHandler(this.props.onDrag, e, node, x, y, dx, dy);
  }

  protected _emitStop(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    return this._callHandler(this.props.onStop, e, node, x, y, dx, dy);
  }

  handleDragStart: EventHandler<MouseTouchEvent> = (e) => {
    this.props.onMouseDown(e);
    if (!this.props.allowAnyClick && ((typeof e.button === 'number' && e.button !== 0) || e.ctrlKey)) return false;

    const node = this.findDOMNode();
    if (!node || !node.ownerDocument || !node.ownerDocument.body) {
      if (this._isMissingNodeRef()) throw new Error(NODE_REF_REQUIRED);
      throw new Error('<DraggableCore> not mounted on DragStart!');
    }
    const doc = node.ownerDocument;
    if (
      this.props.disabled ||
      !isNode(e.target) ||
      (this.props.handle && !matchesSelectorAndParentsTo(e.target as Node, this.props.handle, node)) ||
      (this.props.cancel && matchesSelectorAndParentsTo(e.target as Node, this.props.cancel, node))
    ) {
      return;
    }

    if (e.type === 'touchstart' && !this.props.allowMobileScroll) e.preventDefault();

    const touchId = e.targetTouches?.[0]?.identifier ?? e.changedTouches?.[0]?.identifier;
    this.touchIdentifier = touchId;
    const pt = typeof touchId === 'number' ? getTouch(e, touchId) : e;
    if (!pt) return;

    const offsetParent = this._offsetParent(node);
    const origin = this._readOrigin(offsetParent);
    const scroll = this._captureScroll(offsetParent);
    const [x, y] = this._readPoint(pt, origin);
    const isStart = !isNum(this.lastX);
    log('DraggableCore: handleDragStart: %j', {x, y});
    if (this._emitStart(e, node, x, y, isStart ? 0 : x - this.lastX, isStart ? 0 : y - this.lastY) === false || !this.mounted) {
      return;
    }

    if (this.props.enableUserSelectHack) addUserSelectStyles(doc, this.props.nonce);

    const events = e.type === eventsFor.touch.start ? eventsFor.touch : eventsFor.mouse;
    if (this.dragging && events !== this._events) this._unbind(doc);
    this._group?.stops.delete(this._stop);
    this._events = events;
    this.dragging = true;
    this._coordinateParent = offsetParent;
    this._coordinateOrigin = origin;
    this._coordinateScroll = scroll;
    this._coordinateOffset = [0, 0];
    this.lastX = x;
    this.lastY = y;
    this._seenMove = undefined;
    this._group = typeof touchId === 'number' ? groupFor(pt) : undefined;
    this._group?.stops.add(this._stop);

    doc.addEventListener(events.move, this.handleDrag as EventListener, CAPTURE);
    doc.addEventListener(events.stop, this.handleDragStop as EventListener, CAPTURE);
    if (events === eventsFor.touch) doc.addEventListener(TOUCH_CANCEL, this.handleDragStop as EventListener, CAPTURE);
  };

  private _unbind(doc: Document): void {
    const events = this._events;
    doc.removeEventListener(events.move, this.handleDrag as EventListener, CAPTURE);
    doc.removeEventListener(events.stop, this.handleDragStop as EventListener, CAPTURE);
    if (events === eventsFor.touch) doc.removeEventListener(TOUCH_CANCEL, this.handleDragStop as EventListener, CAPTURE);
  }

  private _step(e: MouseTouchEvent, isStop: boolean): void | false {
    const node = this.findDOMNode();
    if (!node) throw new Error('<DraggableCore>: Unmounted during event!');

    const touchId = this.touchIdentifier;
    const pt = typeof touchId === 'number' ? getTouch(e, touchId) : e;
    if (!pt) return;

    const cutOff = isStop && this._group && this._group.last !== this._seenMove;
    let [x, y] = [this.lastX, this.lastY];
    if (!cutOff) {
      const offsetParent = this._offsetParent(node);
      if (this._hasLayoutBox(offsetParent)) {
        const origin = this._readOrigin(offsetParent);
        const scroll = this._captureScroll(offsetParent);
        [x, y] = this._readPoint(pt, origin);
        if (this._coordinateParent !== offsetParent) {
          // The first scroll entry belongs to the cached origin, even if that
          // parent temporarily lost its layout box.
          const previousParent = this._coordinateScroll.keys().next().value as HTMLElement | undefined;
          // Keep the previous layout origin, but include scrolling since the last move.
          const previousOrigin: [number, number] = [...this._coordinateOrigin];
          for (const [element, [left, top]] of Array.from(this._coordinateScroll)) {
            if (previousParent && previousParent === previousParent.ownerDocument.body && element !== previousParent) break;
            const currentScroll = scroll.get(element) ?? (
              previousParent && element === previousParent && this._hasLayoutBox(previousParent)
                ? [element.scrollLeft, element.scrollTop]
                : undefined
            );
            if (currentScroll) {
              const dx = currentScroll[0] - left;
              const dy = currentScroll[1] - top;
              // The parent's own scroll is already in the origin formula. Ancestor scroll moves
              // its bounding rectangle in screen pixels, which may be scaled by CSS transforms.
              const [screenX, screenY] = element !== previousParent && (dx || dy)
                ? this._scrollInViewport(element, dx, dy)
                : [dx, dy];
              previousOrigin[0] += screenX;
              previousOrigin[1] += screenY;
            }
            // Scrolling above a viewport-fixed element does not move its origin.
            if ((element as HTMLElement).offsetParent === null &&
                element.ownerDocument.defaultView?.getComputedStyle(element).position === 'fixed') break;
          }
          const [oldX, oldY] = this._readPoint(pt, previousOrigin);
          this._coordinateOffset[0] += oldX - x;
          this._coordinateOffset[1] += oldY - y;
        }
        this._coordinateParent = offsetParent;
        this._coordinateOrigin = origin;
        this._coordinateScroll = scroll;
      } else {
        // A parent without a layout box cannot provide a new coordinate origin.
        [x, y] = this._readPoint(pt, this._coordinateOrigin);
        this._coordinateParent = undefined;
      }
      x += this._coordinateOffset[0];
      y += this._coordinateOffset[1];
    }
    let dx = x - this.lastX;
    let dy = y - this.lastY;

    if (Array.isArray(this.props.grid)) {
      const [gx, gy] = this.props.grid;
      dx = Math.round((dx || 0) / gx) * gx;
      dy = Math.round((dy || 0) / gy) * gy;
      if (!isStop && !dx && !dy) return;
      x = this.lastX + dx;
      y = this.lastY + dy;
    }

    if (!isStop) {
      if (this._emitDrag(e, node, x, y, dx, dy) === false || !this.mounted) {
        this._stop(e);
        return;
      }
      this.lastX = x;
      this.lastY = y;
      return;
    }

    let vetoed: boolean;
    try {
      vetoed = this._emitStop(e, node, x, y, dx, dy) === false || !this.mounted;
    } catch (error) {
      this._endDrag();
      throw error;
    }
    if (vetoed) return false;
    this._endDrag();
  }

  private _endDrag(): void {
    const currentNode = this.findDOMNode();
    if (currentNode) {
      const doc = currentNode.ownerDocument;
      if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(doc);
      this._unbind(doc);
    }

    this.dragging = false;
    this._group?.stops.delete(this._stop);
    this._group = undefined;
    this._coordinateParent = undefined;
    this._coordinateScroll.clear();
    this.lastX = NaN;
    this.lastY = NaN;
  }

  handleDrag: EventHandler<MouseTouchEvent> = (e) => {
    const id = this.touchIdentifier;
    if (typeof id === 'number' && e.type === eventsFor.touch.move) {
      if (!hasChangedTouch(e, id)) return;
      if (this._group) this._group.last = this._seenMove = e;
    }
    return this._step(e, false);
  };

  private _stop: EventHandler<MouseTouchEvent> = (e) => {
    if (!this.dragging) return;
    const id = this.touchIdentifier;
    const isTouchEnd = e.type === eventsFor.touch.stop || e.type === TOUCH_CANCEL;
    if (isTouchEnd && typeof id === 'number' && !hasChangedTouch(e, id)) return;
    return this._step(e, true);
  };

  handleDragStop: EventHandler<MouseTouchEvent> = (e) => {
    const group = this._group;
    if (!group) return this._stop(e);
    if (group.released === e) return;
    group.released = e;
    let result: void | false = undefined;
    let failure: {error: unknown} | undefined;
    for (const stop of Array.from(group.stops)) {
      if (!group.stops.has(stop)) continue;
      try {
        const r = stop(e);
        if (stop === this._stop) result = r;
      } catch (error) {
        failure ??= {error};
      }
    }
    if (failure) throw failure.error;
    return result;
  };

  onMouseDown: EventHandler<MouseTouchEvent> = (e) => this.handleDragStart(e);
  onMouseUp: EventHandler<MouseTouchEvent> = (e) => this.handleDragStop(e);
  onTouchStart: EventHandler<MouseTouchEvent> = (e) => this.handleDragStart(e);
  onTouchEnd: EventHandler<MouseTouchEvent> = (e) => this.handleDragStop(e);

  render(): React.ReactElement {
    // oxlint-disable-next-line typescript/no-explicit-any
    return React.cloneElement(React.Children.only(this.props.children) as React.ReactElement<any>, {
      onMouseDown: this.onMouseDown,
      onMouseUp: this.onMouseUp,
      onTouchEnd: this.onTouchEnd,
    } as React.Attributes);
  }
}
