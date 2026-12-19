import { gameSessionWinners } from '@libs/game-session-shared-ts/game-session-outcome';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { For, Show } from 'solid-js';
import type { tournamentResults } from './weekly-standings';
export function Names(props: { players: readonly string[] }) {
  return (
    <For each={props.players}>
      {(person, i) => (
        <>
          {i() ? ' · ' : ''}
          <UserUsername profileId={person} withAt={false} />
        </>
      )}
    </For>
  );
}

function Result(props: { game: GameSession }) {
  return (
    <Show when={props.game.outcome !== 'draw'} fallback={<Trans>Draw</Trans>}>
      <Trans>Won by</Trans>{' '}
      <Names
        players={gameSessionWinners(props.game).map(
          (side) => props.game[side].person
        )}
      />
    </Show>
  );
}
type Scores = ReturnType<typeof tournamentResults>;
type TableProps = {
  scores: Scores;
  closed: boolean;
  pair: ((people: string[]) => void) | undefined;
  open: (g: GameSession) => void;
  me: string;
};
export function TournamentTable(props: TableProps) {
  const remaining = () => props.scores.fixtures.filter((f) => !f.game);
  return (
    <>
      <RoundProgress scores={props.scores} />
      <Narrative purpose="metadata" update="event" testId="tournament-status">
        {props.scores.finished
          ? t`Final standings`
          : props.closed
            ? t`Ended early`
            : t`In progress`}
        {' · '}
        {props.scores.fixtures.length - remaining().length}/{props.scores.total}
      </Narrative>
      <Rankings table={props} />
      <Upcoming table={props} />
      <Show when={props.scores.fixtures.length > remaining().length}>
        <Collection scope="topic" title={t`Review results`}>
          <For each={props.scores.fixtures}>
            {(fixture) => (
              <Show when={fixture.game}>
                {(game) => (
                  <Entry
                    behavior="open"
                    title={<Names players={fixture.people} />}
                    description={<Result game={game()} />}
                    dataSet={{ testid: 'tournament-fixture' }}
                    run={() => props.open(game())}
                  />
                )}
              </Show>
            )}
          </For>
        </Collection>
      </Show>
    </>
  );
}

function RoundProgress(props: { scores: Scores }) {
  return (
    <Show when={props.scores.round}>
      <Narrative purpose="metadata" update="event" testId="tournament-round">
        <Trans>Round {props.scores.round} of 3</Trans>
        <Show when={props.scores.byes.length}>
          {' · '}
          <Trans>Bye (+3)</Trans> <Names players={props.scores.byes} />
        </Show>
      </Narrative>
    </Show>
  );
}

function Upcoming(page: { table: TableProps }) {
  const props = page.table;
  const remaining = () => props.scores.fixtures.filter((f) => !f.game);
  return (
    <Show when={remaining().length}>
      <Collection
        scope="topic"
        title={props.closed ? t`Unplayed` : t`Still to play`}
      >
        <For each={remaining()}>
          {(fixture) => (
            <Show
              when={props.pair}
              fallback={
                <Entry
                  behavior="read"
                  title={<Names players={fixture.people} />}
                  dataSet={{ testid: 'tournament-pairing' }}
                />
              }
            >
              <Entry
                behavior="open"
                title={<Names players={fixture.people} />}
                description={<Trans>Invite players and set up game</Trans>}
                dataSet={{ testid: 'tournament-pairing' }}
                run={() => props.pair?.(fixture.people)}
              />
            </Show>
          )}
        </For>
      </Collection>
    </Show>
  );
}

function Rankings(page: { table: TableProps }) {
  const props = page.table;
  return (
    <Collection scope="sequence">
      <For each={props.scores.players}>
        {(player) => (
          <Entry
            behavior="read"
            title={
              <>
                #{player.rank} · <Names players={[player.person]} />
                {player.person === props.me ? ' · ' + t`You` : ''}
              </>
            }
            description={
              <>
                <Plural
                  value={player.results.length}
                  one="# game"
                  other="# games"
                />
                <Show when={player.byes}>
                  {' · '}
                  <Plural value={player.byes} one="# bye" other="# byes" />
                </Show>
              </>
            }
            value={
              <Plural value={player.points} one="# point" other="# points" />
            }
            dataSet={{ testid: 'tournament-standing' }}
          />
        )}
      </For>
    </Collection>
  );
}
