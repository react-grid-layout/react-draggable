import * as React from 'react';
import ReactDOM from 'react-dom';
import {
  addUserSelectStyles,
  getTouch,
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

let dragEventFor = eventsFor.mouse;
const CAPTURE: AddEventListenerOptions = {capture: true};
const PASSIVE_CAPTURE: AddEventListenerOptions = {capture: true, passive: true};
const PASSIVE: AddEventListenerOptions = {passive: true};
const TOUCH_START_OPTS: AddEventListenerOptions = {capture: true, passive: false};
export const noop = (): void => {};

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

  protected _applyCoreScale = true;

  // Cached offsetParent origin (scrollLeft - rect.left, scrollTop - rect.top) during drag.
  private _geomDirty = true;
  private _cachedOffsetProp: HTMLElement | undefined = undefined;
  private _originX = 0;
  private _originY = 0;

  private _invalidateGeom = (): void => {
    this._geomDirty = true;
    this._onGeomInvalidate();
  };

  protected _onGeomInvalidate(): void {}

  componentDidMount(): void {
    this.mounted = true;
    const node = this.findDOMNode();
    if (node) node.addEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this._geomDirty = true;
    this._cachedOffsetProp = undefined;
    this._onGeomInvalidate();
    const node = this.findDOMNode();
    if (!node) return;
    const doc = node.ownerDocument;
    doc.removeEventListener(eventsFor.mouse.move, this.handleDrag as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.touch.move, this.handleDrag as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.mouse.stop, this.handleDragStop as EventListener, CAPTURE);
    doc.removeEventListener(eventsFor.touch.stop, this.handleDragStop as EventListener, CAPTURE);
    this._detachGeomListeners(doc);
    node.removeEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
    if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(doc);
  }

  private _detachGeomListeners(doc: Document): void {
    doc.removeEventListener('scroll', this._invalidateGeom, PASSIVE_CAPTURE);
    doc.defaultView?.removeEventListener('resize', this._invalidateGeom, PASSIVE);
  }

  findDOMNode(): HTMLElement | null {
    if (this.props?.nodeRef) return this.props.nodeRef.current;
    const legacyReactDOM = ReactDOM as unknown as {findDOMNode?: (instance: React.Component) => HTMLElement | null};
    if (typeof legacyReactDOM.findDOMNode === 'function') return legacyReactDOM.findDOMNode(this);
    log('react-draggable: ReactDOM.findDOMNode is not available in React 19+. Pass a nodeRef prop.');
    return null;
  }

  private _refreshOrigin(node: HTMLElement): void {
    this._cachedOffsetProp = this.props.offsetParent;
    const op = (this.props.offsetParent || node.offsetParent || node.ownerDocument.body) as HTMLElement;
    const rect = op === op.ownerDocument.body ? null : op.getBoundingClientRect();
    this._originX = op.scrollLeft - (rect ? rect.left : 0);
    this._originY = op.scrollTop - (rect ? rect.top : 0);
    this._geomDirty = !this.dragging;
  }

  protected _emitStart(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    if (this.props.onStart === noop) return;
    const isStart = !isNum(this.lastX);
    return this.props.onStart(e, {
      node,
      deltaX: isStart ? 0 : dx,
      deltaY: isStart ? 0 : dy,
      lastX: isStart ? x : this.lastX,
      lastY: isStart ? y : this.lastY,
      x,
      y,
    });
  }

  protected _emitDrag(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    if (this.props.onDrag === noop) return;
    const isStart = !isNum(this.lastX);
    return this.props.onDrag(e, {
      node,
      deltaX: isStart ? 0 : dx,
      deltaY: isStart ? 0 : dy,
      lastX: isStart ? x : this.lastX,
      lastY: isStart ? y : this.lastY,
      x,
      y,
    });
  }

  protected _emitStop(e: MouseTouchEvent, node: HTMLElement, x: number, y: number, dx: number, dy: number): void | false {
    if (this.props.onStop === noop) return;
    const isStart = !isNum(this.lastX);
    return this.props.onStop(e, {
      node,
      deltaX: isStart ? 0 : dx,
      deltaY: isStart ? 0 : dy,
      lastX: isStart ? x : this.lastX,
      lastY: isStart ? y : this.lastY,
      x,
      y,
    });
  }

  handleDragStart: EventHandler<MouseTouchEvent> = (e) => {
    this.props.onMouseDown(e);
    if (!this.props.allowAnyClick && ((typeof e.button === 'number' && e.button !== 0) || e.ctrlKey)) return false;

    const node = this.findDOMNode();
    if (!node || !node.ownerDocument || !node.ownerDocument.body) {
      throw new Error('<DraggableCore> not mounted on DragStart!');
    }
    const doc = node.ownerDocument;
    if (
      this.props.disabled ||
      !(e.target instanceof (doc.defaultView as Window & typeof globalThis).Node) ||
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

    this._geomDirty = true;
    this._refreshOrigin(node);
    const scale = this._applyCoreScale ? this.props.scale : 1;
    const x = (pt.clientX + this._originX) / scale;
    const y = (pt.clientY + this._originY) / scale;

    const isStart = !isNum(this.lastX);
    log('DraggableCore: handleDragStart: %j', {x, y});
    if (this._emitStart(e, node, x, y, isStart ? 0 : x - this.lastX, isStart ? 0 : y - this.lastY) === false || !this.mounted) {
      return;
    }

    if (this.props.enableUserSelectHack) addUserSelectStyles(doc, this.props.nonce);

    this.dragging = true;
    this._geomDirty = false;
    this.lastX = x;
    this.lastY = y;

    doc.addEventListener(dragEventFor.move, this.handleDrag as EventListener, CAPTURE);
    doc.addEventListener(dragEventFor.stop, this.handleDragStop as EventListener, CAPTURE);
    doc.addEventListener('scroll', this._invalidateGeom, PASSIVE_CAPTURE);
    doc.defaultView?.addEventListener('resize', this._invalidateGeom, PASSIVE);
  };

  private _step(e: MouseTouchEvent, isStop: boolean): void | false {
    const node = this.findDOMNode();
    if (!node) throw new Error('<DraggableCore>: Unmounted during event!');

    const touchId = this.touchIdentifier;
    const pt = typeof touchId === 'number' ? getTouch(e, touchId) : e;
    if (!pt) return;

    if (this._geomDirty || this._cachedOffsetProp !== this.props.offsetParent) {
      this._refreshOrigin(node);
    }
    const scale = this._applyCoreScale ? this.props.scale : 1;
    let x = (pt.clientX + this._originX) / scale;
    let y = (pt.clientY + this._originY) / scale;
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
        this.handleDragStop(new MouseEvent('mouseup') as MouseTouchEvent);
        return;
      }
      this.lastX = x;
      this.lastY = y;
      return;
    }

    if (this._emitStop(e, node, x, y, dx, dy) === false || !this.mounted) return false;

    const currentNode = this.findDOMNode();
    if (currentNode) {
      const doc = currentNode.ownerDocument;
      if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(doc);
      doc.removeEventListener(dragEventFor.move, this.handleDrag as EventListener, CAPTURE);
      doc.removeEventListener(dragEventFor.stop, this.handleDragStop as EventListener, CAPTURE);
      this._detachGeomListeners(doc);
    }

    this.dragging = false;
    this.lastX = NaN;
    this.lastY = NaN;
    this._geomDirty = true;
    this._cachedOffsetProp = undefined;
    this._onGeomInvalidate();
  }

  handleDrag: EventHandler<MouseTouchEvent> = (e) => this._step(e, false);

  handleDragStop: EventHandler<MouseTouchEvent> = (e) => {
    if (this.dragging) return this._step(e, true);
  };

  onMouseDown: EventHandler<MouseTouchEvent> = (e) => { dragEventFor = eventsFor.mouse; return this.handleDragStart(e); };
  onMouseUp: EventHandler<MouseTouchEvent> = (e) => { dragEventFor = eventsFor.mouse; return this.handleDragStop(e); };
  onTouchStart: EventHandler<MouseTouchEvent> = (e) => { dragEventFor = eventsFor.touch; return this.handleDragStart(e); };
  onTouchEnd: EventHandler<MouseTouchEvent> = (e) => { dragEventFor = eventsFor.touch; return this.handleDragStop(e); };

  render(): React.ReactElement {
    // oxlint-disable-next-line typescript/no-explicit-any
    return React.cloneElement(React.Children.only(this.props.children) as React.ReactElement<any>, {
      onMouseDown: this.onMouseDown,
      onMouseUp: this.onMouseUp,
      onTouchEnd: this.onTouchEnd,
    } as React.Attributes);
  }
}
