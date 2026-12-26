import { TILES } from './word-tiles-tiles';

export function rackTileIds(rack: string): readonly number[] {
  const taken = new Set<number>();
  return [...rack].map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (tile === undefined) throw new Error(`no ${symbol} tile for the rack`);
    taken.add(tile.id);
    return tile.id;
  });
}
