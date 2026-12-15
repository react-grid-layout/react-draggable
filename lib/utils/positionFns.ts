import {getTouch, offsetXYFromParent} from './domFns';

import type Draggable from '../Draggable';
import type {Bounds, ControlPosition, DraggableData, MouseTouchEvent} from './types';
import type DraggableCore from '../DraggableCore';

const int = (s: string): number => parseInt(s, 10);
export const isNum = (n: unknown): n is number => typeof n === 'number' && !Number.isNaN(n);

export function resolveStringBounds(node: HTMLElement, bounds: string): Bounds {
  const {ownerDocument} = node;
  const ownerWindow = ownerDocument.defaultView;
  if (!ownerWindow) {
    throw new Error('Cannot resolve the owner window of the draggable node.');
  }
  const boundNode = bounds === 'parent'
    ? node.parentNode
    : (node.getRootNode() as unknown as Element).querySelector(bounds);

  if (!(boundNode instanceof ownerWindow.HTMLElement)) {
    throw new Error(`Bounds selector "${bounds}" could not find an element.`);
  }
  const nodeStyle = ownerWindow.getComputedStyle(node);
  const boundStyle = ownerWindow.getComputedStyle(boundNode);
  const innerW = boundNode.clientWidth - int(boundStyle.paddingLeft) - int(boundStyle.paddingRight);
  const innerH = boundNode.clientHeight - int(boundStyle.paddingTop) - int(boundStyle.paddingBottom);
  const outerW = node.clientWidth + int(nodeStyle.borderLeftWidth) + int(nodeStyle.borderRightWidth);
  const outerH = node.clientHeight + int(nodeStyle.borderTopWidth) + int(nodeStyle.borderBottomWidth);

  return {
    left: -node.offsetLeft + int(boundStyle.paddingLeft) + int(nodeStyle.marginLeft),
    top: -node.offsetTop + int(boundStyle.paddingTop) + int(nodeStyle.marginTop),
    right: innerW - outerW - node.offsetLeft + int(boundStyle.paddingRight) - int(nodeStyle.marginRight),
    bottom: innerH - outerH - node.offsetTop + int(boundStyle.paddingBottom) - int(nodeStyle.marginBottom),
  };
}

export function clampToBounds(bounds: Bounds, x: number, y: number): [number, number] {
  if (isNum(bounds.right)) x = Math.min(x, bounds.right);
  if (isNum(bounds.bottom)) y = Math.min(y, bounds.bottom);
  if (isNum(bounds.left)) x = Math.max(x, bounds.left);
  if (isNum(bounds.top)) y = Math.max(y, bounds.top);
  return [x, y];
}

export function getBoundPosition(draggable: Draggable, x: number, y: number): [number, number] {
  const {bounds} = draggable.props;
  if (!bounds) return [x, y];
  const node = requireDOMNode(draggable);
  const resolved = typeof bounds === 'string' ? resolveStringBounds(node, bounds) : bounds;
  return clampToBounds(resolved, x, y);
}

export function snapToGrid(grid: [number, number], pendingX: number, pendingY: number): [number, number] {
  return [
    Math.round(pendingX / grid[0]) * grid[0],
    Math.round(pendingY / grid[1]) * grid[1],
  ];
}

export function getControlPosition(
  e: MouseTouchEvent,
  touchIdentifier: number | null | undefined,
  draggableCore: DraggableCore
): ControlPosition | null {
  const touchObj = typeof touchIdentifier === 'number' ? getTouch(e, touchIdentifier) : null;
  if (typeof touchIdentifier === 'number' && !touchObj) return null;
  const node = requireDOMNode(draggableCore);
  const offsetParent = draggableCore.props.offsetParent || node.offsetParent || node.ownerDocument.body;
  return offsetXYFromParent(touchObj || e, offsetParent as HTMLElement, draggableCore.props.scale);
}

export function createCoreData(draggable: DraggableCore, x: number, y: number): DraggableData {
  const node = requireDOMNode(draggable);
  if (!isNum(draggable.lastX)) {
    return {node, deltaX: 0, deltaY: 0, lastX: x, lastY: y, x, y};
  }
  return {
    node,
    deltaX: x - draggable.lastX,
    deltaY: y - draggable.lastY,
    lastX: draggable.lastX,
    lastY: draggable.lastY,
    x,
    y,
  };
}

export function createDraggableData(draggable: Draggable, coreData: DraggableData): DraggableData {
  const {scale} = draggable.props;
  const dx = coreData.deltaX / scale;
  const dy = coreData.deltaY / scale;
  return {
    node: coreData.node,
    x: draggable.state.x + dx,
    y: draggable.state.y + dy,
    deltaX: dx,
    deltaY: dy,
    lastX: draggable.state.x,
    lastY: draggable.state.y,
  };
}

export function requireDOMNode(draggable: Draggable | DraggableCore): HTMLElement {
  const node = draggable.findDOMNode();
  if (!node) throw new Error('<DraggableCore>: Unmounted during event!');
  return node;
}
