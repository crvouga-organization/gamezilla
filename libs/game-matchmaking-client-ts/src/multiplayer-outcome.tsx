import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { winnersOf } from '@libs/game-matchmaking-shared-ts/matched-outcome';
import {
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { UserProfileAvatar } from '@libs/profile-client-ts/user-profile-avatar';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import type { Competitor } from '@pkgs/game-ui-client-ts/game-result/completion';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import type { MultiplayerResultShown } from './multiplayer-result-card';
import {
  MultiplayerRatingChange,
  MultiplayerStatusDetail,
  MultiplayerStatusTitle,
  multiplayerStatusHasDetail,
} from './multiplayer-status';
import { useMultiplayerViewer } from './use-multiplayer-viewer';

export function matchVerdict(
  game: Pick<MultiplayerGame, 'outcome'>,
  ownSide: string | null
): MultiplayerResultShown['verdict'] {
  if (game.outcome === 'aborted') return 'aborted';
  if (game.outcome === 'ongoing') return 'pending';
  if (game.outcome === 'draw')
    return ownSide === null ? 'observedDraw' : 'drawn';
  if (ownSide === null) return 'observed';
  return winnersOf(game.outcome).some((side) => side === ownSide)
    ? 'won'
    : 'lost';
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
  const { viewer, winnerName } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return (
    <MultiplayerRatingChange
      game={props.game}
      viewer={viewer()}
      winnerName={winnerName()}
      lowOnTime={null}
    />
  );
}

function sideScore(game: MultiplayerGame, side: MultiplayerSide): string {
  if (game.outcome === 'draw') return '½';
  return winnersOf(game.outcome).includes(side) ? '1' : '0';
}

function resultPlayer(
  game: MultiplayerGame,
  side: MultiplayerSide
): Competitor {
  const person = multiplayerOwner(game, side);
  const rating = game[`${side}_rating`];
  return {
    id: side,
    name: <UserUsername profileId={person} withAt={false} />,
    avatar: <UserProfileAvatar profileId={person} purpose="result" />,
    score: sideScore(game, side),
    winner: winnersOf(game.outcome).includes(side),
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
