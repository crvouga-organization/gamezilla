import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { formatOrdinal } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type { GameWinner } from '@platform/turn-game-shared/game-rules';
import { gameSessionWinners } from '@product/game-session-shared/game-session-outcome';
import {
  type GameSession,
  gameSessionSharesBoard,
} from '@product/game-session-shared/game-session-state';
import type { GameSessionEarlyEnd } from '@product/game-session-shared/game-session-withdrawal';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { rulesDrawDetail } from './draw-detail';
import {
  frameHeadline,
  frameHeadlineText,
  frameStandingRows,
} from './game-frame-headline';
import type { FrameResult, FrameStanding } from './game-frame-view-types';
import { useSeatNames } from './game-session-status';
import type { TournamentAward } from './tournament-award';
import { holderOf } from './use-frame-seats';
import type {
  GameSessionFrameModel,
  GameSessionScreenModel,
} from './use-game-session-screen';
import type { Rivalry } from './use-rivalry';

export function gameSessionWinner(game: GameSession): GameWinner | null {
  if (game.status !== 'completed') return null;
  if (game.outcome === 'draw') return 'draw';
  const winners = gameSessionWinners(game);
  if (winners.length === 0) return null;
  return winners.length === 1 ? present(winners[0], 'winners[0]') : winners;
}

export function gameSessionDrawReason(
  game: GameSession,
  presentation?: Partial<
    Pick<GamePresentation, 'rulesDrawDescription' | 'endingDescription'>
  >
): string | null {
  if (game.status !== 'completed' || game.outcome !== 'draw') return null;
  if (game.outcomeReason === 'agreement') return t`Drawn by agreement.`;
  return (
    rulesDrawDetail(game.fen, game.outcomeReason, presentation) ??
    t`Drawn by the game's own rules.`
  );
}

type SeatName = (side: GameSession['sides'][number]) => string;

function earlyHeadline(
  early: GameSessionEarlyEnd,
  viewer: GameSession['sides'][number] | null,
  nameOf: SeatName
): string {
  if (early.side === null || early.how === 'withdrew')
    return t`The game ended early`;
  const mine = early.side === viewer;
  const name = nameOf(early.side);
  switch (early.how) {
    case 'resigned':
      return mine ? t`You resigned` : t`${name} resigned`;
    case 'timeout':
      return mine ? t`You ran out of time` : t`${name} ran out of time`;
    case 'removed':
      return t`${name} was removed`;
    case 'left':
      return t`${name} left the game`;
  }
}

function earlyMark(
  early: GameSessionEarlyEnd,
  side: GameSession['sides'][number]
): FrameStanding['readiness'] {
  if (early.side !== side) return null;
  const labels = {
    resigned: t`Resigned`,
    timeout: t`Out of time`,
    removed: t`Removed`,
    left: t`Left`,
    withdrew: t`Left`,
  };
  return { label: labels[early.how], ready: false };
}

function awardNote(award: TournamentAward | null, locale: string) {
  if (award === null) return null;
  const { points, total } = award;
  const place = formatOrdinal(award.rank, locale);
  if (points === null)
    return t`This game does not count. You stay ${place} with ${plural(total, { one: '# point', other: '# points' })}.`;
  return t`You earned ${plural(points, { one: '# point', other: '# points' })}. You are ${place} with ${plural(total, { one: '# point', other: '# points' })}.`;
}

function rivalryNote(rivalry: Rivalry | null, nameOf: SeatName) {
  if (rivalry === null) return null;
  const { won, lost } = rivalry;
  const name = nameOf(rivalry.side);
  if (won > lost) return t`You lead ${name} ${won}–${lost} overall.`;
  if (won < lost) return t`${name} leads you ${lost}–${won} overall.`;
  return t`You and ${name} are tied ${won}–${lost} overall.`;
}

function resultNote(
  { award, rivalry }: GameSessionScreenModel['aftermath'],
  nameOf: SeatName,
  locale: string
) {
  return awardNote(award(), locale) ?? rivalryNote(rivalry(), nameOf);
}

function endedEarly(
  early: GameSessionEarlyEnd,
  scoreLabel: string | null
): string {
  if (early.side === null)
    return t`A player resigned, left or was removed. Nobody wins.`;
  return scoreLabel === null
    ? t`Nobody wins this game.`
    : t`Nobody wins. This is where the game stood.`;
}

export function useFrameResult(
  model: GameSessionFrameModel & Pick<GameSessionScreenModel, 'aftermath'>
): Accessor<FrameResult | null> {
  const { i18n } = useLingui();
  const presentation = useGamePresentation();
  const names = useSeatNames(model);
  return createMemo((): FrameResult | null => {
    const game = model.current();
    const winner = game === null ? null : gameSessionWinner(game);
    if (game === null || winner === null) return null;
    const view = presentation(game.fen);
    const early = model.aftermath.earlyEnd();
    const result = view.frame.result(game.fen, early === null ? winner : null);
    const shared = gameSessionSharesBoard(game);
    const viewer = shared ? null : model.mySide();
    const nameOf: SeatName = (side) =>
      shared ? view.sideLabel(side) : names[side]();
    const teamLabel =
      early === null && game.outcome === 'draw'
        ? view.teamResultLabel?.(game.fen)
        : undefined;
    const decided = () =>
      frameHeadlineText(
        frameHeadline(result.standings, viewer),
        nameOf,
        i18n().locale
      );
    const words =
      early === null
        ? {
            headline: teamLabel ?? decided(),
            reason: gameSessionDrawReason(game, view),
          }
        : {
            headline: earlyHeadline(early, viewer, nameOf),
            reason: endedEarly(early, result.scoreLabel),
          };
    return {
      team: teamLabel !== undefined,
      stopped: early !== null,
      ...words,
      note: resultNote(model.aftermath, nameOf, i18n().locale),
      scoreLabel: result.scoreLabel,
      standings: frameStandingRows(result.standings, viewer, nameOf).map(
        (row) => ({
          ...row,
          holder: holderOf(game[row.id], undefined),
          readiness: early === null ? null : earlyMark(early, row.id),
        })
      ),
    };
  });
}
