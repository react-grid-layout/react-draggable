import * as React from 'react';
import {clampToBounds, getTranslation, log, resolveStringBounds} from './utils/dom';
import DraggableCore from './DraggableCore';
import type {
  ControlPosition,
  DraggableCoreDefaultProps,
  DraggableCoreProps,
  DraggableData,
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
    {position}: DraggableProps,
    {prevPropsPosition}: DraggableState
  ): Partial<DraggableState> | null {
    if (
      position &&
      (!prevPropsPosition || position.x !== prevPropsPosition.x || position.y !== prevPropsPosition.y)
    ) {
      log('Draggable: getDerivedStateFromProps %j', {position, prevPropsPosition});
      return {x: position.x, y: position.y, prevPropsPosition: {...position}};
    }
    return null;
  }

  constructor(props: DraggableProps) {
    super(props);
    this.state = {
      dragging: false,
      dragged: false,
      x: props.position ? props.position.x : props.defaultPosition.x,
      y: props.position ? props.position.y : props.defaultPosition.y,
      prevPropsPosition: {...props.position},
      slackX: 0,
      slackY: 0,
      isElementSVG: false,
    };

    if (props.position && !(props.onDrag || props.onStop)) {
      // eslint-disable-next-line no-console
      console.warn(
        'A `position` was applied to this <Draggable>, without drag handlers. This will make this ' +
        'component effectively undraggable. Please attach `onDrag` or `onStop` handlers so you can adjust the ' +
        '`position` of this element.'
      );
    }
  }

  override componentDidMount(): void {
    super.componentDidMount();
    if (typeof window.SVGElement !== 'undefined' && this.findDOMNode() instanceof window.SVGElement) {
      this.setState({isElementSVG: true});
    }
  }

  override componentWillUnmount(): void {
    super.componentWillUnmount();
    if (this.state.dragging) {
      this.setState({dragging: false});
    }
  }

  protected override _coreScale(): number {
    return 1;
  }

  private _createDraggableData(coreData: DraggableData): DraggableData {
    const {scale} = this.props;
    const dx = coreData.deltaX / scale;
    const dy = coreData.deltaY / scale;
    return {
      node: coreData.node,
      x: this.state.x + dx,
      y: this.state.y + dy,
      deltaX: dx,
      deltaY: dy,
      lastX: this.state.x,
      lastY: this.state.y,
    };
  }

  protected override _onCoreStart(e: MouseTouchEvent, coreData: DraggableData): void | false {
    log('Draggable: onDragStart: %j', coreData);
    if (this.props.onStart(e, this._createDraggableData(coreData)) === false) return false;
    this.setState({dragging: true, dragged: true});
  }

  protected override _onCoreDrag(e: MouseTouchEvent, coreData: DraggableData): void | false {
    if (!this.state.dragging) return false;
    log('Draggable: onDrag: %j', coreData);

    const uiData = this._createDraggableData(coreData);
    let x = uiData.x;
    let y = uiData.y;
    let slackX = 0;
    let slackY = 0;

    const {bounds} = this.props;
    if (bounds) {
      const origX = x;
      const origY = y;
      const resolved = typeof bounds === 'string' ? resolveStringBounds(coreData.node, bounds) : bounds;
      [x, y] = clampToBounds(resolved, x + this.state.slackX, y + this.state.slackY);
      slackX = this.state.slackX + (origX - x);
      slackY = this.state.slackY + (origY - y);
      uiData.x = x;
      uiData.y = y;
      uiData.deltaX = x - this.state.x;
      uiData.deltaY = y - this.state.y;
    }

    if (this.props.onDrag(e, uiData) === false) return false;
    this.setState({x, y, slackX, slackY});
  }

  protected override _onCoreStop(e: MouseTouchEvent, coreData: DraggableData): void | false {
    if (!this.state.dragging) return false;
    if (this.props.onStop(e, this._createDraggableData(coreData)) === false) return false;
    log('Draggable: onDragStop: %j', coreData);

    const next: Partial<DraggableState> = {dragging: false, slackX: 0, slackY: 0};
    if (this.props.position) {
      next.x = this.props.position.x;
      next.y = this.props.position.y;
    }
    this.setState(next as DraggableState);
  }

  override render(): ReactElement {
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
    const validPos = position || defaultPosition;
    const tx = (axis === 'both' || axis === 'x') && draggable ? this.state.x : validPos.x;
    const ty = (axis === 'both' || axis === 'y') && draggable ? this.state.y : validPos.y;

    const onlyChild = React.Children.only(children) as ReactElement<{
      className?: string,
      style?: React.CSSProperties,
    }>;

    let className = onlyChild.props.className || '';
    if (defaultClassName) className = className ? `${className} ${defaultClassName}` : defaultClassName;
    if (this.state.dragging && defaultClassNameDragging) {
      className = className ? `${className} ${defaultClassNameDragging}` : defaultClassNameDragging;
    }
    if (this.state.dragged && defaultClassNameDragged) {
      className = className ? `${className} ${defaultClassNameDragged}` : defaultClassNameDragged;
    }

    const svgTransform = this.state.isElementSVG ? getTranslation(tx, ty, positionOffset, '') : null;
    const style = this.state.isElementSVG
      ? onlyChild.props.style
      : {...onlyChild.props.style, transform: getTranslation(tx, ty, positionOffset, 'px')};

    return React.cloneElement(onlyChild, {
      className,
      style,
      transform: svgTransform,
      onMouseDown: this.onMouseDown,
      onMouseUp: this.onMouseUp,
      onTouchEnd: this.onTouchEnd,
    } as Partial<{
      className: string,
      style: React.CSSProperties,
      transform: string | null,
      onMouseDown: unknown,
      onMouseUp: unknown,
      onTouchEnd: unknown,
    }>);
  }
}

export {Draggable as default, DraggableCore};
