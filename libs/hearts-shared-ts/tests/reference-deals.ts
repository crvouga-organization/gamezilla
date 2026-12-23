import { present } from '@pkgs/assert-root-shared-ts/present';

const word = 1n << 32n;
const pack = 'CDSH'
  .split('')
  .flatMap((suit) => '23456789TJQKA'.split('').map((rank) => rank + suit));

function seatOf(original: number, selections: readonly number[]): number {
  let slot = original;
  for (const [index, chosen] of selections.entries()) {
    const end = 51 - index;
    if (slot === chosen) return Math.floor(end / 13);
    if (slot === end) slot = chosen;
  }
  return Math.floor(slot / 13);
}

function assignedHands(draw: (available: number) => number) {
  const choices = Array.from({ length: 51 }, (_, i) => draw(52 - i));
  const seats = pack.map((_, card) => seatOf(card, choices));
  return [0, 1, 2, 3].map((seat) =>
    pack.filter((_, card) => seats[card] === seat).join('')
  );
}

function rotate(value: bigint, places: bigint) {
  const scaled = (value % word) * 2n ** places;
  return (scaled % word) + scaled / word;
}

function redeals(entropy: readonly number[]) {
  const words = entropy.map((n) =>
    BigInt(Math.min(4294967295, Math.floor(n * 4294967296)))
  );
  let [a = 0n, b = 0n, c = 0n, d = 0n] = words;
  if ((a | b | c | d) === 0n) a = 1n;
  const draw = (available: number) => {
    const sample = (rotate(5n * b, 7n) * 9n) % word;
    [a, b, c, d] = [
      a ^ b ^ d,
      a ^ b ^ c,
      a ^ c ^ ((b * 512n) % word),
      rotate(b ^ d, 11n),
    ];
    return Number((sample * BigInt(available)) / word);
  };
  return {
    draw,
    state: () => [a, b, c, d].join('.'),
  };
}

export function referenceDeals(tape: readonly number[]) {
  if (tape.length !== 55)
    throw new Error('A Hearts match needs 51 draws and four seed words');
  const random = redeals(tape.slice(51));
  let opening = true;
  const initial = (available: number) =>
    Math.min(
      available - 1,
      Math.floor(available * present(tape[52 - available], 'opening draw'))
    );
  return () => {
    const hands = assignedHands(opening ? initial : random.draw);
    opening = false;
    return [random.state(), ...hands].join('|');
  };
}
