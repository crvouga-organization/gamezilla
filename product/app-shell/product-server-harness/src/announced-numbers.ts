import type { Change, Trace } from '@product/command-contents-harness/database';
import type { Place } from './stage';

type Announced = Place['hub']['announced'];

const NUMBERS = 'sync_engine_topic_seq';
const LIST_OF_AN_OWNER = '#';

const numberIn = (value: unknown): bigint => BigInt(String(value ?? 0));

function lastToldAbout(announced: Announced, topic: string): bigint {
  return announced.reduce((last, { topic: about, number }) => {
    const told = about === topic ? numberIn(number) : 0n;
    return told > last ? told : last;
  }, 0n);
}

export type Unheard = Trace & { readonly topic: string };

export function numbersNobodyHeard(
  changes: readonly Change[],
  announced: Announced
): readonly Unheard[] {
  return changes.flatMap(({ table, id, before, after }) => {
    if (table !== NUMBERS || id.includes(LIST_OF_AN_OWNER)) return [];
    const number = numberIn(after?.['n']);
    const told = lastToldAbout(announced, id);
    if (number <= numberIn(before?.['n']) || told >= number) return [];
    return [
      {
        topic: id,
        place: id.slice(0, id.indexOf(':')),
        text: `${id} rose to ${String(number)}, and the last announcement said ${String(told)}`,
      },
    ];
  });
}
