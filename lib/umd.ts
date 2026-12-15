// UMD entry (webpack only): exposes Draggable directly as global ReactDraggable.
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any */
const {default: Draggable, DraggableCore} = require('./Draggable') as typeof import('./Draggable');

const root = Draggable as any;
root.default = Draggable;
root.DraggableCore = DraggableCore;
module.exports = root;
