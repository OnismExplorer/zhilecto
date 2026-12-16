/// <reference lib="webworker" />
import { createLayout, type LayoutCommand } from "./layout";

// The knowledge graph's force layout, off the main thread (see ./layout.ts).
const scope = self as unknown as DedicatedWorkerGlobalScope;
const layout = createLayout((u) => scope.postMessage(u, [u.positions.buffer]));
scope.onmessage = (e: MessageEvent<LayoutCommand>) => layout.run(e.data);
