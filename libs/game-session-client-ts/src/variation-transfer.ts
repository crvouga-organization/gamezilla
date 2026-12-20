import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import type { SavedVariation } from './analysis-notebook';
import {
  type AnalysisLine,
  type AnalysisSource,
  prepareVariation,
} from './companion-analysis';

const label = PRODUCT_NAME + '/1 ';
export const LINE_LIMIT = 16_384;
export function supportsTransfer(source: AnalysisSource) {
  return !!source.game.id && !source.rules.hands && !source.rules.setup;
}

function moveIndex(index: unknown): index is number {
  return typeof index === 'number' && Number.isSafeInteger(index) && index >= 0;
}

function matchesPosition(
  source: AnalysisSource,
  index: number,
  before: unknown
): before is string {
  return (
    typeof before === 'string' &&
    !!before &&
    source.moves[index]?.before === before
  );
}

function actionsValid(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 128 &&
    value.every(
      (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 64
    )
  );
}

function fieldsForTransfer(
  source: AnalysisSource,
  data: unknown
): SavedVariation | null {
  if (!supportsTransfer(source) || !Array.isArray(data) || data.length !== 4)
    return null;
  const [game, index, before, actions] = data;
  if (
    game !== source.game.id ||
    !moveIndex(index) ||
    !matchesPosition(source, index, before)
  )
    return null;
  if (!actionsValid(actions)) return null;
  return { index, before, actions };
}

function encode(source: AnalysisSource, entry: SavedVariation): string | null {
  const fields = [source.game.id, entry.index, entry.before, entry.actions];
  if (!fieldsForTransfer(source, fields)) return null;
  const code = label + JSON.stringify(fields);
  return code.length <= LINE_LIMIT ? code : null;
}

export function encodeSelectedVariation(line: AnalysisLine): string | null {
  return encode(line.source, {
    index: line.index,
    before: line.recorded.before,
    actions: line.variation().map((move) => move.action),
  });
}

export function encodeVariation(
  source: AnalysisSource,
  index: number,
  actions: readonly string[]
): string | null {
  const before = source.moves[index]?.before;
  if (!before) return null;
  const code = encode(source, { index, before, actions });
  return code && prepareVariation(source, index, actions) ? code : null;
}

export function decodeVariation(source: AnalysisSource, raw: string) {
  if (raw.length > LINE_LIMIT) return null;
  const value = raw.trim();
  if (!value.startsWith(label)) return null;
  try {
    const entry = fieldsForTransfer(
      source,
      JSON.parse(value.slice(label.length))
    );
    return entry && prepareVariation(source, entry.index, entry.actions);
  } catch {
    return null;
  }
}
