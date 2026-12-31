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
};

function screenOf(
  { looker, question, isAboutStrangers }: Omit<Sight, 'isHubAway'>,
  luck: number
): ListedScenario['steps'] {
  const { name, takesArguments, isComputed } = question;
  if (!takesArguments && !isComputed) return [];
  const recipe = recipeOf(question, createRng(`${name} ${String(luck)}`));
  const args = [looker, name, isAboutStrangers ? farAway(recipe) : recipe];
  return [{ action: 'opensScreen', args }];
}

function changeOn(sight: Sight): ListedScenario {
  const { looker, question, isAboutStrangers, isHubAway } = sight;
  const luck = 2 * placeOf(looker) + (isAboutStrangers ? 1 : 0);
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
  const showStrangers = questions.filter(
    ({ name, hearsOfNewRows, isComputed }) =>
      !hearsOfNewRows ||
      isComputed ||
      trustedForMs({ question: name, params: {} }) !== null
  );
  return [
    ...questions.map((question, at) =>
      changeOn({
        looker,
        question,
        isAboutStrangers: false,
        isHubAway: (at + place) % 2 === 0,
      })
    ),
    ...showStrangers.map((question) =>
      changeOn({
        looker,
        question,
        isAboutStrangers: true,
        isHubAway: false,
      })
    ),
  ];
}
