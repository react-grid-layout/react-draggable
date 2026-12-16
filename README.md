<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/react-grid-layout/react-draggable/master/assets/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/react-grid-layout/react-draggable/master/assets/logo-light.svg" />
    <img alt="react-draggable" src="https://raw.githubusercontent.com/react-grid-layout/react-draggable/master/assets/logo-light.svg" height="56" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/react-grid-layout/react-draggable/actions/workflows/ci.yml"><img src="https://github.com/react-grid-layout/react-draggable/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/react-draggable"><img src="https://img.shields.io/npm/v/react-draggable.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/react-draggable"><img src="https://img.shields.io/npm/dt/react-draggable.svg" alt="npm downloads" /></a>
</p>

<p align="center">
  A simple component for making elements draggable. Part of the <a href="https://github.com/react-grid-layout/react-grid-layout">react-grid-layout</a> family alongside <a href="https://github.com/react-grid-layout/react-resizable">react-resizable</a>.
</p>

<p align="center">
  <a href="https://react-grid-layout.github.io/react-draggable/"><strong>Demo</strong></a> ·
  <a href="CHANGELOG.md"><strong>Changelog</strong></a>
</p>

<p align="center">
  <img alt="react-draggable demo" src="https://user-images.githubusercontent.com/6365230/95649276-f3a02480-0b06-11eb-8504-e0614a780ba4.gif" />
</p>

```jsx
<Draggable>
  <div>I can now be moved around!</div>
</Draggable>
```

## Table of Contents

- [What's new in v5](#whats-new-in-v5)
- [Installation](#installation)
- [Compatibility](#compatibility)
- [Quick Start](#quick-start)
- [API](#api)
  - [Draggable](#draggable)
  - [DraggableCore](#draggablecore)
- [Using nodeRef](#using-noderef)
- [Controlled vs. Uncontrolled](#controlled-vs-uncontrolled)
- [Content Security Policy](#content-security-policy)
- [Contributing](#contributing)

## What's new in v5

Version 5 cuts `lib/` by 45% (1,544 -> 845 lines), removes every runtime dependency (`clsx` and `prop-types`), and eliminates mid-drag React re-renders. See [CHANGELOG.md](CHANGELOG.md#500-dec-15-2026) for the full list.

| Change | What changed |
| --- | --- |
| Zero runtime dependencies | Dropped `clsx` and `prop-types`. TypeScript declarations ship inline; runtime `PropTypes` checks are removed. |
| Direct-DOM mid-drag paint | `<Draggable>` extends `DraggableCore` directly (2 -> 1 Fiber) and writes `style.transform` directly during drag, committing React state once on stop. Read live coordinates from `onDrag(e, data)` or controlled `position`, not `ref.state` mid-drag. |
| Modern browsers only | Removed IE8/IE9 and vendor-prefix shims (`attachEvent`, `initMouseEvent`, `document.selection`, `getPrefix`). |
| Cached string `bounds` insets | Without `onDrag`, CSS padding/margin/border insets and selector targets cache per drag (dimensions stay live). Pass `onDrag` if external code mutates insets mid-drag. |
| Touch, axis, and typing fixes | Cleans up drags on `touchcancel`, fixes multitouch/nested touch leaks, stops cleanly when `onDrag` returns `false`, avoids jumps after unlocking `axis`, supports cross-window adopted elements, and fixes `React.lazy` types. |

## Installation

```bash
npm install react-draggable
# or
yarn add react-draggable
```

```js
// ES Modules
import Draggable from 'react-draggable';
import { DraggableCore } from 'react-draggable';

// CommonJS
const Draggable = require('react-draggable');
const { DraggableCore } = require('react-draggable');
```

TypeScript types are included.

## Compatibility

| Version | React Version | Notes |
|---------|---------------|-------|
| 5.x     | 16.3+         | Zero runtime dependencies, bundled TypeScript types |
| 4.x     | 16.3+         | |
| 3.x     | 15 - 16       | |
| 2.x     | 0.14 - 15     | |

## Quick Start

```jsx
import React, { useRef } from 'react';
import Draggable from 'react-draggable';

function App() {
  const nodeRef = useRef(null);

  return (
    <Draggable nodeRef={nodeRef}>
      <div ref={nodeRef}>Drag me!</div>
    </Draggable>
  );
}
```

View the [Demo](https://react-grid-layout.github.io/react-draggable/) and its [source](/example/example.js) for more examples.

## API

### `<Draggable>`

A `<Draggable>` element wraps an existing element and extends it with new event handlers and styles. It does not create a wrapper element in the DOM.

Draggable items are moved using CSS Transforms. This allows items to be dragged regardless of their current positioning (relative, absolute, or static). Elements can also be moved between drags without incident.

If the item you are dragging already has a CSS Transform applied, it will be overwritten by `<Draggable>`. Use an intermediate wrapper (`<Draggable><span>...</span></Draggable>`) in this case.

#### Child requirements

Give `<Draggable>` one child that renders a DOM element. It applies
`className` and `style` to that child, or `transform` for SVG. A Fragment
cannot apply those props to its contents. A custom component must forward
the props and ref to the same DOM node. See [Using nodeRef](#using-noderef).

```jsx
<Draggable nodeRef={nodeRef}>
  <div ref={nodeRef}>Drag me</div>
</Draggable>
```

This example leaves the styles on the Fragment, so the div does not move.

```jsx
<Draggable nodeRef={nodeRef}>
  <>
    <div ref={nodeRef}>Drag me</div>
  </>
</Draggable>
```

#### Props

```ts
type DraggableEventHandler = (e: Event, data: DraggableData) => void | false;

type DraggableData = {
  node: HTMLElement,
  x: number, y: number,
  deltaX: number, deltaY: number,
  lastX: number, lastY: number,
};
```

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `allowAnyClick` | `boolean` | `false` | Allow dragging on non-left-button clicks |
| `allowMobileScroll` | `boolean` | `false` | Don't prevent `touchstart`, allowing scrolling inside containers |
| `axis` | `'both' \| 'x' \| 'y' \| 'none'` | `'both'` | Axis to allow dragging on |
| `bounds` | `object \| string` | - | Restrict movement. Use `'parent'`, a CSS selector, or `{left, top, right, bottom}` |
| `cancel` | `string` | - | CSS selector for elements that should not initiate drag |
| `defaultClassName` | `string` | `'react-draggable'` | Class name applied to the element |
| `defaultClassNameDragging` | `string` | `'react-draggable-dragging'` | Class name applied while dragging |
| `defaultClassNameDragged` | `string` | `'react-draggable-dragged'` | Class name applied after drag |
| `defaultPosition` | `{x: number, y: number}` | `{x: 0, y: 0}` | Starting position |
| `disabled` | `boolean` | `false` | Disable dragging |
| `enableUserSelectHack` | `boolean` | `true` | Add `user-select: none` while dragging |
| `grid` | `[number, number]` | - | Snap to grid `[x, y]` |
| `handle` | `string` | - | CSS selector for the drag handle |
| `nodeRef` | `React.RefObject` | - | Ref to the DOM element. Required for React Strict Mode |
| `nonce` | `string` | - | CSP nonce for the injected user-select `<style>` element (see [Content Security Policy](#content-security-policy)) |
| `offsetParent` | `HTMLElement` | - | Custom offsetParent for drag calculations |
| `onDrag` | `DraggableEventHandler` | - | Called while dragging |
| `onMouseDown` | `(e: MouseEvent) => void` | - | Called on mouse down |
| `onStart` | `DraggableEventHandler` | - | Called when dragging starts. Return `false` to cancel |
| `onStop` | `DraggableEventHandler` | - | Called when dragging stops |
| `position` | `{x: number, y: number}` | - | Controlled position |
| `positionOffset` | `{x: number \| string, y: number \| string}` | - | Position offset (supports percentages) |
| `scale` | `number` | `1` | Scale factor for dragging inside transformed parents |

**Note:** Setting `className`, `style`, or `transform` on `<Draggable>` will error. Set them on the child element.

### `<DraggableCore>`

For users that require full control, `<DraggableCore>` provides drag callbacks without managing state or styles. It does not set any transforms; you must handle positioning yourself.

See [React-Resizable](https://github.com/react-grid-layout/react-resizable) and [React-Grid-Layout](https://github.com/react-grid-layout/react-grid-layout) for usage examples.

#### Props

`<DraggableCore>` accepts a subset of `<Draggable>` props:

- `allowAnyClick`
- `allowMobileScroll`
- `cancel`
- `disabled`
- `enableUserSelectHack`
- `grid`
- `handle`
- `nodeRef`
- `offsetParent`
- `onDrag`
- `onMouseDown`
- `onStart`
- `onStop`
- `scale`

## Using nodeRef

To avoid `ReactDOM.findDOMNode()` deprecation warnings in React Strict Mode, pass a `nodeRef` prop:

```jsx
function App() {
  const nodeRef = useRef(null);

  return (
    <Draggable nodeRef={nodeRef}>
      <div ref={nodeRef}>Drag me!</div>
    </Draggable>
  );
}
```

For custom components, forward both the ref and props:

```jsx
const MyComponent = forwardRef((props, ref) => (
  <div {...props} ref={ref}>Draggable content</div>
));

function App() {
  const nodeRef = useRef(null);

  return (
    <Draggable nodeRef={nodeRef}>
      <MyComponent ref={nodeRef} />
    </Draggable>
  );
}
```

## Controlled vs. Uncontrolled

`<Draggable>` is a 'batteries-included' component that manages its own state. For complete control, use `<DraggableCore>`.

For programmatic repositioning while using `<Draggable>`'s state management, pass the `position` prop:

```jsx
function ControlledDraggable() {
  const nodeRef = useRef(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  const handleDrag = (e, data) => {
    setPosition({ x: data.x, y: data.y });
  };

  const resetPosition = () => setPosition({ x: 0, y: 0 });

  return (
    <>
      <button onClick={resetPosition}>Reset</button>
      <Draggable nodeRef={nodeRef} position={position} onDrag={handleDrag}>
        <div ref={nodeRef}>Drag me or reset!</div>
      </Draggable>
    </>
  );
}
```

## Content Security Policy

To prevent text from being highlighted while dragging, react-draggable injects a
small `<style>` element into the document `<head>` the first time a drag starts
(the `enableUserSelectHack`, on by default). Under a strict Content Security
Policy that omits `'unsafe-inline'` from `style-src`, the browser blocks that
element and logs a CSP violation.

You have three ways to handle this:

1. **Pass a `nonce`.** Provide the same nonce your CSP header advertises and it's
   applied to the injected element:

   ```jsx
   <Draggable nonce={cspNonce}>
     <div>Drag me</div>
   </Draggable>
   ```

2. **Do nothing, if you use webpack.** When no `nonce` prop is given,
   react-draggable falls back to webpack's
   [`__webpack_nonce__`](https://webpack.js.org/guides/csp/) global if your build
   defines it — no per-component prop needed.

3. **Opt out of the injected style.** Set `enableUserSelectHack={false}` and add
   the two rules to your own (CSP-compliant) stylesheet:

   ```css
   .react-draggable-transparent-selection *::-moz-selection { all: inherit; }
   .react-draggable-transparent-selection *::selection { all: inherit; }
   ```

The nonce is only read when the element is first created. The same element is
shared by every `<Draggable>`/`<DraggableCore>` on the page, so set the nonce on
whichever instance drags first (or, more simply, set it consistently everywhere).

## Contributing

Interaction behavior is pinned by [golden traces](test/golden/README.md).
Explain golden diffs in your PR before regenerating them.

- Fork the project
- Run `yarn dev` to start the development server
- Make changes and add tests
- Run `yarn test` to ensure tests pass
- Submit a PR

### Release Checklist

1. Update CHANGELOG.md
2. Run `make release-patch`, `make release-minor`, or `make release-major`
3. Run `make publish`

## License

MIT
