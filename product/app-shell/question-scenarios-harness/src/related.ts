import { assert } from '@platform/assert-shared/singleton';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { oneOf, weighted } from '@product/product-server-harness/arguments';
import type { Command } from '@product/product-server-harness/commands';
import { COMMANDS } from '@product/product-server-harness/commands';
import { LEAVING } from '@product/product-server-harness/rights';
import type { Asked } from './questions';
import { QUESTIONS } from './questions';

const WORDS = /[A-Z]?[a-z]+/g;

const singular = (word: string): string =>
  word.replace(/ies$/, 'y').replace(/([^s])s$/, '$1');

const wordsIn = (...names: readonly string[]): ReadonlySet<string> =>
  new Set(
    names.flatMap((name) =>
      [...name.matchAll(WORDS)].map(([word]) => singular(word.toLowerCase()))
    )
  );

const named = [...COMMANDS.values()]
  .filter(({ name }) => name !== LEAVING)
  .map((command) => ({
    command,
    words: wordsIn(command.name, command.right),
  }));

function kinship(words: ReadonlySet<string>, behind: ReadonlySet<string>) {
  let share = 0;
  for (const word of words.intersection(behind)) {
    const { length } = named.filter((other) => other.words.has(word));
    assert.positive(length, 'a command is named after one of its words');
    share += 1 / length;
  }
  return share;
}

type Related = readonly [kinship: number, make: () => Command];

const related: ReadonlyMap<string, readonly Related[]> = new Map(
  [...QUESTIONS.values()].map(({ name: question, looksAt }) => {
    const behind = wordsIn(question, ...looksAt);
    return [
      question,
      named
        .map(
          ({ command, words }): Related => [
            kinship(words, behind),
            () => command,
          ]
        )
        .filter(([closeness]) => closeness > 0),
    ];
  })
);

const CLOSE_SHARE = 0.5;

export function commandAbout({ question }: Asked, rng: Rng): Command {
  const about = related.get(question) ?? [];
  if (about.length === 0) return oneOf(rng, named).command;
  if (rng.next() < CLOSE_SHARE) return weighted(rng, about);
  const [, make] = oneOf(rng, about);
  return make();
}

export function namesIn({ params }: Asked): readonly string[] {
  return Object.values(Object(params))
    .flat()
    .filter((part) => typeof part === 'string');
}
