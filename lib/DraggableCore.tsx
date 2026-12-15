import * as React from 'react';
import ReactDOM from 'react-dom';
import {
  addUserSelectStyles,
  getTouch,
  getTouchIdentifier,
  isNum,
  log,
  matchesSelectorAndParentsTo,
  scheduleRemoveUserSelectStyles,
} from './utils/dom';
import type {
  ControlPosition,
  DraggableData,
  DraggableEventHandler,
  EventHandler,
  MouseTouchEvent,
} from './utils/types';

export type {DraggableData, DraggableEventHandler, ControlPosition, PositionOffsetControlPosition} from './utils/types';

const eventsFor = {
  touch: {start: 'touchstart', move: 'touchmove', stop: 'touchend'},
  mouse: {start: 'mousedown', move: 'mousemove', stop: 'mouseup'},
};

let dragEventFor = eventsFor.mouse;
const CAPTURE: AddEventListenerOptions = {capture: true};
const TOUCH_START_OPTS: AddEventListenerOptions = {capture: true, passive: false};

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
    onStart: function() {},
    onDrag: function() {},
    onStop: function() {},
    onMouseDown: function() {},
    scale: 1,
  } as unknown as DraggableCoreProps;

  dragging = false;
  lastX = NaN;
  lastY = NaN;
  touchIdentifier: number | null | undefined = null;
  mounted = false;

  componentDidMount(): void {
    this.mounted = true;
    const node = this.findDOMNode();
    if (node) node.addEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
  }

  componentWillUnmount(): void {
    this.mounted = false;
    const node = this.findDOMNode();
    if (!node) return;
    const {ownerDocument} = node;
    ownerDocument.removeEventListener(eventsFor.mouse.move, this.handleDrag as EventListener, CAPTURE);
    ownerDocument.removeEventListener(eventsFor.touch.move, this.handleDrag as EventListener, CAPTURE);
    ownerDocument.removeEventListener(eventsFor.mouse.stop, this.handleDragStop as EventListener, CAPTURE);
    ownerDocument.removeEventListener(eventsFor.touch.stop, this.handleDragStop as EventListener, CAPTURE);
    node.removeEventListener(eventsFor.touch.start, this.onTouchStart as EventListener, TOUCH_START_OPTS);
    if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(ownerDocument);
  }

  findDOMNode(): HTMLElement | null {
    if (this.props?.nodeRef) return this.props.nodeRef.current;
    const legacyReactDOM = ReactDOM as unknown as {findDOMNode?: (instance: React.Component) => HTMLElement | null};
    if (typeof legacyReactDOM.findDOMNode === 'function') return legacyReactDOM.findDOMNode(this);
    log('react-draggable: ReactDOM.findDOMNode is not available in React 19+. Pass a nodeRef prop.');
    return null;
  }

  protected _coreScale(): number {
    return this.props.scale;
  }

  protected _getControlPosition(e: MouseTouchEvent, touchId: number | null | undefined, node: HTMLElement): ControlPosition | null {
    const pt = typeof touchId === 'number' ? getTouch(e, touchId) : e;
    if (!pt) return null;
    const offsetParent = (this.props.offsetParent || node.offsetParent || node.ownerDocument.body) as HTMLElement;
    const isBody = offsetParent === offsetParent.ownerDocument.body;
    const rect = isBody ? null : offsetParent.getBoundingClientRect();
    const scale = this._coreScale();
    return {
      x: (pt.clientX + offsetParent.scrollLeft - (rect ? rect.left : 0)) / scale,
      y: (pt.clientY + offsetParent.scrollTop - (rect ? rect.top : 0)) / scale,
    };
  }

  private _createCoreData(node: HTMLElement, x: number, y: number): DraggableData {
    if (!isNum(this.lastX)) {
      return {node, deltaX: 0, deltaY: 0, lastX: x, lastY: y, x, y};
    }
    return {node, deltaX: x - this.lastX, deltaY: y - this.lastY, lastX: this.lastX, lastY: this.lastY, x, y};
  }

  protected _onCoreStart(e: MouseTouchEvent, data: DraggableData): void | false {
    return this.props.onStart(e, data);
  }

  protected _onCoreDrag(e: MouseTouchEvent, data: DraggableData): void | false {
    return this.props.onDrag(e, data);
  }

  protected _onCoreStop(e: MouseTouchEvent, data: DraggableData): void | false {
    return this.props.onStop(e, data);
  }

  handleDragStart: EventHandler<MouseTouchEvent> = (e) => {
    this.props.onMouseDown(e);
    if (!this.props.allowAnyClick && ((typeof e.button === 'number' && e.button !== 0) || e.ctrlKey)) return false;

    const node = this.findDOMNode();
    if (!node || !node.ownerDocument || !node.ownerDocument.body) {
      throw new Error('<DraggableCore> not mounted on DragStart!');
    }
    const {ownerDocument} = node;

    if (
      this.props.disabled ||
      !(e.target instanceof (ownerDocument.defaultView as Window & typeof globalThis).Node) ||
      (this.props.handle && !matchesSelectorAndParentsTo(e.target as Node, this.props.handle, node)) ||
      (this.props.cancel && matchesSelectorAndParentsTo(e.target as Node, this.props.cancel, node))
    ) {
      return;
    }

    if (e.type === 'touchstart' && !this.props.allowMobileScroll) e.preventDefault();

    const touchId = getTouchIdentifier(e);
    this.touchIdentifier = touchId;

    const position = this._getControlPosition(e, touchId, node);
    if (position == null) return;
    const {x, y} = position;

    const coreEvent = this._createCoreData(node, x, y);
    log('DraggableCore: handleDragStart: %j', coreEvent);
    if (this._onCoreStart(e, coreEvent) === false || !this.mounted) return;

    if (this.props.enableUserSelectHack) addUserSelectStyles(ownerDocument, this.props.nonce);

    this.dragging = true;
    this.lastX = x;
    this.lastY = y;

    ownerDocument.addEventListener(dragEventFor.move, this.handleDrag as EventListener, CAPTURE);
    ownerDocument.addEventListener(dragEventFor.stop, this.handleDragStop as EventListener, CAPTURE);
  };

  handleDrag: EventHandler<MouseTouchEvent> = (e) => {
    const node = this.findDOMNode();
    if (!node) throw new Error('<DraggableCore>: Unmounted during event!');

    const position = this._getControlPosition(e, this.touchIdentifier, node);
    if (position == null) return;
    let {x, y} = position;

    if (Array.isArray(this.props.grid)) {
      const [gx, gy] = this.props.grid;
      const dx = Math.round((x - this.lastX) / gx) * gx;
      const dy = Math.round((y - this.lastY) / gy) * gy;
      if (!dx && !dy) return;
      x = this.lastX + dx;
      y = this.lastY + dy;
    }

    const coreEvent = this._createCoreData(node, x, y);
    log('DraggableCore: handleDrag: %j', coreEvent);
    if (this._onCoreDrag(e, coreEvent) === false || !this.mounted) {
      this.handleDragStop(new MouseEvent('mouseup') as MouseTouchEvent);
      return;
    }

    this.lastX = x;
    this.lastY = y;
  };

  handleDragStop: EventHandler<MouseTouchEvent> = (e) => {
    if (!this.dragging) return;
    const node = this.findDOMNode();
    if (!node) throw new Error('<DraggableCore>: Unmounted during event!');

    const position = this._getControlPosition(e, this.touchIdentifier, node);
    if (position == null) return;
    let {x, y} = position;

    if (Array.isArray(this.props.grid)) {
      const [gx, gy] = this.props.grid;
      const dx = Math.round((x - this.lastX || 0) / gx) * gx;
      const dy = Math.round((y - this.lastY || 0) / gy) * gy;
      x = this.lastX + dx;
      y = this.lastY + dy;
    }

    const coreEvent = this._createCoreData(node, x, y);
    if (this._onCoreStop(e, coreEvent) === false || !this.mounted) return false;

    const currentNode = this.findDOMNode();
    if (currentNode) {
      if (this.props.enableUserSelectHack) scheduleRemoveUserSelectStyles(currentNode.ownerDocument);
      currentNode.ownerDocument.removeEventListener(dragEventFor.move, this.handleDrag as EventListener, CAPTURE);
      currentNode.ownerDocument.removeEventListener(dragEventFor.stop, this.handleDragStop as EventListener, CAPTURE);
    }

    log('DraggableCore: handleDragStop: %j', coreEvent);
    this.dragging = false;
    this.lastX = NaN;
    this.lastY = NaN;
  };

  onMouseDown: EventHandler<MouseTouchEvent> = (e) => {
    dragEventFor = eventsFor.mouse;
    return this.handleDragStart(e);
  };

  onMouseUp: EventHandler<MouseTouchEvent> = (e) => {
    dragEventFor = eventsFor.mouse;
    return this.handleDragStop(e);
  };

  onTouchStart: EventHandler<MouseTouchEvent> = (e) => {
    dragEventFor = eventsFor.touch;
    return this.handleDragStart(e);
  };

  onTouchEnd: EventHandler<MouseTouchEvent> = (e) => {
    dragEventFor = eventsFor.touch;
    return this.handleDragStop(e);
  };

  render(): React.ReactElement {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return React.cloneElement(React.Children.only(this.props.children) as React.ReactElement<any>, {
      onMouseDown: this.onMouseDown,
      onMouseUp: this.onMouseUp,
      onTouchEnd: this.onTouchEnd,
    } as React.Attributes);
  }
}
