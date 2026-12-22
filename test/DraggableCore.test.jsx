import React, { useRef } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import Draggable, { DraggableCore } from '../lib/Draggable';
import { simulateDrag, startDrag, moveDrag, endDrag, createTouchEvent, createMouseEvent } from './testUtils';

// Helper wrapper component that provides nodeRef (required in React 19)
function DraggableCoreWrapper({ children, coreRef, ...props }) {
  const nodeRef = useRef(null);
  return (
    <DraggableCore ref={coreRef} nodeRef={nodeRef} {...props}>
      {React.cloneElement(children, { ref: nodeRef })}
    </DraggableCore>
  );
}

describe('DraggableCore', () => {
  afterEach(() => {
    cleanup();
  });

  describe('rendering', () => {
    it('should render its child', () => {
      const { container } = render(
        <DraggableCoreWrapper>
          <div data-testid="child">Hello</div>
        </DraggableCoreWrapper>
      );
      expect(container.querySelector('[data-testid="child"]')).toBeTruthy();
      expect(container.textContent).toBe('Hello');
    });

    it('should accept a single child only', () => {
      // Suppress React error boundary logs for this test
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const nodeRef = React.createRef();

      // Use try/catch instead of expect().toThrow() to avoid stderr output
      let threw = false;
      try {
        render(
          <DraggableCore nodeRef={nodeRef}>
            <div>One</div>
            <div>Two</div>
          </DraggableCore>
        );
      } catch (e) {
        threw = true;
        expect(e.message).toContain('React.Children.only');
      }

      expect(threw).toBe(true);
      errorSpy.mockRestore();
    });
  });

  describe('mouse events', () => {
    it('should call onStart when mouse down', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(onStart).toHaveBeenCalledTimes(1);
    });

    it('should call onDrag during mouse move', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onDrag).toHaveBeenCalled();
      const callData = onDrag.mock.calls[0][1];
      expect(callData.deltaX).toBe(100);
      expect(callData.deltaY).toBe(100);
    });

    it('keeps drag coordinates continuous when the native offset parent changes', () => {
      const onDrag = vi.fn();
      const onStart = vi.fn();
      const { container } = render(
        <div>
          <DraggableCoreWrapper onStart={onStart} onDrag={onDrag}>
            <div />
          </DraggableCoreWrapper>
        </div>
      );
      const parent = container.firstChild;
      const node = parent.firstChild;
      let offsetParent = document.body;
      Object.defineProperty(node, 'offsetParent', { get: () => offsetParent });
      vi.spyOn(parent, 'getBoundingClientRect').mockReturnValue({ left: 50, top: 30 });
      vi.spyOn(parent, 'getClientRects').mockReturnValue([{}]);

      startDrag(node, { x: 80, y: 60 });
      moveDrag({ x: 100, y: 80 });
      expect(onDrag.mock.lastCall[1]).toMatchObject({ deltaX: 20, deltaY: 20 });

      offsetParent = parent;
      moveDrag({ x: 120, y: 100 });
      expect(onDrag.mock.lastCall[1]).toMatchObject({ deltaX: 20, deltaY: 20 });
      parent.scrollLeft = 10;
      moveDrag({ x: 130, y: 110 });
      expect(onDrag.mock.lastCall[1]).toMatchObject({ deltaX: 20, deltaY: 10 });
      endDrag(node, { x: 130, y: 110 });

      startDrag(node, { x: 130, y: 110 });
      expect(onStart.mock.lastCall[1]).toMatchObject({ x: 90, y: 80 });
      endDrag(node, { x: 130, y: 110 });
    });

    it.each(['removed', 'moved', 'moved and scrolled', 'removed before the switch', 'shared ancestor scrolled', 'scrolled during onStart'])('preserves drag coordinates when an explicit offset parent is %s', change => {
      const onDrag = vi.fn();
      const previousParent = document.createElement('div');
      const nextParent = document.createElement('div');
      const sharedParent = document.createElement('div');
      sharedParent.append(previousParent, nextParent);
      document.body.append(sharedParent);
      let previousLeft = 50;
      vi.spyOn(previousParent, 'getClientRects').mockImplementation(() => previousParent.isConnected ? [{}] : []);
      vi.spyOn(nextParent, 'getClientRects').mockReturnValue([{}]);
      vi.spyOn(previousParent, 'getBoundingClientRect').mockImplementation(() => ({
        left: previousParent.isConnected ? previousLeft - sharedParent.scrollLeft : 0,
        top: previousParent.isConnected ? 30 : 0,
      }));
      vi.spyOn(nextParent, 'getBoundingClientRect').mockImplementation(() => ({ left: 50 - sharedParent.scrollLeft, top: 30 }));
      const withParent = offsetParent => (
        <DraggableCoreWrapper onDrag={onDrag} offsetParent={offsetParent} onStart={() => {
          if (change === 'scrolled during onStart') previousParent.scrollLeft = 10;
        }}><div /></DraggableCoreWrapper>
      );
      const { container, rerender } = render(withParent(previousParent));
      const node = container.firstChild;
      try {
        startDrag(node, { x: 80, y: 60 });
        if (change !== 'scrolled during onStart') moveDrag({ x: 100, y: 80 });
        if (change === 'shared ancestor scrolled') {
          sharedParent.scrollLeft = 10;
        } else if (change === 'scrolled during onStart') {
          nextParent.scrollLeft = 10;
        } else if (change === 'moved' || change === 'moved and scrolled') {
          previousLeft = 150;
          if (change === 'moved and scrolled') previousParent.scrollLeft = 10;
        } else {
          previousParent.remove();
        }
        if (change === 'removed before the switch') {
          moveDrag({ x: 110, y: 90 });
          expect(onDrag.mock.lastCall[1]).toMatchObject({ deltaX: 10, deltaY: 10 });
        }
        rerender(withParent(nextParent));
        moveDrag({ x: 120, y: 100 });
        const delta = change === 'removed before the switch' ? 10 : change === 'scrolled during onStart' ? 40 : 20;
        expect(onDrag.mock.lastCall[1]).toMatchObject({
          deltaX: delta + (['moved and scrolled', 'shared ancestor scrolled', 'scrolled during onStart'].includes(change) ? 10 : 0),
          deltaY: delta,
        });
        endDrag(node, { x: 120, y: 100 });
      } finally {
        previousParent.remove();
        sharedParent.remove();
      }
    });

    it('should call onStop when mouse up', () => {
      const onStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStop={onStop}>
          <div />
        </DraggableCoreWrapper>
      );

      simulateDrag(container.firstChild, { from: { x: 0, y: 0 }, to: { x: 100, y: 100 } });
      expect(onStop).toHaveBeenCalledTimes(1);
    });

    it('should provide correct data in callbacks', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 50, y: 50 });
      moveDrag({ x: 150, y: 200 });

      const [event, data] = onDrag.mock.calls[0];
      expect(data.x).toBe(150);
      expect(data.y).toBe(200);
      expect(data.deltaX).toBe(100);
      expect(data.deltaY).toBe(150);
      expect(data.lastX).toBe(50);
      expect(data.lastY).toBe(50);
      expect(data.node).toBe(container.firstChild);
    });
  });

  describe('disabled state', () => {
    it('should not start dragging when disabled', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper disabled onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(onStart).not.toHaveBeenCalled();
    });
  });

  describe('cancellation', () => {
    it('preserves mouse coordinates when onDrag cancels', () => {
      const onStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={() => false} onStop={onStop}>
          <div />
        </DraggableCoreWrapper>
      );
      startDrag(container.firstChild, { x: 10, y: 20 });
      moveDrag({ x: 30, y: 50 });
      expect(onStop.mock.calls[0][1]).toMatchObject({ x: 30, y: 50, deltaX: 20, deltaY: 30 });
    });

    it('stops touch movement when onDrag cancels', () => {
      const onDrag = vi.fn(() => false);
      const onStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={onDrag} onStop={onStop}>
          <div />
        </DraggableCoreWrapper>
      );
      container.firstChild.dispatchEvent(createTouchEvent('touchstart', { clientX: 10, clientY: 20 }));
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 30, clientY: 50 }));
      expect(onStop).toHaveBeenCalledTimes(1);
      expect(onStop.mock.calls[0][1]).toMatchObject({ x: 30, y: 50, deltaX: 20, deltaY: 30 });
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 40, clientY: 60 }));
      expect(onDrag).toHaveBeenCalledTimes(1);
      document.dispatchEvent(createTouchEvent('touchend', { clientX: 40, clientY: 60 }));
      expect(onStop).toHaveBeenCalledTimes(1);
    });

    it('should cancel drag when onStart returns false', () => {
      const onStart = vi.fn(() => false);
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onStart).toHaveBeenCalled();
      expect(onDrag).not.toHaveBeenCalled();
    });

    it('should stop drag when onDrag returns false', () => {
      const onDrag = vi.fn(() => false);
      const onStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={onDrag} onStop={onStop}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onDrag).toHaveBeenCalled();
      expect(onStop).toHaveBeenCalled();
    });
  });

  describe('handle prop', () => {
    it('should only drag from handle', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper handle=".handle" onStart={onStart}>
          <div>
            <div className="handle">Handle</div>
            <div className="content">Content</div>
          </div>
        </DraggableCoreWrapper>
      );

      // Click on content - should not start drag
      startDrag(container.querySelector('.content'), { x: 0, y: 0 });
      expect(onStart).not.toHaveBeenCalled();

      // Click on handle - should start drag
      startDrag(container.querySelector('.handle'), { x: 0, y: 0 });
      expect(onStart).toHaveBeenCalled();
    });

    it('should work with nested elements in handle', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper handle=".handle" onStart={onStart}>
          <div>
            <div className="handle">
              <span className="nested">Nested</span>
            </div>
          </div>
        </DraggableCoreWrapper>
      );

      startDrag(container.querySelector('.nested'), { x: 0, y: 0 });
      expect(onStart).toHaveBeenCalled();
    });
  });

  describe('cancel prop', () => {
    it('should not drag from cancel elements', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper cancel=".cancel" onStart={onStart}>
          <div>
            <div className="cancel">Cancel</div>
            <div className="content">Content</div>
          </div>
        </DraggableCoreWrapper>
      );

      // Click on cancel - should not start drag
      startDrag(container.querySelector('.cancel'), { x: 0, y: 0 });
      expect(onStart).not.toHaveBeenCalled();

      // Click on content - should start drag
      startDrag(container.querySelector('.content'), { x: 0, y: 0 });
      expect(onStart).toHaveBeenCalled();
    });
  });

  describe('grid prop', () => {
    it('should snap movement to grid', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper grid={[50, 50]} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 30, y: 30 }); // Less than half grid, should snap to 50

      expect(onDrag).toHaveBeenCalled();
      const data = onDrag.mock.calls[0][1];
      expect(data.x).toBe(50);
      expect(data.y).toBe(50);
    });

    it('should not call onDrag if movement is less than grid', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper grid={[100, 100]} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 20, y: 20 }); // Much less than half grid

      // Should not be called because snapped delta is 0
      expect(onDrag).not.toHaveBeenCalled();
    });
  });

  describe('scale prop', () => {
    it('should adjust position based on scale', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper scale={2} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      const data = onDrag.mock.calls[0][1];
      // With scale 2, 100px movement = 50 logical units
      expect(data.deltaX).toBe(50);
      expect(data.deltaY).toBe(50);
    });

    it('should work with scale < 1', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper scale={0.5} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      const data = onDrag.mock.calls[0][1];
      // With scale 0.5, 100px movement = 200 logical units
      expect(data.deltaX).toBe(200);
      expect(data.deltaY).toBe(200);
    });
  });

  describe('allowAnyClick prop', () => {
    it('should only respond to left click by default', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      // Right click (button 2)
      container.firstChild.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 0,
        clientY: 0,
      }));
      expect(onStart).not.toHaveBeenCalled();
    });

    it('should respond to any click when allowAnyClick is true', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper allowAnyClick onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      // Right click (button 2)
      container.firstChild.dispatchEvent(new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: 0,
        clientY: 0,
      }));
      expect(onStart).toHaveBeenCalled();
    });
  });

  describe('nodeRef prop', () => {
    it.each([
      {name: 'Draggable', Component: Draggable},
      {name: 'DraggableCore', Component: DraggableCore},
    ])('warns once per $name instance without nodeRef on React 19', ({Component}) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        render(
          <React.StrictMode>
            <Component><div /></Component>
            <Component><div /></Component>
          </React.StrictMode>
        );
        expect(warn).toHaveBeenCalledTimes(2);
        for (const [message] of warn.mock.calls) {
          expect(message).toMatch(/React 19.*nodeRef.*#using-noderef/);
        }
      } finally {
        warn.mockRestore();
      }
    });

    it('reports a missing nodeRef when a drag starts on React 19', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const coreRef = React.createRef();
      try {
        render(<DraggableCore ref={coreRef}><div /></DraggableCore>);

        expect(() => coreRef.current.handleDragStart(new MouseEvent('mousedown')))
          .toThrow(/React 19.*nodeRef/);
      } finally {
        warn.mockRestore();
      }
    });

    it('keeps the existing error for a provided but unattached nodeRef', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const coreRef = React.createRef();
      try {
        render(
          <DraggableCore ref={coreRef} nodeRef={React.createRef()}>
            <div />
          </DraggableCore>
        );

        expect(warn).not.toHaveBeenCalled();
        expect(() => coreRef.current.handleDragStart(new MouseEvent('mousedown')))
          .toThrow('<DraggableCore> not mounted on DragStart!');
      } finally {
        warn.mockRestore();
      }
    });

    it('should use nodeRef instead of findDOMNode', () => {
      const onDrag = vi.fn();

      function TestComponent() {
        const nodeRef = useRef(null);
        return (
          <DraggableCore nodeRef={nodeRef} onDrag={onDrag}>
            <div ref={nodeRef} data-testid="target" />
          </DraggableCore>
        );
      }

      const { getByTestId } = render(<TestComponent />);
      const target = getByTestId('target');

      startDrag(target, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onDrag).toHaveBeenCalled();
      expect(onDrag.mock.calls[0][1].node).toBe(target);
    });

    it('should work with forwardRef components', () => {
      const onDrag = vi.fn();

      const CustomComponent = React.forwardRef((props, ref) => (
        <div {...props} ref={ref}>Custom</div>
      ));

      function TestComponent() {
        const nodeRef = useRef(null);
        return (
          <DraggableCore nodeRef={nodeRef} onDrag={onDrag}>
            <CustomComponent ref={nodeRef} data-testid="target" />
          </DraggableCore>
        );
      }

      const { getByTestId } = render(<TestComponent />);
      const target = getByTestId('target');

      startDrag(target, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onDrag).toHaveBeenCalled();
      expect(onDrag.mock.calls[0][1].node.textContent).toBe('Custom');
    });
  });

  describe('touch events', () => {
    it('ends a drag when the browser cancels its touch', () => {
      const onDrag = vi.fn();
      const onStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onDrag={onDrag} onStop={onStop}>
          <div />
        </DraggableCoreWrapper>
      );
      const node = container.firstChild;
      node.dispatchEvent(createTouchEvent('touchstart', { identifier: 0 }));
      const move = createTouchEvent('touchmove', { identifier: 0, clientX: 20, clientY: 30 });
      document.dispatchEvent(move);

      const otherCancel = createTouchEvent('touchcancel', { identifier: 1 });
      otherCancel.targetTouches = move.targetTouches;
      document.dispatchEvent(otherCancel);
      expect(onStop).not.toHaveBeenCalled();

      const cancel = createTouchEvent('touchcancel', { identifier: 0, clientX: 25, clientY: 35 });
      document.dispatchEvent(cancel);
      expect(onStop).toHaveBeenCalledTimes(1);
      expect(onStop).toHaveBeenCalledWith(cancel, expect.objectContaining({ node, x: 25, y: 35 }));

      document.dispatchEvent(move);
      document.dispatchEvent(createTouchEvent('touchend', { identifier: 0 }));
      expect(onDrag).toHaveBeenCalledTimes(1);
      expect(onStop).toHaveBeenCalledTimes(1);
    });

    it('removes its own listeners, with capture, when the drag ends', () => {
      const coreRef = React.createRef();
      const { container } = render(<DraggableCoreWrapper coreRef={coreRef}><div /></DraggableCoreWrapper>);
      container.firstChild.dispatchEvent(createTouchEvent('touchstart'));
      const remove = vi.spyOn(document, 'removeEventListener');
      document.dispatchEvent(createTouchEvent('touchend'));
      const capture = { capture: true };
      expect(remove).toHaveBeenCalledWith('touchcancel', coreRef.current.handleDragStop, capture);
      expect(remove).toHaveBeenCalledWith('touchend', coreRef.current.handleDragStop, capture);
      expect(remove).toHaveBeenCalledWith('touchmove', coreRef.current.handleDrag, capture);
      remove.mockRestore();
    });

    it('does not throw when a child onStop unmounts the whole tree mid-release', () => {
      const errors = [];
      const onError = (e) => { errors.push(e.error); e.preventDefault(); };
      window.addEventListener('error', onError);
      const parentStop = vi.fn();
      let unmountTree;
      const view = render(
        <DraggableCoreWrapper onStop={parentStop}>
          <div>
            <DraggableCoreWrapper onStop={() => unmountTree()}><span /></DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      unmountTree = view.unmount;
      view.container.querySelector('span').dispatchEvent(createTouchEvent('touchstart'));
      document.dispatchEvent(createTouchEvent('touchend'));
      window.removeEventListener('error', onError);
      expect(errors).toEqual([]);
      expect(parentStop).not.toHaveBeenCalled();
    });

    it('finishes every nested drag when a child onStop throws', () => {
      const errors = [];
      const onError = (e) => { errors.push(e.error); e.preventDefault(); };
      window.addEventListener('error', onError);
      const calls = [];
      const { container } = render(
        <DraggableCoreWrapper onDrag={() => calls.push('parentDrag')} onStop={() => calls.push('parentStop')}>
          <div>
            <DraggableCoreWrapper
              onDrag={() => calls.push('childDrag')}
              onStop={() => { calls.push('childStop'); throw new Error('boom'); }}
            >
              <span />
            </DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      container.querySelector('span').dispatchEvent(createTouchEvent('touchstart', { identifier: 3 }));
      document.dispatchEvent(createTouchEvent('touchcancel', { identifier: 3 }));
      document.body.dispatchEvent(createTouchEvent('touchstart', { identifier: 3 }));
      document.dispatchEvent(createTouchEvent('touchmove', { identifier: 3, clientX: 50 }));
      window.removeEventListener('error', onError);
      expect(errors.map((e) => e.message)).toEqual(['boom']);
      expect(calls).toEqual(['childStop', 'parentStop']);
    });

    it('returns false from handleDragStop when onStop vetoes', () => {
      const coreRef = React.createRef();
      const { container } = render(<DraggableCoreWrapper coreRef={coreRef} onStop={() => false}><div /></DraggableCoreWrapper>);
      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(coreRef.current.handleDragStop(createMouseEvent('mouseup'))).toBe(false);
      expect(coreRef.current.dragging).toBe(true);
    });

    it('runs a vetoing parent onStop once per native release', () => {
      const parentStop = vi.fn(() => false);
      const { container } = render(
        <DraggableCoreWrapper onStop={parentStop}>
          <div>
            <DraggableCoreWrapper><span /></DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      container.querySelector('span').dispatchEvent(createTouchEvent('touchstart'));
      document.dispatchEvent(createTouchEvent('touchcancel'));
      expect(parentStop).toHaveBeenCalledTimes(1);
    });

    it('detaches touch listeners when the same node is then pressed with the mouse', () => {
      const onDrag = vi.fn();
      const { container } = render(<DraggableCoreWrapper onDrag={onDrag}><div /></DraggableCoreWrapper>);
      const node = container.firstChild;
      node.dispatchEvent(createTouchEvent('touchstart'));
      startDrag(node, { x: 0, y: 0 });
      endDrag(node, { x: 0, y: 0 });
      document.dispatchEvent(createTouchEvent('touchcancel'));
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 70, clientY: 70 }));
      expect(onDrag).not.toHaveBeenCalled();
    });

    it('ignores another finger lifting while the dragged touch is still down', () => {
      const onStop = vi.fn();
      const { container } = render(<DraggableCoreWrapper onStop={onStop}><div /></DraggableCoreWrapper>);
      container.firstChild.dispatchEvent(createTouchEvent('touchstart', { identifier: 0 }));
      const end = createTouchEvent('touchend', { identifier: 1 });
      end.targetTouches = [{ identifier: 0, clientX: 0, clientY: 0 }];
      document.dispatchEvent(end);
      expect(onStop).not.toHaveBeenCalled();
    });

    it('ignores moves of another finger that leave the dragged touch in targetTouches', () => {
      const onDrag = vi.fn();
      const { container } = render(<DraggableCoreWrapper onDrag={onDrag}><div /></DraggableCoreWrapper>);
      container.firstChild.dispatchEvent(createTouchEvent('touchstart', { identifier: 0 }));
      const move = createTouchEvent('touchmove', { identifier: 1, clientX: 50, clientY: 50 });
      move.targetTouches = [{ identifier: 0, clientX: 30, clientY: 30 }, ...move.targetTouches];
      document.dispatchEvent(move);
      expect(onDrag).not.toHaveBeenCalled();
    });

    it('cleans up the touch drag when a mouse press lands on another draggable', () => {
      const onDrag = vi.fn();
      const { container } = render(
        <div>
          <DraggableCoreWrapper onDrag={onDrag}><div id="a" /></DraggableCoreWrapper>
          <DraggableCoreWrapper disabled><div id="b" /></DraggableCoreWrapper>
        </div>
      );
      container.querySelector('#a').dispatchEvent(createTouchEvent('touchstart'));
      startDrag(container.querySelector('#b'), { x: 0, y: 0 });
      document.dispatchEvent(createTouchEvent('touchcancel'));
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 70, clientY: 70 }));
      expect(onDrag).not.toHaveBeenCalled();
    });

    it('still ends the parent drag when the child stops propagation of the release', () => {
      const parentStop = vi.fn();
      const parentDrag = vi.fn();
      const swallow = (e) => e.stopImmediatePropagation();
      const { container } = render(
        <DraggableCoreWrapper onDrag={parentDrag} onStop={parentStop}>
          <div>
            <DraggableCoreWrapper onStop={swallow}><span /></DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      container.querySelector('span').dispatchEvent(createTouchEvent('touchstart', { clientX: 10, clientY: 20 }));
      document.dispatchEvent(createTouchEvent('touchend', { clientX: 10, clientY: 20 }));
      expect(parentStop).toHaveBeenCalledTimes(1);
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 70, clientY: 70 }));
      expect(parentDrag).not.toHaveBeenCalled();
    });

    it('still ends the parent drag when the child stops propagation of a cancel', () => {
      const parentStop = vi.fn();
      const swallow = (e) => e.stopImmediatePropagation();
      const { container } = render(
        <DraggableCoreWrapper onStop={parentStop}>
          <div>
            <DraggableCoreWrapper onStop={swallow}><span /></DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      container.querySelector('span').dispatchEvent(createTouchEvent('touchstart'));
      document.dispatchEvent(createTouchEvent('touchcancel'));
      expect(parentStop).toHaveBeenCalledTimes(1);
    });

    it('keeps a nested touch drag at its last accepted position when the child stops a move', () => {
      const parentStop = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStop={parentStop}>
          <div>
            <DraggableCoreWrapper onDrag={(e) => e.stopImmediatePropagation()}>
              <span />
            </DraggableCoreWrapper>
          </div>
        </DraggableCoreWrapper>
      );
      container.querySelector('span').dispatchEvent(createTouchEvent('touchstart', { clientX: 10, clientY: 20 }));
      document.dispatchEvent(createTouchEvent('touchmove', { clientX: 40, clientY: 50 }));
      document.dispatchEvent(createTouchEvent('touchend', { clientX: 60, clientY: 70 }));
      expect(parentStop.mock.calls[0][1]).toMatchObject({ x: 10, y: 20, deltaX: 0, deltaY: 0 });
    });

    it('should handle touch start', () => {
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      container.firstChild.dispatchEvent(createTouchEvent('touchstart', { clientX: 0, clientY: 0 }));
      expect(onStart).toHaveBeenCalled();
    });

    it('should call preventDefault on touchstart by default', () => {
      const { container } = render(
        <DraggableCoreWrapper>
          <div />
        </DraggableCoreWrapper>
      );

      const event = createTouchEvent('touchstart', { clientX: 0, clientY: 0 });
      let prevented = false;
      event.preventDefault = () => { prevented = true; };

      container.firstChild.dispatchEvent(event);
      expect(prevented).toBe(true);
    });

    it('should not call preventDefault when allowMobileScroll is true', () => {
      const { container } = render(
        <DraggableCoreWrapper allowMobileScroll>
          <div />
        </DraggableCoreWrapper>
      );

      const event = createTouchEvent('touchstart', { clientX: 0, clientY: 0 });
      let prevented = false;
      event.preventDefault = () => { prevented = true; };

      container.firstChild.dispatchEvent(event);
      expect(prevented).toBe(false);
    });
  });

  describe('onMouseDown prop', () => {
    it('should call onMouseDown callback', () => {
      const onMouseDown = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onMouseDown={onMouseDown}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(onMouseDown).toHaveBeenCalled();
    });

    it('should call onMouseDown even when disabled', () => {
      const onMouseDown = vi.fn();
      const onStart = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper disabled onMouseDown={onMouseDown} onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(onMouseDown).toHaveBeenCalled();
      expect(onStart).not.toHaveBeenCalled();
    });
  });

  describe('enableUserSelectHack prop', () => {
    it('should add transparent selection class by default', () => {
      const { container } = render(
        <DraggableCoreWrapper>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(document.body.classList.contains('react-draggable-transparent-selection')).toBe(true);

      endDrag(container.firstChild, { x: 0, y: 0 });
      // rAF mock immediately calls the callback
      expect(document.body.classList.contains('react-draggable-transparent-selection')).toBe(false);
    });

    it('should not add class when enableUserSelectHack is false', () => {
      const { container } = render(
        <DraggableCoreWrapper enableUserSelectHack={false}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      expect(document.body.classList.contains('react-draggable-transparent-selection')).toBe(false);
    });

    it('should not add user-select class when onStart returns false', () => {
      const onStart = vi.fn(() => false);
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart}>
          <div />
        </DraggableCoreWrapper>
      );

      // Ensure class is not present before drag
      expect(document.body.classList.contains('react-draggable-transparent-selection')).toBe(false);

      startDrag(container.firstChild, { x: 0, y: 0 });

      // onStart returned false, so user-select hack should not be applied
      expect(onStart).toHaveBeenCalled();
      expect(document.body.classList.contains('react-draggable-transparent-selection')).toBe(false);
    });
  });

  describe('nonce prop', () => {
    function removeStyleEl() {
      const el = document.getElementById('react-draggable-style-el');
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    beforeEach(removeStyleEl);
    afterEach(removeStyleEl);

    it('applies the nonce to the injected style element on drag start', () => {
      const { container } = render(
        <DraggableCoreWrapper nonce="test-nonce">
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      const styleEl = document.getElementById('react-draggable-style-el');
      expect(styleEl).not.toBe(null);
      expect(styleEl.getAttribute('nonce')).toBe('test-nonce');
    });
  });

  describe('unmount safety', () => {
    it('should track mounted state correctly', () => {
      const coreRef = React.createRef();
      render(
        <DraggableCoreWrapper coreRef={coreRef}>
          <div />
        </DraggableCoreWrapper>
      );

      // Verify mounted is true after mount
      expect(coreRef.current.mounted).toBe(true);

      // Store reference before unmount since ref.current becomes null
      const instance = coreRef.current;
      cleanup();

      // Verify mounted is false after unmount (using stored reference)
      expect(instance.mounted).toBe(false);
    });

    it('should not continue drag if onStart returns false', () => {
      const onStart = vi.fn(() => false);
      const onDrag = vi.fn();
      const { container } = render(
        <DraggableCoreWrapper onStart={onStart} onDrag={onDrag}>
          <div />
        </DraggableCoreWrapper>
      );

      startDrag(container.firstChild, { x: 0, y: 0 });
      moveDrag({ x: 100, y: 100 });

      expect(onStart).toHaveBeenCalled();
      // onDrag should not be called because onStart returned false
      expect(onDrag).not.toHaveBeenCalled();
    });
  });

  describe('touch events with handle', () => {
    it('should call preventDefault on touchstart when using handle', () => {
      const { container } = render(
        <DraggableCoreWrapper handle=".handle">
          <div>
            <div className="handle">Handle</div>
          </div>
        </DraggableCoreWrapper>
      );

      const handle = container.querySelector('.handle');
      const event = createTouchEvent('touchstart', { clientX: 0, clientY: 0 });
      let prevented = false;
      event.preventDefault = () => { prevented = true; };

      handle.dispatchEvent(event);
      expect(prevented).toBe(true);
    });

    it('should not call preventDefault on touchstart for cancel elements', () => {
      const { container } = render(
        <DraggableCoreWrapper cancel=".cancel">
          <div>
            <div className="cancel">Cancel</div>
            <div className="content">Content</div>
          </div>
        </DraggableCoreWrapper>
      );

      const cancel = container.querySelector('.cancel');
      const event = createTouchEvent('touchstart', { clientX: 0, clientY: 0 });
      let prevented = false;
      event.preventDefault = () => { prevented = true; };

      cancel.dispatchEvent(event);
      // Should not prevent default since drag was cancelled
      expect(prevented).toBe(false);
    });
  });

  describe('error handling', () => {
    it('should throw error when no children provided', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const nodeRef = React.createRef();

      let threw = false;
      try {
        render(<DraggableCore nodeRef={nodeRef} />);
      } catch (e) {
        threw = true;
        expect(e.message).toMatch(/React.Children.only|expected/i);
      }

      expect(threw).toBe(true);
      errorSpy.mockRestore();
    });
  });
});
