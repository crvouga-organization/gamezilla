import { present } from '@pkgs/assert-root-shared-ts/present';
import * as z from 'zod';
import { validateNumberlinkDefinition } from './numberlink-definition';
import { endpointOwners, pathIssues } from './numberlink-path-validation';
import { slots, track } from './numberlink-terrain';
import {
  createAcceptanceGate,
  type NumberlinkAction,
  type NumberlinkDefinition,
  type NumberlinkIssue,
  type NumberlinkPath,
  type NumberlinkState,
  sameCell,
  type Validation,
} from './numberlink-types';

const acceptedStates = createAcceptanceGate<NumberlinkState>();

const cellSchema = z
  .object({ x: z.number().int(), y: z.number().int() })
  .strict();
const numberlinkStateSchema = z
  .object({
    moves: z.number().int().nonnegative().optional(),
    paths: z
      .array(
        z
          .object({
            pairId: z.string().min(1).max(64),
            cells: z.array(cellSchema).min(1).max(400),
          })
          .strict()
      )
      .max(200),
  })
  .strict();

export function validateNumberlinkState(
  definition: NumberlinkDefinition,
  input: unknown
): Validation<NumberlinkState> {
  const board = validateNumberlinkDefinition(definition);
  if (!board.valid) return board;
  if (acceptedStates.wasAccepted(input, board.value))
    return { valid: true, value: input };
  const parsed = numberlinkStateSchema.safeParse(input);
  if (!parsed.success)
    return {
      valid: false,
      issues: [
        {
          code: 'invalid_state',
          message:
            'This progress cannot be read. Keep your saved attempt and open another attempt.',
        },
      ],
    };
  const issues: NumberlinkIssue[] = [];
  const occupied = new Set<string>();
  const seen = new Set<string>();
  const endpoints = endpointOwners(board.value);
  for (const path of parsed.data.paths) {
    const pair = board.value.pairs.find((entry) => entry.id === path.pairId);
    if (pair === undefined)
      issues.push({
        code: 'unknown_pair',
        message: 'Choose a pair on this board.',
        pairId: path.pairId,
      });
    else if (seen.has(path.pairId))
      issues.push({
        code: 'duplicate_path',
        message: 'Each pair has only one path.',
        pairId: path.pairId,
      });
    else
      issues.push(
        ...pathIssues(path, {
          definition: board.value,
          pair,
          occupied,
          endpoints,
        })
      );
    seen.add(path.pairId);
  }
  return issues.length === 0
    ? { valid: true, value: acceptedStates.accept(parsed.data, board.value) }
    : { valid: false, issues };
}

export function connectedPairs(
  definition: NumberlinkDefinition,
  state: NumberlinkState
): readonly string[] {
  const byId = new Map(state.paths.map((path) => [path.pairId, path]));
  return definition.pairs
    .filter((pair) => {
      const path = byId.get(pair.id);
      if (path === undefined || path.cells.length < 2) return false;
      const first = present(path.cells[0], 'path.cells[0]');
      const last = present(
        path.cells[path.cells.length - 1],
        'path.cells[path.cells.length - 1]'
      );
      return (
        pair.endpoints.some((cell) => sameCell(cell, first)) &&
        pair.endpoints.some((cell) => sameCell(cell, last)) &&
        !sameCell(first, last)
      );
    })
    .map((pair) => pair.id);
}

export function numberlinkComplete(
  definition: NumberlinkDefinition,
  state: NumberlinkState
): boolean {
  if (!validateNumberlinkState(definition, state).valid) return false;
  if (connectedPairs(definition, state).length !== definition.pairs.length)
    return false;
  return (
    state.paths.reduce((count, path) => count + path.cells.length, 0) ===
    slots(definition)
  );
}

function cutPaths(
  paths: readonly NumberlinkPath[],
  action: NumberlinkAction,
  definition?: NumberlinkDefinition
): readonly NumberlinkPath[] {
  const drawn = new Set(
    action.cells.map((cell, i) => track(definition, cell, action.cells[i - 1]))
  );
  return paths.flatMap((path): readonly NumberlinkPath[] => {
    if (path.pairId === action.pairId) return [];
    const cut = path.cells.findIndex((cell, i) =>
      drawn.has(track(definition, cell, path.cells[i - 1]))
    );
    if (cut < 0) return [path];
    return cut > 1
      ? [{ pairId: path.pairId, cells: path.cells.slice(0, cut) }]
      : [];
  });
}

type OwnerIndex = {
  readonly width: number;
  readonly ownerPath: Int16Array;
  readonly ownerStep: Int16Array;
  readonly paths: readonly NumberlinkPath[];
  readonly minCut: Int16Array;
};

function indexPathOwners(
  state: NumberlinkState,
  definition: NumberlinkDefinition
): OwnerIndex {
  const width = definition.width;
  const size = width * definition.height;
  const ownerPath = new Int16Array(size).fill(-1);
  const ownerStep = new Int16Array(size);
  for (const [pathIndex, path] of state.paths.entries()) {
    for (const [stepIndex, cell] of path.cells.entries()) {
      const pos = cell.y * width + cell.x;
      ownerPath[pos] = pathIndex;
      ownerStep[pos] = stepIndex;
    }
  }
  return {
    width,
    ownerPath,
    ownerStep,
    paths: state.paths,
    minCut: new Int16Array(state.paths.length),
  };
}

function collectMinCuts(index: OwnerIndex, action: NumberlinkAction): boolean {
  index.minCut.fill(-1);
  let anyCut = false;
  for (const cell of action.cells) {
    const pos = cell.y * index.width + cell.x;
    const pathIndex = index.ownerPath[pos] ?? -1;
    if (pathIndex < 0) continue;
    if (index.paths[pathIndex]?.pairId === action.pairId) continue;
    const step = index.ownerStep[pos] ?? 0;
    const prev = index.minCut[pathIndex] ?? -1;
    if (prev < 0 || step < prev) {
      index.minCut[pathIndex] = step;
      anyCut = true;
    }
  }
  return anyCut;
}

function sliceCutPaths(
  index: OwnerIndex,
  action: NumberlinkAction
): NumberlinkState {
  const next: NumberlinkPath[] = [];
  for (const [pathIndex, path] of index.paths.entries()) {
    if (path.pairId === action.pairId) continue;
    const cut = index.minCut[pathIndex] ?? -1;
    if (cut < 0) next.push(path);
    else if (cut > 1)
      next.push({ pairId: path.pairId, cells: path.cells.slice(0, cut) });
  }
  if (action.cells.length > 0)
    next.push({ pairId: action.pairId, cells: action.cells });
  return { paths: next };
}

function buildFastPreview(
  state: NumberlinkState,
  definition: NumberlinkDefinition
): (action: NumberlinkAction) => NumberlinkState {
  const index = indexPathOwners(state, definition);
  const withoutCache = new Map<string, readonly NumberlinkPath[]>();
  const withoutPair = (pairId: string): readonly NumberlinkPath[] => {
    let cached = withoutCache.get(pairId);
    if (!cached) {
      cached = index.paths.filter((path) => path.pairId !== pairId);
      withoutCache.set(pairId, cached);
    }
    return cached;
  };
  return (action: NumberlinkAction): NumberlinkState => {
    if (collectMinCuts(index, action)) return sliceCutPaths(index, action);
    const base = withoutPair(action.pairId);
    return {
      paths:
        action.cells.length === 0
          ? base
          : [...base, { pairId: action.pairId, cells: action.cells }],
    };
  };
}

export function createNumberlinkPreview(
  state: NumberlinkState,
  definition: NumberlinkDefinition
) {
  if (!definition.bridges?.length) return buildFastPreview(state, definition);
  const owners = new Map<string, string>();
  for (const path of state.paths) {
    path.cells.forEach((cell, i) => {
      owners.set(track(definition, cell, path.cells[i - 1]), path.pairId);
    });
  }
  return (action: NumberlinkAction): NumberlinkState => {
    const intersects = action.cells.some((cell, i) => {
      const owner = owners.get(track(definition, cell, action.cells[i - 1]));
      return owner !== undefined && owner !== action.pairId;
    });
    if (intersects) return previewNumberlinkAction(state, action, definition);
    const paths = state.paths.filter((path) => path.pairId !== action.pairId);
    if (action.cells.length > 0)
      paths.push({ pairId: action.pairId, cells: action.cells });
    return { paths };
  };
}

export function previewNumberlinkAction(
  state: NumberlinkState,
  action: NumberlinkAction,
  definition?: NumberlinkDefinition
): NumberlinkState {
  const remaining = cutPaths(state.paths, action, definition);
  return {
    paths:
      action.cells.length === 0
        ? remaining
        : [...remaining, { pairId: action.pairId, cells: action.cells }],
  };
}

export function applyNumberlinkAction(
  definition: NumberlinkDefinition,
  state: NumberlinkState,
  action: NumberlinkAction
): Validation<NumberlinkState> {
  const current = validateNumberlinkState(definition, state);
  if (!current.valid) return current;
  if (!definition.pairs.some((pair) => pair.id === action.pairId))
    return {
      valid: false,
      issues: [
        { code: 'unknown_pair', message: 'Choose a pair on this board.' },
      ],
    };
  const remaining = cutPaths(current.value.paths, action, definition);
  const paths: readonly NumberlinkPath[] =
    action.cells.length === 0
      ? remaining
      : [...remaining, { pairId: action.pairId, cells: action.cells }];
  return validateNumberlinkState(definition, { paths });
}

export function decodeNumberlinkState(
  definition: NumberlinkDefinition,
  text: string
): Validation<NumberlinkState> {
  try {
    return validateNumberlinkState(definition, JSON.parse(text));
  } catch {
    return {
      valid: false,
      issues: [
        {
          code: 'invalid_json',
          message:
            'This progress cannot be read. Keep the saved attempt and open another attempt.',
        },
      ],
    };
  }
}

export function encodeNumberlinkState(
  definition: NumberlinkDefinition,
  state: NumberlinkState
): string {
  const checked = validateNumberlinkState(definition, state);
  if (!checked.valid)
    throw new Error('Cannot encode invalid Numberlink progress');
  return JSON.stringify(checked.value);
}
