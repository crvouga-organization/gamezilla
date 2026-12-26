import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { GameSubject } from '@product/game-ui-client/game-subject';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { GameSetupModeContext } from '@product/spaces-client/game-setup-mode';
import type { JSX } from '@solidjs/web';
import { createSignal, merge } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';
import {
  renderStory,
  STORY_GAME,
  StoryAnnouncement,
  StoryPlaces,
  StoryStage,
  storyMoves,
} from './matchmaking-screen-view.example';

export function MatchmakingStartExample(props: {
  match: MatchmakingScreenViewProps;
}): JSX.Element {
  const [paired, setPaired] = createSignal(false);
  const [moves, setMoves] = createSignal<readonly number[]>([]);
  const ownTurn = () => moves().length === 0;
  return (
    <GameSubject gameId={games.connectFour}>
      <StoryPlaces
        match={props.match}
        stage={paired() ? 'playing' : 'idle'}
        onFind={async (control) => {
          await props.match.onFind(control);
          setPaired(true);
        }}
        game={
          paired()
            ? {
                ...STORY_GAME,
                leave: 'abort',
                moves: storyMoves(moves().length, moves()),
              }
            : null
        }
        board={(stage) => (
          <StoryStage
            preparation={stage.setup}
            feedback={stage.feedback}
            moves={moves()}
            active={ownTurn()}
            onDrop={(column) => setMoves([column])}
          />
        )}
        status={
          <StoryAnnouncement
            actor={ownTurn() ? 'viewer' : 'opponent'}
            title={ownTurn() ? 'Your turn.' : 'Bob to move.'}
          />
        }
      />
    </GameSubject>
  );
}

export function playerSearch(gameId: string, gameName: string) {
  const segments = [2, 3, 4].map((players) => ({
    key: players === 2 ? gameId : gameId + '-' + players,
    label: players + ' players',
    players,
  }));
  return (args: MatchmakingScreenViewProps) => {
    const [chosen, choose] = createSignal(() =>
      segments.find((item) => item.players === args.find.players)
    );
    return (
      <GameSetupModeContext
        value={{
          gameName,
          segments,
          get selected() {
            return chosen()?.key ?? gameId;
          },
          onSelect: (id) => choose(segments.find((item) => item.key === id)),
        }}
      >
        {renderStory({
          get gameId() {
            return chosen()?.key ?? gameId;
          },
        })(
          merge(args, {
            get find() {
              return {
                ...args.find,
                players: chosen()?.players ?? args.find.players,
              };
            },
          })
        )}
      </GameSetupModeContext>
    );
  };
}

/** Exercise setup and waiting without creating a live queue entry. */
export function SearchAndStopExample(props: {
  match: MatchmakingScreenViewProps;
}): JSX.Element {
  const [stakes, setStakes] = createSignal<PlayStakes | null>(null);
  const [search, setSearch] =
    createSignal<MatchmakingScreenViewProps['search']>(null);
  return renderStory()(
    merge(() => props.match, {
      get stage(): MatchmakingScreenViewProps['stage'] {
        return search() ? 'searching' : 'idle';
      },
      get search() {
        return search();
      },
      onChooseStakes(next: PlayStakes) {
        props.match.onChooseStakes(next);
        setStakes(next);
      },
      async onFind(control: string | undefined) {
        await props.match.onFind(control);
        setSearch({
          players: props.match.find.players,
          gameName: 'Connect Four',
          gameId: games.connectFour,
          timeControl: control ?? null,
          stakes: stakes() ?? props.match.find.stakes,
          seconds: 3,
        });
      },
      async onStop() {
        await props.match.onStop();
        setSearch(null);
      },
    })
  );
}
