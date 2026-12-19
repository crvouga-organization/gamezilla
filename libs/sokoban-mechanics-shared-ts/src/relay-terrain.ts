import type { Frame } from './relay-frame';

export function matchesGoal(
  symbol: string | undefined,
  tile: string | undefined
) {
  if (symbol === 'R') return tile === 'r';
  if (symbol === 'B') return tile === 'b';
  return tile === '.';
}

const arrows: Record<string, string> = {
  '^': 'up',
  v: 'down',
  '<': 'left',
  '>': 'right',
};
export function allowsEntry(tile: string | undefined, direction: string) {
  const arrow = arrows[tile ?? ''];
  return !arrow || arrow === direction;
}

export function latched(floor: string, frame: Frame) {
  return frame.used.filter((at) => floor[at] === 'T').length % 2 === 1;
}

export function updateTerrain(floor: string, before: Frame, after: Frame) {
  const previous = [...before.bots, ...before.boxes];
  const occupied = [...after.bots, ...after.boxes];
  for (const at of previous) {
    if (floor[at] === '%' && !occupied.includes(at)) after.used.push(at);
  }
  for (const at of occupied) {
    if (floor[at] !== 'T' || previous.includes(at)) continue;
    const index = after.used.indexOf(at);
    if (index < 0) after.used.push(at);
    else after.used.splice(index, 1);
  }
  return !occupied.some((at) => floor[at] === 'G') || latched(floor, after);
}

export const relaySymbols = [
  ' ',
  '#',
  '1',
  '2',
  '$',
  'H',
  '~',
  '.',
  '0',
  '9',
  '!',
  '|',
  'k',
  'D',
  '%',
  '>',
  '<',
  '^',
  'v',
  '=',
  'R',
  'B',
  'r',
  'b',
  'T',
  'G',
] as const;
export type RelaySymbol = (typeof relaySymbols)[number];
