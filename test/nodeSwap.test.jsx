import React from 'react';
import {cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import Draggable, {DraggableCore} from '../lib/Draggable';
import {createMouseEvent, createTouchEvent} from './testUtils';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

for (const Component of [Draggable, DraggableCore]) {
  describe(Component.name, () => {
    it.each([false, true])('moves touchstart with the keyed child (strict=%s)', strict => {
      const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
      const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
      const counts = node => [add, remove].map(({mock}) =>
        mock.calls.filter(([type], i) => type === 'touchstart' && mock.contexts[i] === node).length
      );
      const nodeRef = React.createRef();
      const events = [];
      const record = e => { events.push(e.type); };
      const Wrapper = strict ? React.StrictMode : React.Fragment;
      const tree = key => (
        <Wrapper>
          <Component nodeRef={nodeRef} onStart={record} onDrag={record} onStop={record}>
            <div key={key} ref={nodeRef} />
          </Component>
        </Wrapper>
      );
      const {rerender, unmount} = render(tree(0));
      for (const key of [1, 2]) {
        const old = nodeRef.current;
        const [adds, removes] = counts(old);
        expect(adds - removes).toBe(1);
        rerender(tree(key - 1));
        expect(counts(old)).toEqual([adds, removes]);

        rerender(tree(key));
        const node = nodeRef.current;
        expect(node).not.toBe(old);
        const point = {clientX: 12, clientY: 8};
        fireEvent(node, createTouchEvent('touchstart'));
        fireEvent(document, createTouchEvent('touchmove', point));
        fireEvent(document, createTouchEvent('touchend', point));
        fireEvent(node, createMouseEvent('mousedown'));
        fireEvent(document, createMouseEvent('mousemove', point));
        fireEvent(document, createMouseEvent('mouseup', point));
        expect(events.splice(0)).toEqual([
          'touchstart', 'touchmove', 'touchend', 'mousedown', 'mousemove', 'mouseup'
        ]);
        expect(counts(old)).toEqual([adds, removes + 1]);
        expect(counts(node)).toEqual([1, 0]);
      }
      const last = nodeRef.current;
      nodeRef.current = null;
      unmount();
      expect(counts(last)).toEqual([1, 1]);
    });
  });
}
