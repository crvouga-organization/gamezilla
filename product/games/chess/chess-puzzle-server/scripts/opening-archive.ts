import { assert } from '@platform/assert-shared/singleton';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import {
  OPENING_BUCKETS,
  OPENING_MINIMUM,
  OPENING_PLIES,
  openingBucket,
} from '@product/chess-rules-shared/opening-position';
import { Chess } from 'chess.js';

type Counts = [white: number, draws: number, black: number];
type Edge = { key: string; uci: string; next: string; counts: Counts };
const start = positionPartOf(new Chess().fen());
const results = ['1-0', '1/2-1/2', '0-1'] as const;
const SAN =
  /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;

function game(line: string) {
  if (!line.startsWith('1. ') || line.length > 65536) return;
  const tokens = line
    .replace(/\{[^{}]*\}/g, ' ')
    .trim()
    .split(/\s+/);
  const last = tokens.pop();
  const result = results.findIndex((score) => score === last);
  if (result < 0) return;
  const moves: string[] = [];
  for (const token of tokens) {
    if (/^\d+\.(?:\.\.)?$/.test(token)) continue;
    const san = token.replace(/[!?]+$/, '');
    if (!SAN.test(san)) return;
    if (moves.length < OPENING_PLIES) moves.push(san);
  }
  return moves.length ? { moves, result } : undefined;
}

export class OpeningArchive {
  private readonly edges = new Map<string, Edge>();

  get size() {
    return this.edges.size;
  }

  private edge(key: string, san: string) {
    const id = key + '|' + san;
    const known = this.edges.get(id);
    if (known) return known;
    const board = new Chess(key + ' 0 1');
    const long = /^[KQRBN][a-h][1-8]x?[a-h][1-8][+#]?$/.test(san);
    const move = board.move(san, { strict: !long });
    const edge: Edge = {
      key,
      uci: move.lan,
      next: positionPartOf(move.after),
      counts: [0, 0, 0],
    };
    this.edges.set(id, edge);
    return edge;
  }

  add(line: string) {
    const parsed = game(line);
    if (!parsed) return false;
    const choices = new Map<string, Edge>();
    let key = start;
    try {
      for (const san of parsed.moves) {
        const edge = this.edge(key, san);
        if (!choices.has(key)) choices.set(key, edge);
        key = edge.next;
      }
    } catch {
      return false;
    }
    const index = parsed.result;
    for (const { counts } of choices.values())
      counts[index] = (counts[index] ?? 0) + 1;
    return true;
  }

  *rows() {
    for (const { key, uci, counts } of this.edges.values()) {
      if (!counts.some(Boolean)) continue;
      yield [
        String(openingBucket(key)).padStart(8, '0'),
        key,
        uci,
        ...counts,
      ].join('|');
    }
    this.edges.clear();
  }
}

type Reply = [string, ...Counts];
function createBucket() {
  const positions = new Map<string, Reply[]>();
  function add(key: string, uci: string, counts: Counts) {
    const moves = positions.get(key) ?? [];
    const last = moves.at(-1);
    if (last && last[0] === uci) {
      last[1] += counts[0];
      last[2] += counts[1];
      last[3] += counts[2];
    } else moves.push([uci, ...counts]);
    positions.set(key, moves);
  }

  function encode(minimum: number) {
    for (const [key, moves] of positions) {
      const total = moves.reduce((n, [, w, d, b]) => n + w + d + b, 0);
      if (total < minimum) positions.delete(key);
    }
    return JSON.stringify(Object.fromEntries(positions));
  }
  return { add, encode };
}

export async function* packOpenings(
  rows: AsyncIterable<string> | Iterable<string>,
  minimum = OPENING_MINIMUM
) {
  let index = 0;
  let bucket = createBucket();
  let previous = '';
  for await (const row of rows) {
    const [id, key, uci, w, d, b] = row.split('|');
    const counts: Counts = [Number(w), Number(d), Number(b)];
    if (
      !key ||
      !uci ||
      Number(id) !== openingBucket(key) ||
      row < previous ||
      !counts.every((n) => Number.isSafeInteger(n) && n >= 0)
    )
      throw new Error('Invalid or unsorted archive counts');
    previous = row;
    for (let i = index; i < Number(id); i++) {
      yield bucket.encode(minimum);
      bucket = createBucket();
    }
    index = Number(id);
    bucket.add(key, uci, counts);
  }
  assert.ok(previous.length > 0, 'cannot publish an empty archive');
  yield bucket.encode(minimum);
  for (let i = index + 1; i < OPENING_BUCKETS; i++) yield '{}';
}
