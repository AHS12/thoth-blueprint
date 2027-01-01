---
name: diagram-editor
description: Safely change the database diagram editor (drawn by the thoth-flow package), including table, note, zone, relationship, selection, locking, layout, keyboard, and viewport behavior. Use when changing editor components or diagram mutations.
---

# Diagram Editor

## Read First

- `src/lib/types.ts` for node, edge, column, and relationship data shapes.
- `src/store/store.ts` for the mutation API and persistence-facing state transitions.
- `src/components/DiagramEditor.tsx` for the store wiring, and `src/components/gpu/GpuDiagramCanvas.tsx` plus `src/components/gpu/diagramRenderers.ts` for the Thoth Flow canvas, its menus, controls and node drawing.
- The canvas is the `thoth-flow` npm package (WebGL2, with its own Canvas 2D fallback). Its API follows XY Flow's; see https://thoth-flow.ahs12.xyz. Fix renderer bugs in that package, not here.
- `src/lib/utils.ts` for ID, handle, position, lock, and relationship helpers.

## Change Rules

1. Use store actions such as `addNode`, `updateNode`, `deleteNodes`, `addEdge`, `updateEdge`, `deleteEdge`, `onNodesChange`, and `onEdgesChange` instead of mutating diagram arrays in a component.
2. Keep table IDs and column IDs stable. Handles usually encode a column ID plus a side suffix such as `${columnId}-right-source` or `${columnId}-left-target`; never parse these with a naive `split("-")` because IDs contain hyphens.
3. Treat nodes, notes, zones, and edges as distinct data types. A table soft-delete is not equivalent to removing a note or zone.
4. Preserve `sourceColumns`, `targetColumns`, `isComposite`, constraint metadata, and custom edge positions when updating relationships.
5. Check diagram lock, zone lock, and position-lock behavior on every new mutation entry point, not only the visible toolbar action.
6. When handling Thoth Flow changes (`onNodesChange`, `onConnect`, edge control drags), verify the change is forwarded to Zustand and survives the debounced IndexedDB save.
7. Preserve selection, clipboard, viewport, keyboard shortcut, and responsive canvas behavior.
8. A line the user bent keeps `bends` (waypoints, `src/lib/edgeBends.ts`) in its edge data, or in the field's `ref` for MongoDB. Older lines may have `centerX` / `centerY` instead. Use the helpers there: `hasRoute`, `withoutRoute`.
9. Drawings (`data.drawings`, optional on older diagrams) are their own node type. Their layering is worked out in `src/components/gpu/drawingLayers.ts` and never persisted: ink must stay behind the tables, or relationship lines go around it.

## Verification

- Type-check and lint after edits.
- Exercise create, edit, move, delete, restore, copy/paste, lock/unlock, relationship editing, and viewport persistence when relevant.
- For edge or handle changes, test simple and composite foreign keys and refresh the page before declaring persistence correct.
