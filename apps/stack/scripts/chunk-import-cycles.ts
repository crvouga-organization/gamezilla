import type { BundleFile } from './bundle-closure';

type DfsFrame = {
  readonly node: string;
  readonly neighbors: readonly string[];
  nextIndex: number;
};

type CycleStepContext = {
  readonly top: DfsFrame;
  readonly stack: DfsFrame[];
  readonly state: Map<string, 1 | 2>;
  readonly importsByPath: ReadonlyMap<string, readonly string[]>;
};

type CycleScanContext = {
  readonly start: BundleFile;
  readonly state: Map<string, 1 | 2>;
  readonly importsByPath: ReadonlyMap<string, readonly string[]>;
  readonly seen: Set<string>;
  readonly cycles: string[];
  readonly maxSteps: number;
};

function formatChunkCycle(
  stack: readonly DfsFrame[],
  target: string
): string | null {
  const start = stack.findIndex((frame) => frame.node === target);
  if (start === -1) return null;
  const loop = [...stack.slice(start).map((frame) => frame.node), target];
  return `Circular static chunk import: ${loop.join(' -> ')}`;
}

function advanceCycleFrame(ctx: CycleStepContext): string | null {
  const next = ctx.top.neighbors[ctx.top.nextIndex];
  if (next === undefined) {
    ctx.stack.pop();
    ctx.state.set(ctx.top.node, 2);
    return null;
  }
  ctx.top.nextIndex += 1;
  const nextState = ctx.state.get(next);
  if (nextState === 1) return formatChunkCycle(ctx.stack, next);
  if (nextState === 2) return null;
  const neighbors = ctx.importsByPath.get(next);
  if (neighbors === undefined) return null;
  ctx.state.set(next, 1);
  ctx.stack.push({ node: next, neighbors, nextIndex: 0 });
  return null;
}

function scanCyclesFrom(ctx: CycleScanContext): void {
  const stack: DfsFrame[] = [
    { node: ctx.start.path, neighbors: ctx.start.imports ?? [], nextIndex: 0 },
  ];
  ctx.state.set(ctx.start.path, 1);
  for (let step = 0; step < ctx.maxSteps; step += 1) {
    const top = stack.at(-1);
    if (top === undefined) return;
    const cycle = advanceCycleFrame({
      top,
      stack,
      state: ctx.state,
      importsByPath: ctx.importsByPath,
    });
    if (cycle !== null && !ctx.seen.has(cycle)) {
      ctx.seen.add(cycle);
      ctx.cycles.push(cycle);
    }
  }
}

export function chunkImportCycles(
  files: readonly BundleFile[]
): readonly string[] {
  const jsFiles = files.filter((file) => file.path.endsWith('.js'));
  const importsByPath = new Map(
    jsFiles.map((file) => [file.path, file.imports ?? []])
  );
  const edgeCount = jsFiles.reduce(
    (sum, file) => sum + (file.imports?.length ?? 0),
    0
  );
  const maxSteps = 2 * jsFiles.length + edgeCount + 1;
  const state = new Map<string, 1 | 2>();
  const seen = new Set<string>();
  const cycles: string[] = [];
  for (const file of jsFiles) {
    if (!state.has(file.path)) {
      scanCyclesFrom({
        start: file,
        state,
        importsByPath,
        seen,
        cycles,
        maxSteps,
      });
    }
  }
  return cycles;
}
