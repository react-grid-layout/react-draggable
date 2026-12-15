import React, { useRef } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import Draggable from '../lib/Draggable';

function mouse(type, x, y) {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
}

describe('Performance ratchets', () => {
  afterEach(() => {
    cleanup();
    document.body.className = '';
    vi.restoreAllMocks();
  });

  it('triggers zero React child re-renders during a 200-move drag', () => {
    let renders = 0;
    const Child = React.forwardRef(function Child(props, ref) {
      renders++;
      return <div {...props} ref={ref}>Card</div>;
    });

    function Harness() {
      const nodeRef = useRef(null);
      return (
        <Draggable nodeRef={nodeRef}>
          <Child ref={nodeRef} />
        </Draggable>
      );
    }

    const { container } = render(<Harness />);
    const node = container.firstChild;

    act(() => { node.dispatchEvent(mouse('mousedown', 0, 0)); });
    renders = 0;

    for (let i = 1; i <= 200; i++) {
      document.dispatchEvent(mouse('mousemove', i, i));
    }

    expect(renders).toBe(0);
    expect(node.style.transform).toBe('translate(200px,200px)');

    act(() => { document.dispatchEvent(mouse('mouseup', 200, 200)); });
    expect(renders).toBe(1);
    expect(node.style.transform).toBe('translate(200px,200px)');
  });

  it('keeps getComputedStyle and querySelector O(1) across 200 uncontrolled bounded moves while tracking live size', () => {
    const parent = document.createElement('div');
    parent.className = 'perf-bounds';
    Object.defineProperty(parent, 'clientWidth', { configurable: true, value: 500 });
    Object.defineProperty(parent, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(parent, 'scrollLeft', { configurable: true, value: 0 });
    Object.defineProperty(parent, 'scrollTop', { configurable: true, value: 0 });
    document.body.appendChild(parent);

    const gcsSpy = vi.spyOn(window, 'getComputedStyle');
    const qsSpy = vi.spyOn(document, 'querySelector');

    const nodeRef = React.createRef();
    render(
      <Draggable nodeRef={nodeRef} bounds=".perf-bounds">
        <div ref={nodeRef} />
      </Draggable>,
      { container: parent }
    );
    const node = nodeRef.current;
    Object.defineProperty(node, 'offsetParent', { configurable: true, value: parent });
    Object.defineProperty(node, 'offsetLeft', { configurable: true, value: 0 });
    Object.defineProperty(node, 'offsetTop', { configurable: true, value: 0 });
    Object.defineProperty(node, 'clientWidth', { configurable: true, value: 100 });
    Object.defineProperty(node, 'clientHeight', { configurable: true, value: 100 });

    act(() => { node.dispatchEvent(mouse('mousedown', 0, 0)); });
    gcsSpy.mockClear();
    qsSpy.mockClear();

    for (let i = 1; i <= 200; i++) {
      document.dispatchEvent(mouse('mousemove', i, i));
    }

    expect(gcsSpy).toHaveBeenCalledTimes(2);
    expect(qsSpy).toHaveBeenCalledTimes(1);
    expect(node.style.transform).toBe('translate(200px,200px)');

    act(() => { document.dispatchEvent(mouse('mouseup', 200, 200)); });
    document.body.removeChild(parent);
  });

  it('skips redundant DOM style.transform writes while clamped against bounds', () => {
    const nodeRef = React.createRef();
    render(
      <Draggable nodeRef={nodeRef} bounds={{ right: 50, bottom: 50 }}>
        <div ref={nodeRef} />
      </Draggable>
    );
    const node = nodeRef.current;

    act(() => { node.dispatchEvent(mouse('mousedown', 0, 0)); });
    const transformSetter = vi.spyOn(node.style, 'transform', 'set');

    document.dispatchEvent(mouse('mousemove', 100, 100));
    expect(node.style.transform).toBe('translate(50px,50px)');
    expect(transformSetter).toHaveBeenCalledTimes(1);

    for (let i = 101; i <= 200; i++) {
      document.dispatchEvent(mouse('mousemove', i, i));
    }

    expect(transformSetter).toHaveBeenCalledTimes(1);
    act(() => { document.dispatchEvent(mouse('mouseup', 200, 200)); });
  });
});
