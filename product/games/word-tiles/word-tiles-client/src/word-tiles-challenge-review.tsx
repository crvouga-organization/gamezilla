import { t } from '@lingui/core/macro';
import type { MoveVerdict } from '@platform/turn-game-shared/game-companion';
import {
  type PublicAction,
  parseAction,
} from '@product/word-tiles-shared/word-tiles-action';
import { requireLexicon } from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  evaluatePlacement,
  unknownWords,
} from '@product/word-tiles-shared/word-tiles-placement';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import { challengeMode } from '@product/word-tiles-shared/word-tiles-settings';
import { pointsText } from './word-tiles-counts';

type Decision = Extract<PublicAction, { kind: 'decision' }>['decision'];
type Assessment = Pick<MoveVerdict, 'message' | 'grade' | 'accuracy' | 'mood'>;

function assessment(
  message: string,
  grade: 'good' | 'miss' | 'mistake' = 'good'
): Assessment {
  return {
    message,
    grade,
    accuracy: grade === 'good' ? 100 : 50,
    mood: grade === 'good' ? 'calm' : 'concerned',
  };
}

function failedChallenge(after: WordTilesPosition, play: string): Assessment {
  const mode = challengeMode(after.ruleset);
  const result = t`The challenge failed. Every word was listed. ${play}`;
  if (mode === 'five')
    return assessment(
      t`${result} The player who made the word earned five extra points.`,
      'mistake'
    );
  if (mode === 'double')
    return after.ended
      ? assessment(t`${result} The game ended, so no turn was lost.`)
      : assessment(t`${result} The challenger lost a turn.`, 'mistake');
  return assessment(t`${result} Single challenges carry no penalty.`);
}

function checkedOffer(before: WordTilesPosition) {
  const offer = parseAction(before.pending);
  if (offer?.kind !== 'place') return null;
  const result = evaluatePlacement(before.board, offer.placed, before.ruleset);
  if (!result.ok) return null;
  const { score } = result;
  const words = score.words.map(({ word }) => word).join(' + ');
  const points = pointsText(score.total);
  const missing = unknownWords(score, requireLexicon(before.lexicon).has).join(
    ', '
  );
  return { words, points, missing };
}

export function reviewOffer(
  pending: WordTilesPosition,
  reply: string | undefined
): Assessment | null {
  const response = parseAction(reply);
  if (response?.kind !== 'decision') return null;
  const play = checkedOffer(pending);
  if (!play) return null;
  const { words, points, missing } = play;
  if (response.decision === 'upheld')
    return assessment(
      t`The challenge removed ${words}. The play scored no points.`,
      'mistake'
    );
  if (response.decision === 'accept' && missing)
    return assessment(
      t`The word list doesn't include ${missing}. The play still scored ${points} because it was accepted.`
    );
  return null;
}

export function reviewDecision(
  before: WordTilesPosition,
  after: WordTilesPosition,
  decision: Decision
): Assessment | null {
  const play = checkedOffer(before);
  if (!play) return null;
  const { words, points, missing } = play;
  if (decision === 'upheld')
    return assessment(
      missing
        ? t`The word list doesn't include ${missing}. The challenge removed the whole play, saving ${points}.`
        : t`The challenge removed ${words}. The play scored no points.`
    );
  if (decision === 'overruled')
    return failedChallenge(after, t`${words} scored ${points}.`);
  if (missing)
    return assessment(
      t`Accepting ${words} let ${points} stand. The word list doesn't include ${missing}, so a challenge would have removed the whole play.`,
      'miss'
    );
  return assessment(
    t`Every word was listed. Accepting ${words} let ${points} stand.`
  );
}
