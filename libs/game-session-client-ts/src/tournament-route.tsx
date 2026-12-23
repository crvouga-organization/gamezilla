import { shortRoster } from '@libs/game-session-shared-ts/arena-membership';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import {
  type Tournament,
  TournamentsAttr,
  tournamentRevision,
  tournamentSize,
} from '@libs/game-session-shared-ts/space-tournament';
import {
  DefineBackButton,
  DefineSpaceTitle,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  ArenaTime,
  ArenaWithdrawal,
  useArenaExpired,
} from './tournament-arena';
import {
  formatName,
  TournamentRules,
  TournamentSummary,
} from './tournament-rules';
import { Schedule, useStartReady } from './tournament-schedule';
import { CreateTournament } from './tournament-setup';
import { Names, TournamentTable } from './tournament-table';
import { type Actions, useTournamentActions } from './use-tournament-actions';
import type { StandingsProps } from './weekly-route';
import { competitiveGame, tournamentResults } from './weekly-standings';

function RegistrationCount(props: { entry: Tournament; limit: number }) {
  return (
    <Narrative
      purpose="metadata"
      update="event"
      testId="tournament-registration"
    >
      <Trans>Registration open</Trans>
      {' · '}
      {props.entry.players.length}/{props.limit}
      {' · '}
      <Names players={props.entry.players} />
    </Narrative>
  );
}
function Registration(props: {
  entry: Tournament;
  me: string;
  actions: Actions;
}) {
  const joined = createMemo(() => props.entry.players.includes(props.me));
  const size = createMemo(() =>
    tournamentSize(props.entry.seats, props.entry.format)
  );
  const ready = useStartReady(() => props.entry.startsAt);
  const canStart = () => ready() && props.entry.players.length >= size().min;
  return (
    <Section purpose="report">
      <Schedule startsAt={props.entry.startsAt} ready={ready()} />
      <RegistrationCount entry={props.entry} limit={size().max} />
      <Section purpose="quickActions">
        <Show when={props.actions.host()}>
          <Action
            purpose="primary"
            scope="task"
            task="play"
            label={t`Start tournament`}
            dataSet={{ testid: 'tournament-start' }}
            disabled={
              !canStart() || props.actions.disabled() || props.actions.playing()
            }
            run={() =>
              void props.actions.send({
                operation: 'start',
                id: props.entry.id,
                expected: tournamentRevision(props.entry),
              })
            }
          />
        </Show>
        <Action
          purpose={
            !joined() && !props.actions.host() ? 'primary' : 'alternative'
          }
          scope="task"
          task={joined() ? 'leave' : undefined}
          label={joined() ? t`Leave tournament` : t`Join tournament`}
          dataSet={{
            testid: joined() ? 'tournament-leave' : 'tournament-join',
          }}
          disabled={
            props.actions.disabled() ||
            (!joined() && props.entry.players.length >= size().max)
          }
          run={() =>
            void props.actions.send({
              operation: joined() ? 'leave' : 'join',
              id: props.entry.id,
            })
          }
        />
      </Section>
    </Section>
  );
}

function closeLabel(entry: Tournament, finished: boolean) {
  if (entry.first === null) return t`Cancel registration`;
  return finished ? t`Archive tournament` : t`End tournament early`;
}
function CloseConfirmation(props: {
  entry: Tournament;
  archiving: boolean;
  actions: Actions;
  cancel: () => void;
}) {
  return (
    <Section purpose="report">
      <Narrative purpose="metadata">
        {props.entry.first === null
          ? t`Cancel registration for everyone?`
          : t`Freeze these results and move this tournament to past tournaments?`}
      </Narrative>
      <Section purpose="quickActions">
        <Action
          purpose={props.archiving ? 'primary' : 'request-removal'}
          scope="task"
          label={t`Confirm`}
          dataSet={{ testid: 'tournament-confirm' }}
          disabled={props.actions.disabled() || props.actions.playing()}
          run={() => {
            props.cancel();
            void props.actions.send({
              operation: 'close',
              id: props.entry.id,
              expected: tournamentRevision(props.entry),
            });
          }}
        />
        <Action
          purpose="alternative"
          scope="task"
          label={t`Go back`}
          run={props.cancel}
        />
      </Section>
    </Section>
  );
}

function CloseTournament(props: {
  entry: Tournament;
  finished: boolean;
  actions: Actions;
}) {
  const [asked, ask] = createSignal<string>();
  const key = () =>
    JSON.stringify([props.entry.id, tournamentRevision(props.entry)]);
  const archiving = () => props.finished && props.entry.first !== null;

  return (
    <Show when={props.actions.host() && props.entry.limit === null}>
      <Show when={props.actions.playing()}>
        <Narrative purpose="metadata">
          <Trans>Finish the current game before changing the tournament.</Trans>
        </Narrative>
      </Show>
      <Show
        when={asked() === key()}
        fallback={
          <Section purpose="quickActions">
            <Action
              purpose={archiving() ? 'alternative' : 'request-removal'}
              scope="task"
              label={closeLabel(props.entry, props.finished)}
              dataSet={{ testid: 'tournament-close' }}
              disabled={props.actions.disabled() || props.actions.playing()}
              run={() => ask(key())}
            />
          </Section>
        }
      >
        <CloseConfirmation
          entry={props.entry}
          archiving={archiving()}
          actions={props.actions}
          cancel={() => ask(undefined)}
        />
      </Show>
    </Show>
  );
}

function selectedFormat(value: string) {
  return value === 'swiss' || value === 'arena' ? value : undefined;
}

function useTournament(route: () => StandingsProps) {
  const all = useSpaceRoomSelector(TournamentsAttr.from);
  const entry = createMemo(() => {
    const id = route().view.tournament;
    return all().find((e) => (id ? e.id === id : e.limit === null));
  });
  const [format, setFormat] = createSignal('round-robin');
  const selected = createMemo(() =>
    entry() ? entry()?.format : selectedFormat(format())
  );
  const timeUp = useArenaExpired(() =>
    entry()?.limit === null ? entry()?.endsAt : undefined
  );
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const game = createMemo(() => entry()?.game ?? route().gameId);
  const name = (id: string) => presentation(rules.byId(id).initial()).name();
  const scores = createMemo(() => {
    const active = entry();
    if (!active || active.first === null) return null;
    return tournamentResults(active, route().model.spaceGames(), (fen) =>
      competitiveGame(rules, fen)
    );
  });
  const open = (game: GameSession) => {
    const record = route().model.spaceRecord(game);
    if (record) route().select(record);
  };
  const seats = createMemo(() => gameSides(rules.byId(game())).length);
  const size = createMemo(() => tournamentSize(seats(), selected()));
  const history = createMemo(() => all().filter((e) => e.limit !== null));
  const timed = createMemo(
    () => rules.turnsForPosition(rules.byId(game()).initial()) !== undefined
  );
  return {
    entry,
    format,
    setFormat,
    selected,
    expired: () => timeUp() || shortRoster(entry()),
    arena: () => selected() === 'arena',
    size,
    game,
    name,
    scores,
    seats,
    open,
    history,
    timed,
    available: () => rules.offers(game(), 'vs-human'),
  };
}
type Model = ReturnType<typeof useTournament>;
function Standings(props: {
  entry: Tournament;
  model: Model;
  actions: Actions;
  me: string;
}) {
  return (
    <Show when={props.model.scores()}>
      {(scores) => (
        <>
          {' '}
          <TournamentTable
            scores={scores()}
            arena={props.model.arena()}
            expired={props.model.expired()}
            live={props.actions.fixture() === props.entry.id}
            pair={
              props.entry.limit === null &&
              !props.model.expired() &&
              props.actions.canPair()
                ? (players) =>
                    void props.actions.send({
                      operation: 'pair',
                      id: props.entry.id,
                      players,
                      previous: props.actions.previous(),
                    })
                : undefined
            }
            closed={props.entry.limit !== null}
            open={props.model.open}
            me={props.me}
          />
          <Show
            when={
              props.model.arena() &&
              !props.model.expired() &&
              props.entry.limit === null
            }
          >
            <ArenaWithdrawal
              entry={props.entry}
              me={props.me}
              actions={props.actions}
            />
          </Show>
        </>
      )}
    </Show>
  );
}
function ActiveCompetition(props: {
  entry: Tournament;
  model: Model;
  actions: Actions;
  me: string;
}) {
  return (
    <>
      <Show when={shortRoster(props.entry)}>
        <Narrative purpose="metadata" update="event">
          <Trans>
            Too few players remain to make another pairing. Completed games
            still count.
          </Trans>
        </Narrative>
      </Show>
      <Show when={props.entry.durationMinutes}>
        {(minutes) => (
          <ArenaTime
            minutes={minutes()}
            endsAt={props.entry.endsAt}
            closed={props.entry.limit !== null || shortRoster(props.entry)}
          />
        )}
      </Show>
      <Show
        when={props.entry.first === null}
        fallback={
          <Standings
            entry={props.entry}
            model={props.model}
            actions={props.actions}
            me={props.me}
          />
        }
      >
        <Registration
          entry={props.entry}
          actions={props.actions}
          me={props.me}
        />
      </Show>
      <CloseTournament
        entry={props.entry}
        finished={props.model.expired() || !!props.model.scores()?.finished}
        actions={props.actions}
      />
    </>
  );
}

function Competition(props: {
  model: Model;
  actions: Actions;
  me: string;
  modeControl?: (() => JSX.Element) | undefined;
}) {
  return (
    <Show
      when={props.model.entry()}
      fallback={
        <CreateTournament
          model={props.model}
          actions={props.actions}
          modeControl={props.modeControl}
        />
      }
    >
      {(entry) => (
        <ActiveCompetition
          entry={entry()}
          model={props.model}
          actions={props.actions}
          me={props.me}
        />
      )}
    </Show>
  );
}

function History(props: { model: Model; route: StandingsProps }) {
  return (
    <Show
      when={!props.route.view.tournament && props.model.history().length > 0}
    >
      <Collection scope="topic" title={t`Past tournaments`}>
        <For each={props.model.history()}>
          {(entry, index) => (
            <Entry
              behavior="open"
              title={
                <>
                  #{props.model.history().length - index()} ·{' '}
                  {formatName(entry.format)} · {props.model.name(entry.game)}
                </>
              }
              description={<Names players={entry.players} />}
              value={new Date(entry.createdAt).toISOString().slice(0, 10)}
              dataSet={{ testid: 'tournament-archive' }}
              run={() => props.route.choose({ tournament: entry.id })}
            />
          )}
        </For>
      </Collection>
    </Show>
  );
}

function Feedback(props: { actions: Actions }) {
  return (
    <Show
      when={
        !props.actions.synced() ||
        props.actions.pending() ||
        props.actions.error()
      }
    >
      <Narrative purpose="metadata" update="event" testId="tournament-feedback">
        {!props.actions.synced()
          ? t`Reconnect to update this tournament.`
          : props.actions.pending()
            ? t`Updating tournament…`
            : props.actions.error()}
      </Narrative>
    </Show>
  );
}

function LiveFixture(page: {
  route: StandingsProps;
  model: Model;
  actions: Actions;
}) {
  return (
    <Show
      when={
        page.actions.fixture() &&
        page.actions.fixture() === page.model.entry()?.id &&
        page.route.onPlayFriends
      }
    >
      <Section purpose="quickActions">
        <Action
          purpose="primary"
          scope="task"
          task="play"
          label={t`Open live game`}
          dataSet={{ testid: 'tournament-watch' }}
          run={() => page.route.onPlayFriends?.()}
        />
      </Section>
    </Show>
  );
}

export function TournamentView(page: {
  route: StandingsProps;
  actions: Actions;
}) {
  const model = useTournament(() => page.route);
  return (
    <>
      <DefineSpaceTitle title={t`Tournaments`} />
      <DefineBackButton
        label={
          page.route.view.tournament
            ? t`Tournaments`
            : (page.route.backLabel ?? t`Game history`)
        }
        onPress={() =>
          page.route.choose(
            page.route.view.tournament ? { tournament: '' } : null
          )
        }
      />
      <Activity
        purpose="records"
        route="game-history"
        title={
          <>
            {formatName(model.selected())} · {model.name(model.game())}
          </>
        }
        description={
          model.size().min === model.size().max
            ? t`Private to this space · ${model.size().min} players`
            : t`Private to this space · ${model.size().min}–${model.size().max} players`
        }
      >
        <Show when={model.entry()}>
          {(entry) => (
            <TournamentSummary
              swiss={model.selected() === 'swiss'}
              arena={model.arena()}
              seats={model.seats()}
              entry={entry()}
              timed={model.timed()}
            />
          )}
        </Show>
        <Feedback actions={page.actions} />
        <LiveFixture route={page.route} model={model} actions={page.actions} />
        <Competition
          model={model}
          actions={page.actions}
          me={page.route.myId}
          modeControl={page.route.modeControl}
        />
        <TournamentRules arena={model.arena()} seats={model.seats()} />
        <History model={model} route={page.route} />
      </Activity>
    </>
  );
}

export function TournamentRoute(page: { route: StandingsProps }) {
  const actions = useTournamentActions(() => page.route);
  return <TournamentView route={page.route} actions={actions} />;
}
