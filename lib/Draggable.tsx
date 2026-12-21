import * as React from 'react';
import {computeBounds, getTranslation, isNum, isSVGElement, log, readBoxInsets, resolveBoundNode} from './utils/dom';
import type {BoxInsets} from './utils/dom';
import DraggableCore, {noop} from './DraggableCore';
import type {
  ControlPosition,
  DraggableCoreDefaultProps,
  DraggableCoreProps,
  PositionOffsetControlPosition,
} from './DraggableCore';
import type {Bounds, MouseTouchEvent} from './utils/types';
import type {ReactElement} from 'react';

type DraggableState = {
  dragging: boolean,
  dragged: boolean,
  x: number, y: number,
  slackX: number, slackY: number,
  isElementSVG: boolean,
  prevPropsPosition: ControlPosition | null,
};

export type DraggableDefaultProps = DraggableCoreDefaultProps & {
  axis: 'both' | 'x' | 'y' | 'none',
  bounds: Bounds | string | false,
  defaultClassName: string,
  defaultClassNameDragging: string,
  defaultClassNameDragged: string,
  defaultPosition: ControlPosition,
  scale: number,
};

export type DraggableProps = DraggableCoreProps & DraggableDefaultProps & {
  positionOffset: PositionOffsetControlPosition,
  position: ControlPosition,
};

const normTransform = (s: string): string => s.replace(/\s+/g, '');

// Core subtracts the reference's client rect. A descendant can still be
// anchored outside the scroller, either directly or through a wrapper.
function referenceScrollsWithParent(reference: HTMLElement | undefined, parent: HTMLElement): boolean {
  if (!reference || reference === parent || !parent.contains(reference)) return false;
  const win = parent.ownerDocument.defaultView!;
  for (let el: HTMLElement | null = reference; el && el !== parent; el = el.parentElement) {
    const {position} = win.getComputedStyle(el);
    if ((position === 'absolute' || position === 'fixed') && !parent.contains(el.offsetParent)) return false;
  }
  return true;
}

class Draggable extends DraggableCore<Partial<DraggableProps>, DraggableState> {
  declare props: DraggableProps;

  static displayName: string | undefined = 'Draggable';

  static defaultProps: DraggableProps = {
    ...DraggableCore.defaultProps,
    axis: 'both',
    bounds: false,
    defaultClassName: 'react-draggable',
    defaultClassNameDragging: 'react-draggable-dragging',
    defaultClassNameDragged: 'react-draggable-dragged',
    defaultPosition: {x: 0, y: 0},
    scale: 1,
  } as unknown as DraggableProps;

  static getDerivedStateFromProps(
    {position}: Partial<DraggableProps>,
    {prevPropsPosition}: DraggableState
  ): Partial<DraggableState> | null {
    if (position && (!prevPropsPosition || position.x !== prevPropsPosition.x || position.y !== prevPropsPosition.y)) {
      log('Draggable: getDerivedStateFromProps %j', {position, prevPropsPosition});
      return {x: position.x, y: position.y, prevPropsPosition: {...position}};
    }
    return null;
  }

  private _x: number;
  private _y: number;
  private _slackX = 0;
  private _slackY = 0;
  private _lastPropPos: ControlPosition | null;
  private _isHostChild = true;
  private _directDOM = true;
  private _lastTransform = '';
  private _directWritten: string | null = null;
  private _directRaw: string | null = null;
  // Cached CSS box insets (padding/margin/border) for string bounds when onDrag is a noop.
  // Live geometry (clientWidth/clientHeight/offsetLeft/offsetTop) is always read fresh.
  private _insetsCache: BoxInsets | null = null;
  private _boundNodeCache: HTMLElement | null = null;
  private _boundsKey: string | null = null;

  constructor(props: DraggableProps) {
    super(props);
    this._applyCoreScale = false;
    const x = props.position ? props.position.x : props.defaultPosition.x;
    const y = props.position ? props.position.y : props.defaultPosition.y;
    const prevPropsPosition = {...props.position};
    this.state = {dragging: false, dragged: false, x, y, prevPropsPosition, slackX: 0, slackY: 0, isElementSVG: false};
    this._x = x;
    this._y = y;
    this._lastPropPos = prevPropsPosition;

    if (props.position && !(props.onDrag || props.onStop)) {
      // oxlint-disable-next-line no-console
      console.warn(
        'A `position` was applied to this <Draggable>, without drag handlers. This will make this ' +
        'component effectively undraggable. Please attach `onDrag` or `onStop` handlers so you can adjust the ' +
        '`position` of this element.'
      );
    }
  }

  override componentDidMount(): void {
    super.componentDidMount();
    if (isSVGElement(this.findDOMNode())) {
      this.setState({isElementSVG: true});
    }
  }

  override componentWillUnmount(): void {
    super.componentWillUnmount();
    this._clearBoundsCache();
    if (this.state.dragging) this.setState({dragging: false});
  }

  private _readTransform(node: HTMLElement): string {
    return this.state.isElementSVG ? (node.getAttribute('transform') || '') : node.style.transform;
  }

  override componentDidUpdate(): void {
    const written = this._directWritten;
    if (written === null) return;
    const node = this.findDOMNode();
    if (node && this._readTransform(node) === written) {
      if (this._lastTransform === this._directRaw) return;
      if (this.state.isElementSVG) node.setAttribute('transform', this._lastTransform);
      else node.style.transform = this._lastTransform;
    }
    this._directWritten = null;
    this._directRaw = null;
  }

  private _canDirectDOM(node: HTMLElement): boolean {
    if (this._isHostChild) return true;
    const actual = this._readTransform(node);
    return actual === this._directWritten || normTransform(actual) === normTransform(this._lastTransform);
  }

  private _clearBoundsCache(): void {
    this._insetsCache = null;
    this._boundNodeCache = null;
    this._boundsKey = null;
  }

  private _syncPropPos(): void {
    if (this.state.prevPropsPosition !== this._lastPropPos) {
      this._lastPropPos = this.state.prevPropsPosition;
      this._x = this.state.x;
      this._y = this.state.y;
    }
  }

  private _applyTransform(node: HTMLElement, x: number, y: number, dragging: boolean): void {
    const {axis, defaultPosition, position, positionOffset} = this.props;
    const draggable = !position || dragging;
    const valid = position || defaultPosition;
    const tx = (axis === 'both' || axis === 'x') && draggable ? x : valid.x;
    const ty = (axis === 'both' || axis === 'y') && draggable ? y : valid.y;
    const val = getTranslation(tx, ty, positionOffset, this.state.isElementSVG ? '' : 'px');
    if (val === this._lastTransform) return;
    this._lastTransform = val;
    if (this.state.isElementSVG) node.setAttribute('transform', val);
    else node.style.transform = val;
    this._directWritten = dragging ? this._readTransform(node) : null;
    this._directRaw = dragging ? val : null;
  }

  private _parentScroll: {
    parent: HTMLElement, node: HTMLElement, style: CSSStyleDeclaration,
    left: number, top: number, x: number, y: number,
  } | null = null;

  protected override _readPoint(isStop: boolean, pt: {clientX: number, clientY: number}, node: HTMLElement): [number, number] {
    const point = super._readPoint(isStop, pt, node);
    const parent = node.parentElement;
    const prev = this.dragging && this._parentScroll?.parent === parent ? this._parentScroll : null;
    const {bounds, offsetParent} = this.props;
    const op = bounds === 'parent' || prev ? node.offsetParent : null;
    // Keep an active drag in the same scroll coordinates if bounds are disabled
    // or the parent becomes positioned. New drags still require a shared origin.
    if (!parent || !prev && (op == null || op === parent || op !== parent.offsetParent)) {
      this._parentScroll = null;
      return point;
    }

    const {scrollLeft, scrollTop} = parent;
    // Core includes the parent's scroll directly, or indirectly through a
    // descendant reference's moving client rect. Count it only once.
    const reference = offsetParent || op;
    if (reference === parent) {
      point[0] -= scrollLeft;
      point[1] -= scrollTop;
    }
    // Release does not render a new transform. Preserve the last move's
    // correction and leave any real pointer delta intact, even if onStop vetoes.
    if (isStop && prev) {
      point[0] += prev.x;
      point[1] += prev.y;
      return point;
    }
    const scroll = prev ?? {
      parent, node, style: node.ownerDocument.defaultView!.getComputedStyle(node),
      left: 0, top: 0, x: 0, y: 0,
    };
    if (scroll.node !== node) {
      scroll.node = node;
      scroll.style = node.ownerDocument.defaultView!.getComputedStyle(node);
    }
    const {position} = scroll.style;
    const movesWithParent = position !== 'absolute' && position !== 'fixed';
    const left = movesWithParent ? scrollLeft : 0;
    const top = movesWithParent ? scrollTop : 0;
    // Only scale new scroll deltas. A zoom change must not rescale earlier movement.
    if (prev && (left !== scroll.left || top !== scroll.top) && !referenceScrollsWithParent(offsetParent, parent)) {
      scroll.x += (left - scroll.left) * this.props.scale;
      scroll.y += (top - scroll.top) * this.props.scale;
    }
    scroll.left = left;
    scroll.top = top;
    this._parentScroll = scroll;
    point[0] += scroll.x;
    point[1] += scroll.y;
    return point;
  }

  private _resolveBounds(node: HTMLElement, bounds: Bounds | string): Bounds {
    if (typeof bounds !== 'string') return bounds;
    const scroll = bounds === 'parent' ? this._parentScroll : null;
    // When user supplies onDrag, layout/CSS/DOM can change inside the callback,
    // so re-read everything fresh (still 2 getComputedStyle calls vs 6 in v4).
    if (this.props.onDrag !== noop) {
      const bn = resolveBoundNode(node, bounds);
      return computeBounds(node, bn, readBoxInsets(node, bn), scroll);
    }
    if (!this._insetsCache || !this._boundNodeCache?.isConnected || this._boundsKey !== bounds) {
      const bn = resolveBoundNode(node, bounds);
      this._boundNodeCache = bn;
      this._insetsCache = readBoxInsets(node, bn);
      this._boundsKey = bounds;
    }
    return computeBounds(node, this._boundNodeCache, this._insetsCache, scroll);
  }

  protected override _emitStart(
    e: MouseTouchEvent,
    node: HTMLElement,
    _cx: number,
    _cy: number,
    coreDx: number,
    coreDy: number
  ): void | false {
    this._syncPropPos();
    if (this.props.onStart !== noop) {
      const dx = coreDx / this.props.scale;
      const dy = coreDy / this.props.scale;
      const data = {node, x: this._x + dx, y: this._y + dy, deltaX: dx, deltaY: dy, lastX: this._x, lastY: this._y};
      if (this.props.onStart(e, data) === false) return false;
    }
    this._clearBoundsCache();
    this._directWritten = null;
    this._directDOM = this._canDirectDOM(node);
    this.setState({dragging: true, dragged: true});
  }

  protected override _emitDrag(
    e: MouseTouchEvent,
    node: HTMLElement,
    _cx: number,
    _cy: number,
    coreDx: number,
    coreDy: number
  ): void | false {
    if (!this.state.dragging) return false;
    this._syncPropPos();

    const scale = this.props.scale;
    let dx = coreDx / scale;
    let dy = coreDy / scale;
    let x = this._x + dx;
    let y = this._y + dy;
    let slackX = 0;
    let slackY = 0;

    const {bounds} = this.props;
    if (bounds) {
      const origX = x;
      const origY = y;
      const resolved = this._resolveBounds(node, bounds);
      x += this._slackX;
      y += this._slackY;
      if (isNum(resolved.right)) x = Math.min(x, resolved.right);
      if (isNum(resolved.bottom)) y = Math.min(y, resolved.bottom);
      if (isNum(resolved.left)) x = Math.max(x, resolved.left);
      if (isNum(resolved.top)) y = Math.max(y, resolved.top);
      slackX = this._slackX + (origX - x);
      slackY = this._slackY + (origY - y);
      dx = x - this._x;
      dy = y - this._y;
    }

    if (this.props.onDrag !== noop) {
      if (this.props.onDrag(e, {node, x, y, deltaX: dx, deltaY: dy, lastX: this._x, lastY: this._y}) === false) {
        return false;
      }
    }

    if (!this.mounted) return;
    this._x = x;
    this._y = y;
    this._slackX = slackX;
    this._slackY = slackY;
    this._directDOM &&= this._canDirectDOM(node);
    if (this._directDOM) {
      this._applyTransform(node, x, y, true);
    } else {
      this.setState({x, y, slackX, slackY});
    }
  }

  protected override _emitStop(
    e: MouseTouchEvent,
    node: HTMLElement,
    _cx: number,
    _cy: number,
    coreDx: number,
    coreDy: number
  ): void | false {
    if (!this.state.dragging) return false;
    this._syncPropPos();
    if (this.props.onStop !== noop) {
      const scale = this.props.scale;
      const dx = coreDx / scale;
      const dy = coreDy / scale;
      let vetoed: boolean;
      try {
        vetoed = this.props.onStop(e, {node, x: this._x + dx, y: this._y + dy, deltaX: dx, deltaY: dy, lastX: this._x, lastY: this._y}) === false;
      } catch (error) {
        this._settle(node);
        throw error;
      }
      if (vetoed) return false;
    }
    this._settle(node);
  }

  private _settle(node: HTMLElement): void {
    this._parentScroll = null;
    this._clearBoundsCache();
    this._slackX = 0;
    this._slackY = 0;
    const {axis, position, defaultPosition} = this.props;
    const rest = position || defaultPosition;
    if (position || axis === 'y' || axis === 'none') this._x = rest.x;
    if (position || axis === 'x' || axis === 'none') this._y = rest.y;
    this._directDOM &&= this._canDirectDOM(node);
    this._directWritten = null;
    this._directRaw = null;
    if (this._directDOM) {
      this._applyTransform(node, this._x, this._y, false);
    }
    this.setState({dragging: false, x: this._x, y: this._y, slackX: 0, slackY: 0});
  }

  override render(): ReactElement {
    this._syncPropPos();
    const {
      axis,
      children,
      defaultPosition,
      defaultClassName,
      defaultClassNameDragging,
      defaultClassNameDragged,
      position,
      positionOffset,
    } = this.props;
    const draggable = !position || this.state.dragging;
    const valid = position || defaultPosition;
    const tx = (axis === 'both' || axis === 'x') && draggable ? this._x : valid.x;
    const ty = (axis === 'both' || axis === 'y') && draggable ? this._y : valid.y;

    const onlyChild = React.Children.only(children) as ReactElement<{className?: string, style?: React.CSSProperties}>;
    this._isHostChild = typeof onlyChild.type === 'string';

    let className = onlyChild.props.className || '';
    if (defaultClassName) className = className ? `${className} ${defaultClassName}` : defaultClassName;
    if (this.state.dragging && defaultClassNameDragging) className = className ? `${className} ${defaultClassNameDragging}` : defaultClassNameDragging;
    if (this.state.dragged && defaultClassNameDragged) className = className ? `${className} ${defaultClassNameDragged}` : defaultClassNameDragged;

    const val = getTranslation(tx, ty, positionOffset, this.state.isElementSVG ? '' : 'px');
    this._lastTransform = val;

    return React.cloneElement(onlyChild, {
      className,
      style: this.state.isElementSVG ? onlyChild.props.style : {...onlyChild.props.style, transform: val},
      transform: this.state.isElementSVG ? val : null,
      onMouseDown: this.onMouseDown,
      onMouseUp: this.onMouseUp,
      onTouchEnd: this.onTouchEnd,
    } as Record<string, unknown>);
  }
}

export {Draggable as default, DraggableCore};
