import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import { standInSides } from '@product/game-matchmaking-shared/match-turn-limit';
import {
  matchDrawn,
  matchWinners,
} from '@product/game-matchmaking-shared/match-winners';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import type { Competitor } from '@product/game-ui-client/game-result/completion';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import type { JSX } from '@solidjs/web';
import type { MultiplayerResultShown } from './multiplayer-result-card';
import {
  MultiplayerStatusDetail,
  MultiplayerStatusTitle,
  multiplayerStatusHasDetail,
} from './multiplayer-status';
import { MultiplayerRatingChange } from './multiplayer-status-result';
import { useMultiplayerViewer } from './use-multiplayer-viewer';
import { shownProfileId } from './use-shown-name';

export function matchVerdict(
  game: Pick<MultiplayerGame, 'outcome' | 'winners' | 'stand_ins'>,
  ownSide: MultiplayerSide | null
): MultiplayerResultShown['verdict'] {
  if (game.outcome === 'aborted') return 'aborted';
  if (game.outcome === 'ongoing') return 'pending';
  if (ownSide !== null && standInSides(game).includes(ownSide)) return 'lost';
  if (matchDrawn(game)) return ownSide === null ? 'observedDraw' : 'drawn';
  if (ownSide === null) return 'observed';
  return matchWinners(game).includes(ownSide) ? 'won' : 'lost';
}

type GameProps = { readonly game: MultiplayerGame; readonly myId: string };

function ResultTitle(props: GameProps): JSX.Element {
  const { viewer, winnerName } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return (
    <MultiplayerStatusTitle
      game={props.game}
      viewer={viewer()}
      winnerName={winnerName()}
      lowOnTime={null}
    />
  );
}

function ResultCaption(props: GameProps): JSX.Element {
  const { viewer, winnerName } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return (
    <MultiplayerStatusDetail
      game={props.game}
      viewer={viewer()}
      winnerName={winnerName()}
      lowOnTime={null}
      withoutRating
    />
  );
}

function ResultRating(props: GameProps): JSX.Element {
  const { viewer } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return <MultiplayerRatingChange game={props.game} viewer={viewer()} />;
}

function sideScore(game: MultiplayerGame, side: MultiplayerSide): string {
  if (game.outcome === 'draw') return '½';
  return game.outcome === side ? '1' : '0';
}

function resultPlayer(
  game: MultiplayerGame,
  side: MultiplayerSide
): Competitor {
  const person = shownProfileId(game, side);
  const rating = game[`${side}_rating`];
  return {
    id: side,
    name: <UserUsername profileId={person} withAt={false} />,
    avatar: <UserProfileAvatar profileId={person} purpose="result" />,
    score: sideScore(game, side),
    winner: game.outcome === side,
    detail: rating ? (
      <Phrase purpose="range" meaning="inactive">
        {rating}
      </Phrase>
    ) : undefined,
  };
}

function multiplayerResultPlayers(
  game: MultiplayerGame,
  ownSide: MultiplayerSide | null
): MultiplayerResultShown['players'] {
  if (game.outcome === 'aborted' || game.outcome === 'ongoing')
    return undefined;
  const [one, two, ...rest] = [...multiplayerSides(game)].sort(
    (a, b) => Number(b === ownSide) - Number(a === ownSide)
  );
  if (!one || !two || rest.length > 0) return undefined;
  return [resultPlayer(game, one), resultPlayer(game, two)];
}

export function multiplayerResultShown(
  game: MultiplayerGame,
  myId: string
): MultiplayerResultShown {
  const participant = multiplayerSideOf(game, myId) !== null;
  const detailed = multiplayerStatusHasDetail({
    game,
    viewer: { myId, participant, opponentName: '', opponentRating: '' },
    winnerName: '',
    lowOnTime: null,
  });
  return {
    verdict: matchVerdict(game, multiplayerSideOf(game, myId)),
    title: <ResultTitle game={game} myId={myId} />,
    caption: detailed ? <ResultCaption game={game} myId={myId} /> : undefined,
    rating: <ResultRating game={game} myId={myId} />,
    players: multiplayerResultPlayers(game, multiplayerSideOf(game, myId)),
  };
}
