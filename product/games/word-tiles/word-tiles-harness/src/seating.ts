import { present } from '@platform/assert-shared/present';
import {
  decodeHidden,
  type HiddenState,
} from '@product/word-tiles-shared/word-tiles-hidden';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';

export type WordTilesTable = {
  position: string;
  hidden: string;
  lastActor: string | null;
  refusal: string | null;
  last: { readonly score: number; readonly words: readonly string[] } | null;
  challenge: {
    definition: string;
    state: string;
    published: boolean;
  } | null;
};

export const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;

export function seatOf(actor: string): number {
  const seat = PEOPLE.indexOf(actor);
  if (seat < 0) throw new Error(`${actor} has no seat`);
  return seat;
}

export function hiddenOf(s: WordTilesTable): HiddenState {
  const position = present(
    decodePosition(s.position),
    'decodePosition(s.position)'
  );
  return present(
    decodeHidden(s.hidden, position.seats),
    'decodeHidden(s.hidden, position.seats)'
  );
}
