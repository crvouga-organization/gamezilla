import type { ListedScenario } from '@platform/exploratory-testing-shared/exploratory-suite';
import {
  assertJsonValue,
  type JsonValue,
} from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import { MODERATOR } from '@product/command-contents-harness/people';
import type { Question } from '@product/question-scenarios-harness/questions';
import {
  QUESTIONS,
  recipeOf,
} from '@product/question-scenarios-harness/questions';
import { trustedForMs } from '@product/question-scenarios-harness/strangers';

export const LOOKERS = [MODERATOR, 'ben', 'cleo'] as const;

const placeOf = (looker: string): number =>
  LOOKERS.findIndex((name) => name === looker);

const OPEN_FOR_MS = 35 * 60_000;
const FAR_AWAY = 4;
/** One draw may find nothing that changes a name, and then shows nothing. */
const DRAWS_ABOUT_TRUSTED_NAMES = 4;
const KNOWN = /("#known [a-z_]+":)(\d+)/g;

const farAway = (recipe: JsonValue): JsonValue =>
  assertJsonValue(
    JSON.parse(
      JSON.stringify(recipe).replace(
        KNOWN,
        (_token, noun: string, n: string) => noun + String(Number(n) + FAR_AWAY)
      )
    )
  );

type Sight = {
  readonly looker: string;
  readonly question: Question;
  readonly isAboutStrangers: boolean;
  readonly isHubAway: boolean;
  readonly draw: number;
};

function screenOf(
  { looker, question, isAboutStrangers }: Omit<Sight, 'isHubAway' | 'draw'>,
  luck: number
): ListedScenario['steps'] {
  const { name, takesArguments, isComputed } = question;
  if (!takesArguments && !isComputed) return [];
  const recipe = recipeOf(question, createRng(`${name} ${String(luck)}`));
  const args = [looker, name, isAboutStrangers ? farAway(recipe) : recipe];
  return [{ action: 'opensScreen', args }];
}

function changeOn(sight: Sight): ListedScenario {
  const { looker, question, isAboutStrangers, isHubAway, draw } = sight;
  const luck =
    2 * (placeOf(looker) + LOOKERS.length * draw) + (isAboutStrangers ? 1 : 0);
  return {
    input: null,
    steps: [
      { action: 'opensApp', args: [looker] },
      ...screenOf(sight, luck),
      { action: 'everybodyWaits', args: [] },
      { action: 'elapse', args: [OPEN_FOR_MS] },
      ...(isHubAway ? [{ action: 'nextNoticeFindsNoHub', args: [] }] : []),
      { action: 'changesWhatIsShown', args: [looker, question.name, luck] },
      { action: 'everybodyWaits', args: [] },
    ],
  };
}

export function changesOnScreen(looker: string): readonly ListedScenario[] {
  const place = placeOf(looker);
  const questions = [...QUESTIONS.values()];
  const isTrusted = ({ name }: Question): boolean =>
    trustedForMs({ question: name, params: {} }) !== null;
  const showStrangers = questions.filter(
    (question) =>
      !question.hearsOfNewRows || question.isComputed || isTrusted(question)
  );
  return [
    ...questions.map((question, at) =>
      changeOn({
        looker,
        question,
        isAboutStrangers: false,
        isHubAway: (at + place) % 2 === 0,
        draw: 0,
      })
    ),
    ...showStrangers.flatMap((question) =>
      Array.from(
        { length: isTrusted(question) ? DRAWS_ABOUT_TRUSTED_NAMES : 1 },
        (_, draw) =>
          changeOn({
            looker,
            question,
            isAboutStrangers: true,
            isHubAway: false,
            draw,
          })
      )
    ),
  ];
}
