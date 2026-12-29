import React, { StrictMode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import Draggable, { DraggableCore } from '../lib/Draggable';
import { createTouchEvent } from './testUtils';

function WrapDraggable({ children, ...props }) {
  const nodeRef = useRef(null);
  return (
    <Draggable nodeRef={nodeRef} {...props}>
      {React.cloneElement(children, { ref: nodeRef })}
    </Draggable>
  );
}

function WrapCore({ children, ...props }) {
  const nodeRef = useRef(null);
  return (
    <DraggableCore nodeRef={nodeRef} {...props}>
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

function stubBox(el, {
  offsetLeft = 0, offsetTop = 0, clientWidth = 0, clientHeight = 0,
  offsetWidth = clientWidth, offsetHeight = clientHeight, scrollLeft = 0, scrollTop = 0
} = {}) {
  Object.defineProperty(el, 'offsetLeft', { configurable: true, value: offsetLeft });
  Object.defineProperty(el, 'offsetTop', { configurable: true, value: offsetTop });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: offsetWidth });
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: offsetHeight });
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

  describe('offsetParent, dynamic layout shifts, shadow scroll, and scale math', () => {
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

      stubBox(offsetParent, { scrollLeft: 50, scrollTop: 60 });
      document.dispatchEvent(mouse('mousemove', { x: 120, y: 140 }));
      // (120 + 50 - 10) / 2 = 80, (140 + 60 - 20) / 2 = 90
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 80, y: 90, deltaX: 20, deltaY: 30, lastX: 60, lastY: 60 });

      document.dispatchEvent(mouse('mouseup', { x: 120, y: 140 }));
      document.body.removeChild(offsetParent);
    });

    it('tracks live offsetParent rect shifts during drag (left-edge resize handle and onStart shift)', () => {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      let left = 100;
      let top = 50;
      vi.spyOn(parent, 'getBoundingClientRect').mockImplementation(() => ({ left, top }));

      let width = 200;
      const widths = [];
      const seenY = [];
      const { container } = render(
        <WrapCore
          offsetParent={parent}
          onStart={() => { top += 40; }}
          onDrag={(_e, d) => {
            width -= d.x;
            left += d.x;
            widths.push(width);
            seenY.push(d.y);
          }}
        >
          <div />
        </WrapCore>
      );

      container.firstChild.dispatchEvent(mouse('mousedown', { x: 100, y: 60 }));
      for (let step = 1; step <= 5; step++) {
        document.dispatchEvent(mouse('mousemove', { x: 100 - step * 10, y: 100 }));
      }
      expect(widths).toEqual([210, 220, 230, 240, 250]);
      expect(seenY[0]).toBe(10);
      document.dispatchEvent(mouse('mouseup', { x: 50, y: 100 }));
      document.body.removeChild(parent);
    });

    it('reflects mid-drag scrolling inside a ShadowRoot', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const scroller = document.createElement('div');
      stubBox(scroller, { scrollTop: 0 });
      vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0 });
      shadow.appendChild(scroller);

      const seenY = [];
      const nodeRef = React.createRef();
      const { unmount } = render(
        <DraggableCore nodeRef={nodeRef} offsetParent={scroller} onDrag={(_e, d) => seenY.push(d.y)}>
          <div ref={nodeRef} />
        </DraggableCore>,
        { container: scroller }
      );

      nodeRef.current.dispatchEvent(mouse('mousedown', { x: 10, y: 10 }));
      stubBox(scroller, { scrollTop: 100 });
      scroller.dispatchEvent(new Event('scroll'));
      document.dispatchEvent(mouse('mousemove', { x: 10, y: 11 }));
      expect(seenY).toEqual([111]);

      document.dispatchEvent(mouse('mouseup', { x: 10, y: 11 }));
      unmount();
      document.body.removeChild(host);
    });
  });

  describe('bounds and slack compensation', () => {
    it('clamps to partial/negative object bounds, preserves slack, and resets slack on stop', () => {
      const bounds = { left: -20, right: 50, top: 0 };
      const events = [];
      const { container } = render(
        <WrapDraggable bounds={bounds} onDrag={(_e, d) => events.push({ x: d.x, y: d.y, dx: d.deltaX, dy: d.deltaY })}>
          <div />
        </WrapDraggable>
      );
      const node = container.firstChild;

      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 100, y: -30 })); });
      expect(events.at(-1)).toEqual({ x: 50, y: 0, dx: 50, dy: 0 });
      expect(node.style.transform).toBe('translate(50px,0px)');

      act(() => { document.dispatchEvent(mouse('mousemove', { x: 70, y: -10 })); });
      expect(events.at(-1)).toEqual({ x: 50, y: 0, dx: 0, dy: 0 });

      act(() => { document.dispatchEvent(mouse('mousemove', { x: 40, y: 15 })); });
      expect(events.at(-1)).toEqual({ x: 40, y: 15, dx: -10, dy: 15 });
      expect(node.style.transform).toBe('translate(40px,15px)');

      act(() => { document.dispatchEvent(mouse('mousemove', { x: 120, y: 15 })); });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 120, y: 15 })); });
      expect(bounds).toEqual({ left: -20, right: 50, top: 0 });

      // Second drag starting from x=50 moving left by 10 must move immediately (slack reset on stop)
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 50, y: 15 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 40, y: 15 })); });
      expect(events.at(-1)).toEqual({ x: 40, y: 15, dx: -10, dy: 0 });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 40, y: 15 })); });
    });

    it('computes exact parent bounds with padding, border, margin, and offset', () => {
      const onDrag = vi.fn();
      const { getByTestId } = render(
        <div data-testid="parent">
          <WrapDraggable bounds="parent" onDrag={onDrag}>
            <div data-testid="child" />
          </WrapDraggable>
        </div>
      );
      const parent = getByTestId('parent');
      const child = getByTestId('child');
      stubBox(parent, { clientWidth: 300, clientHeight: 200 });
      stubBox(child, { offsetLeft: 31, offsetTop: 29, clientWidth: 40, clientHeight: 30, offsetWidth: 46, offsetHeight: 34 });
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

      act(() => { child.dispatchEvent(mouse('mousedown', { x: 100, y: 100 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 600, y: 500 })); });
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 201, y: 123 });
      expect(child.style.transform).toBe('translate(201px,123px)');

      act(() => { document.dispatchEvent(mouse('mousemove', { x: -500, y: -500 })); });
      expect(onDrag.mock.calls[1][1]).toMatchObject({ x: -5, y: -19 });
      expect(child.style.transform).toBe('translate(-5px,-19px)');

      act(() => { document.dispatchEvent(mouse('mouseup', { x: -500, y: -500 })); });
    });

    it.each([
      [12.5, '-25%'], ['12.5px', '-25%'], ['1.25e1px', '-2.5E+1%']
    ])('adjusts selector bounds for offsets %s and %s as the child resizes', (x, y) => {
      const onDrag = vi.fn();
      const { getByTestId } = render(
        <div className="container" data-testid="parent" style={{ padding: 0 }}>
          <WrapDraggable bounds=".container" positionOffset={{ x, y }} onDrag={onDrag}>
            <div data-testid="child" style={{ margin: 0, borderWidth: 0 }} />
          </WrapDraggable>
        </div>
      );
      const child = getByTestId('child');
      stubBox(getByTestId('parent'), { clientWidth: 300, clientHeight: 200 });
      stubBox(child, { clientWidth: 100, clientHeight: 80 });

      act(() => { child.dispatchEvent(mouse('mousedown')); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 400, y: 300 })); });
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 187.5, y: 140 });

      stubBox(child, { clientWidth: 60, clientHeight: 40 });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 450, y: 350 })); });
      expect(onDrag.mock.calls[1][1]).toMatchObject({ x: 227.5, y: 170, deltaX: 40, deltaY: 30 });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: -100, y: -100 })); });
      expect(onDrag.mock.calls[2][1]).toMatchObject({ x: -12.5, y: 10 });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: -100, y: -100 })); });
    });

    it('includes classic scrollbars in the child bounds and default translation box', () => {
      const onDrag = vi.fn();
      const { getByTestId } = render(
        <div data-testid="parent" style={{ padding: 0 }}>
          <WrapDraggable bounds="parent" positionOffset={{ x: '-50%', y: '-50%' }} onDrag={onDrag}>
            <div data-testid="child" style={{ margin: 0, border: '2px solid', overflow: 'scroll' }} />
          </WrapDraggable>
        </div>
      );
      const child = getByTestId('child');
      stubBox(getByTestId('parent'), { clientWidth: 300, clientHeight: 200 });
      // Each axis includes two 2px borders and a 15px scrollbar.
      stubBox(child, { clientWidth: 100, clientHeight: 80, offsetWidth: 119, offsetHeight: 99 });
      act(() => { child.dispatchEvent(mouse('mousedown')); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: -100, y: -100 })); });
      expect(onDrag.mock.calls[0][1]).toMatchObject({ x: 59.5, y: 49.5 });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 400, y: 300 })); });
      expect(onDrag.mock.calls[1][1]).toMatchObject({ x: 240.5, y: 150.5 });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 400, y: 300 })); });
    });

    it('keeps explicit object bounds in drag coordinates with positionOffset', () => {
      const { getByTestId } = render(
        <WrapDraggable bounds={{ right: 40 }} positionOffset={{ x: 15, y: 0 }}>
          <div data-testid="child" />
        </WrapDraggable>
      );
      const child = getByTestId('child');
      act(() => { child.dispatchEvent(mouse('mousedown')); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 100 })); });
      expect(child.style.transform).toBe('translate(15px, 0px)translate(40px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 100 })); });
    });

    it('tracks live parent growth, child shrink, and selector prop changes mid-drag', () => {
      let setSelector;
      function Harness() {
        const [sel, setSel] = useState('.box-a');
        setSelector = setSel;
        return (
          <div>
            <div className="box-a" data-testid="box-a" />
            <div className="box-b" data-testid="box-b" />
            <WrapDraggable bounds={sel}>
              <div data-testid="child" />
            </WrapDraggable>
          </div>
        );
      }
      const { getByTestId } = render(<Harness />);
      const boxA = getByTestId('box-a');
      const boxB = getByTestId('box-b');
      const child = getByTestId('child');
      stubBox(boxA, { clientWidth: 200, clientHeight: 200 });
      stubBox(boxB, { clientWidth: 400, clientHeight: 400 });
      stubBox(child, { clientWidth: 100, clientHeight: 100 });
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({
        paddingLeft: '0px', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px',
        marginLeft: '0px', marginTop: '0px', marginRight: '0px', marginBottom: '0px',
        borderLeftWidth: '0px', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px',
      });

      act(() => { child.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 150, y: 0 })); });
      expect(child.style.transform).toBe('translate(100px,0px)');

      // Grow boxA live and shrink child live mid-drag
      stubBox(boxA, { clientWidth: 350, clientHeight: 200 });
      stubBox(child, { clientWidth: 50, clientHeight: 100 });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 300, y: 0 })); });
      expect(child.style.transform).toBe('translate(300px,0px)');

      // Switch selector prop to .box-b (400 - 50 = 350)
      act(() => { setSelector('.box-b'); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 500, y: 0 })); });
      expect(child.style.transform).toBe('translate(350px,0px)');

      act(() => { document.dispatchEvent(mouse('mouseup', { x: 500, y: 0 })); });

      // Second drag after margin change (with no onDrag) must pick up fresh insets
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => ({
        paddingLeft: '0px', paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px',
        marginLeft: '0px', marginTop: '0px', marginRight: el === child ? '40px' : '0px', marginBottom: '0px',
        borderLeftWidth: '0px', borderTopWidth: '0px', borderRightWidth: '0px', borderBottomWidth: '0px',
      }));
      act(() => { child.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 500, y: 0 })); });
      expect(child.style.transform).toBe('translate(310px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 500, y: 0 })); });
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
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 36, y: 190 })); });
      expect(seen[0]).toEqual({ x: 10, y: 45 });
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 36, y: 190 })); });
    });

    it('preserves bound slack when controlled parent commits synchronously in onDrag (flushSync)', () => {
      const xs = [];
      function SyncControlled() {
        const [pos, setPos] = useState({ x: 0, y: 0 });
        return (
          <WrapDraggable
            position={pos}
            bounds={{ left: 0, right: 100 }}
            onDrag={(_e, d) => {
              xs.push(d.x);
              flushSync(() => setPos({ x: d.x, y: d.y }));
            }}
          >
            <div data-testid="box" />
          </WrapDraggable>
        );
      }

      const { getByTestId } = render(<SyncControlled />);
      const box = getByTestId('box');
      act(() => { box.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      for (const x of [80, 150, 110, 100, 90]) {
        document.dispatchEvent(mouse('mousemove', { x, y: 0 }));
      }
      expect(xs).toEqual([80, 100, 100, 100, 90]);
      expect(box.style.transform).toBe('translate(90px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 90, y: 0 })); });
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
      document.dispatchEvent(mouse('mousemove', { x: 5, y: 9 }));
      expect(seen[0]).toEqual([10, 0]);
      document.dispatchEvent(mouse('mousemove', { x: -5, y: -30 }));
      expect(seen[1]).toEqual([-10, -20]);
      document.dispatchEvent(mouse('mouseup', { x: -5, y: -30 }));
    });
  });

  describe('axis, controlled position, composed transforms, mid-drag re-renders, and SVG', () => {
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

    it('preserves composed child transforms and inner-element style forwarding', () => {
      const Rotated = React.forwardRef(function Rotated({ style, ...rest }, ref) {
        return <div ref={ref} {...rest} style={{ ...style, transform: `${style.transform} rotate(5deg)` }} />;
      });

      let setRotPos;
      function RotatedHarness() {
        const [pos, setPos] = useState({ x: 0, y: 0 });
        setRotPos = setPos;
        return (
          <WrapDraggable position={pos} onStop={() => {}}>
            <Rotated data-testid="rot" />
          </WrapDraggable>
        );
      }

      const { getByTestId } = render(<RotatedHarness />);
      const rot = getByTestId('rot');
      expect(rot.style.transform).toBe('translate(0px,0px) rotate(5deg)');
      // Idle controlled position update before any drag must preserve rotation
      act(() => { setRotPos({ x: 20, y: 30 }); });
      expect(rot.style.transform).toBe('translate(20px,30px) rotate(5deg)');
      act(() => { rot.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 30, y: 20 })); });
      expect(rot.style.transform).toBe('translate(50px,50px) rotate(5deg)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 30, y: 20 })); });
      expect(rot.style.transform).toBe('translate(20px,30px) rotate(5deg)');

      const InnerForward = React.forwardRef(function InnerForward({ style, ...rest }, ref) {
        return (
          <div ref={ref} {...rest} data-testid="outer">
            <div data-testid="inner" style={style} />
          </div>
        );
      });
      let setInnerPos;
      function InnerHarness() {
        const [pos, setPos] = useState({ x: 0, y: 0 });
        setInnerPos = setPos;
        return <WrapDraggable position={pos} onStop={() => {}}><InnerForward /></WrapDraggable>;
      }
      const { getByTestId: get2 } = render(<InnerHarness />);
      const outer = get2('outer');
      const inner = get2('inner');
      act(() => { setInnerPos({ x: 20, y: 30 }); });
      expect(outer.style.transform).toBe('');
      expect(inner.style.transform).toBe('translate(20px,30px)');
      act(() => { outer.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 30, y: 30 })); });
      expect(outer.style.transform).toBe('');
      expect(inner.style.transform).toBe('translate(50px,60px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 30, y: 30 })); });
      expect(outer.style.transform).toBe('');
      expect(inner.style.transform).toBe('translate(20px,30px)');

      const TiltOnDrag = React.forwardRef(function TiltOnDrag({ style, className, ...rest }, ref) {
        const dragging = (className || '').includes('react-draggable-dragging');
        const transform = dragging ? `${style.transform} rotate(5deg)` : style.transform;
        return <div ref={ref} className={className} {...rest} style={{ ...style, transform }} />;
      });
      const { getByTestId: get3 } = render(
        <WrapDraggable><TiltOnDrag data-testid="tilt" /></WrapDraggable>
      );
      const tilt = get3('tilt');
      expect(tilt.style.transform).toBe('translate(0px,0px)');
      act(() => { tilt.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      expect(tilt.style.transform).toBe('translate(0px,0px) rotate(5deg)');
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 30, y: 30 })); });
      expect(tilt.style.transform).toBe('translate(30px,30px) rotate(5deg)');
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 40, y: 40 })); });
      expect(tilt.style.transform).toBe('translate(40px,40px) rotate(5deg)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 40, y: 40 })); });
      expect(tilt.style.transform).toBe('translate(40px,40px)');

      // Tilt-on-drag with synchronous controlled commit in onDrag (flushSync / React 16-17)
      function SyncTiltHarness() {
        const [pos, setPos] = useState({ x: 0, y: 0 });
        return (
          <WrapDraggable position={pos} onDrag={(_e, d) => flushSync(() => setPos({ x: d.x, y: d.y }))}>
            <TiltOnDrag data-testid="sync-tilt" />
          </WrapDraggable>
        );
      }
      const { getByTestId: get4 } = render(<SyncTiltHarness />);
      const syncTilt = get4('sync-tilt');
      act(() => { syncTilt.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      expect(syncTilt.style.transform).toBe('translate(0px,0px) rotate(5deg)');
      document.dispatchEvent(mouse('mousemove', { x: 30, y: 40 }));
      expect(syncTilt.style.transform).toBe('translate(30px,40px) rotate(5deg)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 30, y: 40 })); });
      expect(syncTilt.style.transform).toBe('translate(30px,40px)');

      // Lagging controlled position matching React's last memoized transform still resyncs DOM
      let setLagPos;
      let bumpLag;
      function LaggingHarness() {
        const [pos, setPos] = useState({ x: 0, y: 0 });
        const [tick, setTick] = useState(0);
        setLagPos = setPos;
        bumpLag = () => setTick((t) => t + 1);
        return (
          <WrapDraggable position={pos} onStop={() => {}}>
            <div data-testid="lag" data-tick={tick} />
          </WrapDraggable>
        );
      }
      const { getByTestId: get5 } = render(<LaggingHarness />);
      const lag = get5('lag');
      act(() => { lag.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 20, y: 0 })); });
      act(() => { bumpLag(); }); // React memoizes translate(20px,0px)
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 60, y: 0 })); });
      expect(lag.style.transform).toBe('translate(60px,0px)');
      act(() => { setLagPos({ x: 20, y: 0 }); }); // matches React memoizedProps -> componentDidUpdate resyncs DOM
      expect(lag.style.transform).toBe('translate(20px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 60, y: 0 })); });

      // Controlled snap-back on a pass-through custom child when browser rounds CSS float readback (e.g. scale=1.5)
      const PassThrough = React.forwardRef(function PassThrough(props, ref) {
        return <div ref={ref} {...props} />;
      });
      const { getByTestId: get6 } = render(
        <WrapDraggable position={{ x: 0, y: 0 }} scale={1.5} onStop={() => {}}>
          <PassThrough data-testid="rounded" />
        </WrapDraggable>
      );
      const rounded = get6('rounded');
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(rounded.style), 'transform');
      let stored = rounded.style.transform;
      Object.defineProperty(rounded.style, 'transform', {
        configurable: true,
        get: () => stored,
        set: (v) => {
          stored = String(v).replace(/-?\d+\.\d+/g, (m) => String(Number(Number(m).toPrecision(6))));
          desc?.set?.call(rounded.style, stored);
        },
      });
      act(() => { rounded.dispatchEvent(mouse('mousedown', { x: 10, y: 10 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 20, y: 10 })); });
      expect(rounded.style.transform).toBe('translate(6.66667px,0px)');
      act(() => { document.dispatchEvent(mouse('mouseup', { x: 20, y: 10 })); });
      expect(rounded.style.transform).toBe('translate(0px,0px)');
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
    it('reconciles direct DOM transform when axis changes mid-drag without a position prop change', () => {
      const nodeRef = React.createRef();
      const { rerender } = render(
        <Draggable nodeRef={nodeRef} axis="both">
          <div ref={nodeRef}>drag</div>
        </Draggable>
      );
      const node = nodeRef.current;
      act(() => { node.dispatchEvent(mouse('mousedown', { x: 0, y: 0 })); });
      act(() => { document.dispatchEvent(mouse('mousemove', { x: 50, y: 0 })); });
      expect(node.style.transform).toBe('translate(50px,0px)');

      rerender(
        <Draggable nodeRef={nodeRef} axis="y">
          <div ref={nodeRef}>drag</div>
        </Draggable>
      );
      expect(node.style.transform).toBe('translate(0px,0px)');

      act(() => { document.dispatchEvent(mouse('mouseup', { x: 50, y: 0 })); });
      expect(node.style.transform).toBe('translate(0px,0px)');
    });

    it('tracks active touch identifier and ignores unrelated off-element fingers', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <WrapCore onDrag={onDrag}><div /></WrapCore>
      );
      const node = container.firstChild;
      node.dispatchEvent(createTouchEvent('touchstart', { clientX: 10, clientY: 10, identifier: 7 }));
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 99, clientY: 99, identifier: 99 }));
      expect(onDrag).not.toHaveBeenCalled();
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
