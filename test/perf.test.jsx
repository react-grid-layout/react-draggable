import React, { useRef } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import Draggable, { DraggableCore } from '../lib/Draggable';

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
    // Single commit on drag stop to sync React state and remove dragging class.
    expect(renders).toBe(1);
    expect(node.style.transform).toBe('translate(200px,200px)');
  });

  it('keeps layout queries O(1) across 200 bounded mousemoves and invalidates on scroll/resize', () => {
    const parent = document.createElement('div');
    parent.className = 'perf-bounds';
    Object.defineProperty(parent, 'clientWidth', { configurable: true, value: 500 });
    Object.defineProperty(parent, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(parent, 'scrollLeft', { configurable: true, value: 0 });
    Object.defineProperty(parent, 'scrollTop', { configurable: true, value: 0 });
    document.body.appendChild(parent);

    const gcsSpy = vi.spyOn(window, 'getComputedStyle');
    const gbcrSpy = vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20 });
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

    act(() => { node.dispatchEvent(mouse('mousedown', 10, 20)); });
    // 1 initial rect read on mousedown
    expect(gbcrSpy).toHaveBeenCalledTimes(1);

    gcsSpy.mockClear();
    gbcrSpy.mockClear();
    qsSpy.mockClear();

    for (let i = 1; i <= 200; i++) {
      document.dispatchEvent(mouse('mousemove', 10 + i, 20 + i));
    }

    // Bounds resolved lazily ONCE on first move (2 getComputedStyle + 1 querySelector),
    // and ZERO getBoundingClientRect calls across all 200 moves!
    expect(gcsSpy).toHaveBeenCalledTimes(2);
    expect(qsSpy).toHaveBeenCalledTimes(1);
    expect(gbcrSpy).toHaveBeenCalledTimes(0);
    expect(node.style.transform).toBe('translate(200px,200px)');

    // Scroll invalidates cached geometry; resize invalidates it again.
    parent.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(mouse('mousemove', 220, 230));
    expect(gbcrSpy).toHaveBeenCalledTimes(1);
    expect(gcsSpy).toHaveBeenCalledTimes(4);

    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(mouse('mousemove', 230, 240));
    expect(gbcrSpy).toHaveBeenCalledTimes(2);
    expect(gcsSpy).toHaveBeenCalledTimes(6);
    expect(qsSpy).toHaveBeenCalledTimes(3);

    act(() => { document.dispatchEvent(mouse('mouseup', 230, 240)); });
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
    // Hit the right/bottom bound on the first move
    document.dispatchEvent(mouse('mousemove', 100, 100));
    expect(node.style.transform).toBe('translate(50px,50px)');

    let transformWrites = 0;
    const origDesc = Object.getOwnPropertyDescriptor(node.style, 'transform')
      || Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node.style), 'transform');
    if (origDesc && origDesc.configurable) {
      Object.defineProperty(node.style, 'transform', {
        configurable: true,
        get() { return origDesc.get.call(this); },
        set(v) { transformWrites++; origDesc.set.call(this, v); },
      });
    }

    for (let i = 101; i <= 200; i++) {
      document.dispatchEvent(mouse('mousemove', i, i));
    }

    expect(transformWrites).toBe(0);
    act(() => { document.dispatchEvent(mouse('mouseup', 200, 200)); });
  });

  it('handles 1000 DraggableCore moves with zero mid-drag getBoundingClientRect calls', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const gbcrSpy = vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue({ left: 5, top: 5 });

    const nodeRef = React.createRef();
    let lastX = 0;
    render(
      <DraggableCore nodeRef={nodeRef} onDrag={(_e, d) => { lastX = d.x; }}>
        <div ref={nodeRef} />
      </DraggableCore>,
      { container: parent }
    );
    const node = nodeRef.current;
    Object.defineProperty(node, 'offsetParent', { configurable: true, value: parent });

    node.dispatchEvent(mouse('mousedown', 5, 5));
    expect(gbcrSpy).toHaveBeenCalledTimes(1);

    for (let i = 1; i <= 1000; i++) {
      document.dispatchEvent(mouse('mousemove', 5 + i, 5 + i));
    }

    expect(gbcrSpy).toHaveBeenCalledTimes(1);
    expect(lastX).toBe(1000);
    document.dispatchEvent(mouse('mouseup', 1005, 1005));
    document.body.removeChild(parent);
  });
});
