import React, { StrictMode, useRef, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import Draggable, { DraggableCore } from '../lib/Draggable';
import { createTouchEvent } from './testUtils';

function WrapDraggable({ children, draggableRef, ...props }) {
  const nodeRef = useRef(null);
  return (
    <Draggable ref={draggableRef} nodeRef={nodeRef} {...props}>
      {React.cloneElement(children, { ref: nodeRef })}
    </Draggable>
  );
}

function WrapCore({ children, coreRef, ...props }) {
  const nodeRef = useRef(null);
  return (
    <DraggableCore ref={coreRef} nodeRef={nodeRef} {...props}>
      {React.cloneElement(children, { ref: nodeRef })}
    </DraggableCore>
  );
}

function mouse(type, { x = 0, y = 0, button = 0, ctrlKey = false } = {}) {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button,
    ctrlKey,
    clientX: x,
    clientY: y,
  });
}

function stubBox(el, { offsetLeft = 0, offsetTop = 0, clientWidth = 0, clientHeight = 0, scrollLeft = 0, scrollTop = 0 } = {}) {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: offsetLeft });
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: offsetTop });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, value: scrollLeft });
  Object.defineProperty(el, 'scrollTop', { configurable: true, value: scrollTop });
}

describe('Public behavioral contract tests', () => {
  afterEach(() => {
    cleanup();
    document.body.className = '';
    const styleEl = document.getElementById('react-draggable-style-el');
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    delete globalThis.__webpack_nonce__;
    vi.restoreAllMocks();
  });

  describe('handle and cancel selector boundaries', () => {
    it('stops handle/cancel matching at the draggable root node', () => {
      const onStart = vi.fn();
      const { getByTestId } = render(
        <div className="outer-handle">
          <WrapCore handle=".outer-handle" onStart={onStart}>
            <div data-testid="drag">
              <span data-testid="inner">inner</span>
            </div>
          </WrapCore>
        </div>
      );
      getByTestId('inner').dispatchEvent(mouse('mousedown', { x: 10, y: 10 }));
      expect(onStart).not.toHaveBeenCalled();
    });

    it('lets cancel win over handle when both match', () => {
      const onStart = vi.fn();
      const { getByTestId } = render(
        <WrapCore handle=".handle" cancel="#nested" onStart={onStart}>
          <div>
            <div className="handle">
              <span id="nested" data-testid="nested">no</span>
            </div>
          </div>
        </WrapCore>
      );
      getByTestId('nested').dispatchEvent(mouse('mousedown', { x: 10, y: 10 }));
      expect(onStart).not.toHaveBeenCalled();
    });

    it('rejects ctrl+left-click unless allowAnyClick is true', () => {
      const onStartRejected = vi.fn();
      const { container: c1 } = render(
        <WrapCore onStart={onStartRejected}><div /></WrapCore>
      );
      c1.firstChild.dispatchEvent(mouse('mousedown', { x: 0, y: 0, button: 0, ctrlKey: true }));
      expect(onStartRejected).not.toHaveBeenCalled();

      const onStartAllowed = vi.fn();
      const { container: c2 } = render(
        <WrapCore allowAnyClick onStart={onStartAllowed}><div /></WrapCore>
      );
      c2.firstChild.dispatchEvent(mouse('mousedown', { x: 0, y: 0, button: 0, ctrlKey: true }));
      expect(onStartAllowed).toHaveBeenCalledTimes(1);
    });
  });

  describe('offsetParent, scroll, and scale math', () => {
    it('applies custom offsetParent rect, scroll, and scale accurately', () => {
      const offsetParent = document.createElement('div');
      document.body.appendChild(offsetParent);
      stubBox(offsetParent, { scrollLeft: 30, scrollTop: 40 });
      vi.spyOn(offsetParent, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20 });

      const onStart = vi.fn();
      const onDrag = vi.fn();
      const { container } = render(
        <WrapCore offsetParent={offsetParent} scale={2} onStart={onStart} onDrag={onDrag}>
          <div />
        </WrapCore>
      );

      container.firstChild.dispatchEvent(mouse('mousedown', { x: 100, y: 100 }));
      // (100 + 30 - 10) / 2 = 60, (100 + 40 - 20) / 2 = 60
      expect(onStart.mock.calls[0][1]).toMatchObject({ x: 60, y: 60, deltaX: 0, deltaY: 0 });

      // Simulate mid-drag scroll on offsetParent!
      stubBox(offsetParent, { scrollLeft: 50, scrollTop: 60 });
      offsetParent.dispatchEvent(new Event('scroll'));

      document.dispatchEvent(mouse('mousemove', { x: 120, y: 140 }));
      // (120 + 50 - 10) / 2 = 80, (140 + 60 - 20) / 2 = 90
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 80, y: 90, deltaX: 20, deltaY: 30, lastX: 60, lastY: 60 });

      document.dispatchEvent(mouse('mouseup', { x: 120, y: 140 }));
      document.body.removeChild(offsetParent);
    });
  });

  describe('bounds and slack compensation', () => {
    it('clamps to partial/negative object bounds without mutating the bounds object and applies slack', () => {
      const bounds = { left: -20, right: 50, top: 0 };
      const events = [];
      const { container } = render(
        <WrapDraggable bounds={bounds} onDrag={(_e, d) => events.push({ x: d.x, y: d.y, dx: d.deltaX, dy: d.deltaY })}>
          <div />
        </WrapDraggable>
      );
      const node = container.firstChild;

      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      // Drag well past right bound (50)
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 100, y: -30 })); });
      expect(events.at(-1)).toEqual({ x: 50, y: 0, dx: 50, dy: 0 });
      expect(node.style.transform).toBe('translate(50px,0px)');

      // Pull back 30px (still inside 50px slack) -> must NOT move yet!
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 70, y: -10 })); });
      expect(events.at(-1)).toEqual({ x: 50, y: 0, dx: 0, dy: 0 });

      // Pull back past original bound to x=40 -> now moves to 40
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 40, y: 15 })); });
      expect(events.at(-1)).toEqual({ x: 40, y: 15, dx: -10, dy: 15 });
      expect(node.style.transform).toBe('translate(40px,15px)');

      // Pull past left bound (-20)
      act(() => { document.dispatchEvent(mouse('mousemove', { x: -100, y: 500 })); });
      expect(events.at(-1)).toEqual({ x: -20, y: 500, dx: -60, dy: 485 });

      act(() => { document.dispatchEvent(mouse('mouseup', { x: -100, y: 500 })); });
      expect(bounds).toEqual({ left: -20, right: 50, top: 0 });
    });

    it('computes exact parent bounds with padding, border, margin, and offset', () => {
      const onDrag = vi.fn();
      const { container, getByTestId } = render(
        <div data-testid="parent">
          <WrapDraggable bounds="parent" onDrag={onDrag}>
            <div data-testid="child" />
          </WrapDraggable>
        </div>
      );
      const parent = getByTestId('parent');
      const child = getByTestId('child');
      stubBox(parent, { clientWidth: 300, clientHeight: 200 });
      stubBox(child, { offsetLeft: 31, offsetTop: 29, clientWidth: 40, clientHeight: 30 });
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
        if (el === parent) {
          return {
            paddingLeft: '17px', paddingTop: '7px', paddingRight: '11px', paddingBottom: '13px',
            marginLeft: '0px', marginTop: '0px', marginRight: '0px', marginBottom: '0px',
            borderLeftWidth: '5px', borderTopWidth: '2px', borderRightWidth: '3px', borderBottomWidth: '4px',
          };
        }
        return {
          paddingLeft: '8px', paddingTop: '2px', paddingRight: '4px', paddingBottom: '6px',
          marginLeft: '9px', marginTop: '3px', marginRight: '5px', marginBottom: '7px',
          borderLeftWidth: '4px', borderTopWidth: '1px', borderRightWidth: '2px', borderBottomWidth: '3px',
        };
      });

      // Expected:
      // left = -31 + 17 + 9 = -5
      // top  = -29 + 7 + 3 = -19
      // innerWidth(parent) = 300 - 17 - 11 = 272; outerWidth(child) = 40 + 4 + 2 = 46
      // right = 272 - 46 - 31 + 11 - 5 = 201
      // innerHeight(parent) = 200 - 7 - 13 = 180; outerHeight(child) = 30 + 1 + 3 = 34
      // bottom = 180 - 34 - 29 + 13 - 7 = 123
      act(() => { child.dispatchEvent(mouse('mousedown', { x: 100, y: 100 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 600, y: 500 })); });
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 201, y: 123 });
      expect(child.style.transform).toBe('translate(201px,123px)');

      act(() => { document.dispatchEvent(mouse('mousemove', { x: -500, y: -500 })); });
      expect(onDrag.mock.calls[1][1]).toMatchObject({ x: -5, y: -19 });
      expect(child.style.transform).toBe('translate(-5px,-19px)');

      act(() => { document.dispatchEvent(mouse('mouseup', { x: -500, y: -500 })); });
      void container;
    });

    it('resolves CSS selector bounds and throws on missing selector on move (not start)', () => {
      const { getByTestId } = render(
        <div>
          <WrapDraggable bounds="#missing-bounds">
            <div data-testid="child" />
          </WrapDraggable>
        </div>
      );
      const child = getByTestId('child');
      // Should NOT throw on mousedown
      let caught = null;
      const onErr = (e) => { e.preventDefault(); caught = e.error; };
      window.addEventListener('error', onErr);
      try {
        act(() => { child.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
        expect(caught).toBeNull();
        act(() => { document.dispatchEvent(mouse('mousemove', { x: 50, y: 50 })); });
        expect(caught).toBeInstanceOf(Error);
        expect(caught.message).toMatch(/Bounds selector "#missing-bounds" could not find an element/);
      } finally {
        window.removeEventListener('error', onErr);
      }
    });

    it('preserves exact bounds + grid + scale evaluation order', () => {
      const seen = [];
      const { container } = render(
        <WrapDraggable
          bounds={{ left: -10, top: -20, right: 35, bottom: 45 }}
          grid={[20, 30]}
          scale={2}
          onDrag={(_e, d) => seen.push({ x: d.x, y: d.y })}
        >
          <div />
        </WrapDraggable>
      );
      const node = container.firstChild;
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 10, y: 10 })); });
      // raw delta = (150, 180) -> grid [20, 30] snaps to (160, 180) -> / scale(2) = (80, 90) -> clamped to (35, 45)
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 160, y: 190 })); });
      expect(seen[0]).toEqual({ x: 35, y: 45 });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 160, y: 190 })); });
    });
  });

  describe('grid snapping edge cases', () => {
    it('snaps positive, negative, asymmetric, and midpoint deltas accurately', () => {
      const seen = [];
      const { container } = render(
        <WrapCore grid={[10, 20]} onDrag={(_e, d) => seen.push([d.deltaX, d.deltaY])}>
          <div />
        </WrapCore>
      );
      const node = container.firstChild;
      node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 }));
      // Midpoint 5 rounds to 10; 9 rounds to 0 on grid 20
      document.dispatchEvent(mouse('mousemove', { x: 5, y: 9 }));
      expect(seen[0]).toEqual([10, 0]);
      // From lastX=10, lastY=0 -> deltaX=-15 (Math.round(-1.5)=-1 -> -10), deltaY=-30 (Math.round(-1.5)=-1 -> -20)
      document.dispatchEvent(mouse('mousemove', { x: -5, y: -30 }));
      expect(seen[1]).toEqual([-10, -20]);
      document.dispatchEvent(mouse('mouseup', { x: -5, y: -30 }));
    });
  });

  describe('axis, controlled position, mid-drag parent re-renders, and SVG', () => {
    it('restricts DOM transform by axis while reporting full drag coordinates in callbacks', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <WrapDraggable axis="x" onDrag={onDrag}><div /></WrapDraggable>
      );
      const node = container.firstChild;
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 40, y: 90 })); });
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 40, y: 90 });
      expect(node.style.transform).toBe('translate(40px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 40, y: 90 })); });
      expect(node.style.transform).toBe('translate(40px,0px)');
    });

    it('reverts controlled component transform back to position prop on stop (even back to 0,0)', () => {
      const { container } = render(
        <WrapDraggable position={{ x: 0, y: 0 }} onStop={() => {}}><div /></WrapDraggable>
      );
      const node = container.firstChild;
      expect(node.style.transform).toBe('translate(0px,0px)');
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 100, y: 100 })); });
      expect(node.style.transform).toBe('translate(100px,100px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 100, y: 100 })); });
      expect(node.style.transform).toBe('translate(0px,0px)');
    });

    it('preserves live drag transform when an unrelated parent re-render occurs mid-drag', () => {
      let bump;
      function Parent() {
        const [n, setN] = useState(0);
        bump = () => setN((v) => v + 1);
        return (
          <WrapDraggable>
            <div data-testid="box" data-count={n} />
          </WrapDraggable>
        );
      }
      const { getByTestId } = render(<Parent />);
      const box = getByTestId('box');
      act(() => { box.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 75, y: 45 })); });
      expect(box.style.transform).toBe('translate(75px,45px)');

      act(() => { bump(); });
      expect(box.getAttribute('data-count')).toBe('1');
      expect(box.style.transform).toBe('translate(75px,45px)');

      act(() => { document.dispatchEvent(mouse('mouseup', { x: 75, y: 45 })); });
      expect(box.style.transform).toBe('translate(75px,45px)');
    });

    it('updates SVG transform attribute during drag and supports positionOffset', () => {
      const { container } = render(
        <WrapDraggable defaultPosition={{ x: 7, y: -3 }} positionOffset={{ x: '50%', y: '-25%' }}>
          <svg />
        </WrapDraggable>
      );
      const svg = container.firstChild;
      expect(svg.getAttribute('transform')).toBe('translate(50%, -25%)translate(7,-3)');
      act(() => { svg.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 20, y: 10 })); });
      expect(svg.getAttribute('transform')).toBe('translate(50%, -25%)translate(27,7)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 20, y: 10 })); });
      expect(svg.getAttribute('transform')).toBe('translate(50%, -25%)translate(27,7)');
    });
  });

  describe('touch multi-finger, user-select nonce, and release semantics', () => {
    it('tracks active touch identifier and ignores unrelated fingers', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <WrapCore onDrag={onDrag}><div /></WrapCore>
      );
      const node = container.firstChild;
      node.dispatchEvent(createTouchEvent('touchstart', { clientX: 10, clientY: 10, identifier: 7 }));
      // Unrelated touch identifier 99 -> ignored
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 99, clientY: 99, identifier: 99 }));
      expect(onDrag).not.toHaveBeenCalled();
      // Matching touch identifier 7 -> processed
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 35, clientY: 25, identifier: 7 }));
      expect(onDrag).toHaveBeenCalledTimes(1);
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 35, y: 25, deltaX: 25, deltaY: 15 });
      document.dispatchEvent(createTouchEvent('touchend', { clientX: 35, clientY: 25, identifier: 7 }));
    });

    it('falls back to __webpack_nonce__ and preserves Caret selection on stop', () => {
      globalThis.__webpack_nonce__ = 'wp-nonce-1';
      const removeAllRanges = vi.fn();
      vi.spyOn(window, 'getSelection').mockReturnValue({ type: 'Caret', removeAllRanges });

      const { container } = render(<WrapCore><div /></WrapCore>);
      const node = container.firstChild;
      node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 }));
      expect(document.getElementById('react-draggable-style-el').getAttribute('nonce')).toBe('wp-nonce-1');
      document.dispatchEvent(mouse('mouseup', { x: 0, y: 0 }));
      expect(removeAllRanges).not.toHaveBeenCalled();
    });

    it('reports release delta in onStop while retaining last move transform, and works under StrictMode', () => {
      const onStop = vi.fn();
      const { container } = render(
        <StrictMode>
          <WrapDraggable onStop={onStop}><div /></WrapDraggable>
        </StrictMode>
      );
      const node = container.firstChild;
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 50, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 80, y: 0 })); });
      expect(onStop.mock.calls[0][1]).toMatchObject({ x: 80, y: 0, deltaX: 30, lastX: 50 });
      expect(node.style.transform).toBe('translate(50px,0px)');
    });
  });
});
