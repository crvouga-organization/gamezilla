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
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { ClockChoice, createClockChoice } from './clock-choice';
import {
  ArenaDuration,
  ArenaTime,
  ArenaWithdrawal,
  useArenaExpired,
} from './tournament-arena';
import {
  createTournamentOptions,
  TournamentOptions,
} from './tournament-options';
import { FormatChoice, formatName, TournamentRules } from './tournament-rules';
import {
  createStartDelay,
  Schedule,
  StartDelay,
  useStartReady,
} from './tournament-schedule';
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
  const joined = () => props.entry.players.includes(props.me);
  const limit = () => tournamentSize(props.entry.seats, props.entry.format).max;
  const ready = useStartReady(() => props.entry.startsAt);
  const canStart = () =>
    ready() &&
    props.entry.players.length >=
      tournamentSize(props.entry.seats, props.entry.format).min;
  return (
    <>
      <Schedule startsAt={props.entry.startsAt} ready={ready()} />
      <RegistrationCount entry={props.entry} limit={limit()} />
      <Action
        purpose="support"
        scope="item"
        label={joined() ? t`Leave tournament` : t`Join tournament`}
        dataSet={{ testid: joined() ? 'tournament-leave' : 'tournament-join' }}
        disabled={
          props.actions.disabled() ||
          (!joined() && props.entry.players.length >= limit())
        }
        run={() =>
          void props.actions.send({
            operation: joined() ? 'leave' : 'join',
            id: props.entry.id,
          })
        }
      />
      <Show when={props.actions.host()}>
        <Action
          purpose="support"
          scope="item"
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
    </>
  );
}

function closeLabel(entry: Tournament, finished: boolean) {
  if (entry.first === null) return t`Cancel registration`;
  return finished ? t`Archive tournament` : t`End tournament early`;
}
function CloseTournament(props: {
  entry: Tournament;
  finished: boolean;
  actions: Actions;
}) {
  const [asked, ask] = createSignal<string>();
  const key = () =>
    JSON.stringify([props.entry.id, tournamentRevision(props.entry)]);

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
          <Action
            purpose="support"
            scope="item"
            label={closeLabel(props.entry, props.finished)}
            dataSet={{ testid: 'tournament-close' }}
            disabled={props.actions.disabled() || props.actions.playing()}
            run={() => ask(key())}
          />
        }
      >
        <Narrative purpose="metadata">
          {props.entry.first === null
            ? t`Cancel registration for everyone?`
            : t`Freeze these results and move this tournament to past tournaments?`}
        </Narrative>
        <Action
          purpose="support"
          scope="item"
          label={t`Confirm`}
          dataSet={{ testid: 'tournament-confirm' }}
          disabled={props.actions.disabled() || props.actions.playing()}
          run={() => {
            ask(undefined);
            void props.actions.send({
              operation: 'close',
              id: props.entry.id,
              expected: tournamentRevision(props.entry),
            });
          }}
        />
        <Action
          purpose="support"
          scope="item"
          label={t`Go back`}
          run={() => ask(undefined)}
        />
      </Show>
    </Show>
  );
}

function shortRoster(entry: Tournament | undefined) {
  return (
    !!entry &&
    entry.first !== null &&
    entry.format === 'arena' &&
    entry.players.length - (entry.withdrawals?.length ?? 0) < entry.seats
  );
}

function selectedFormat(value: string) {
  return value === 'swiss' || value === 'arena' ? value : undefined;
}

function useTournament(props: StandingsProps) {
  const all = useSpaceRoomSelector(TournamentsAttr.from);
  const entry = createMemo(() =>
    all().find((e) =>
      props.view.tournament ? e.id === props.view.tournament : e.limit === null
    )
  );
  const [format, setFormat] = createSignal('round-robin');
  const selected = () => (entry() ? entry()?.format : selectedFormat(format()));
  const timeUp = useArenaExpired(() =>
    entry()?.limit === null ? entry()?.endsAt : undefined
  );
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const game = () => entry()?.game ?? props.gameId;
  const name = (id: string) => presentation(rules.byId(id).initial()).name();
  const scores = createMemo(() => {
    const active = entry();
    if (!active) return null;
    return tournamentResults(active, props.model.spaceGames(), (fen) =>
      competitiveGame(rules, fen)
    );
  });
  const open = (game: GameSession) => {
    const record = props.model.spaceRecord(game);
    if (record) props.select(record);
  };
  const seats = () => gameSides(rules.byId(game())).length;
  return {
    entry,
    format,
    setFormat,
    selected,
    expired: () => timeUp() || shortRoster(entry()),
    arena: () => selected() === 'arena',
    minimum: () => tournamentSize(seats(), selected()).min,
    maximum: () => tournamentSize(seats(), selected()).max,
    game,
    name,
    scores,
    seats,
    open,
    history: createMemo(() => all().filter((e) => e.limit !== null)),
    timed: () =>
      rules.turnsForPosition(rules.byId(game()).initial()) !== undefined,
    available: () => rules.offers(game(), 'vs-human'),
  };
}
type Model = ReturnType<typeof useTournament>;

function CreateTournament(props: { model: Model; actions: Actions }) {
  const model = props.model;
  const choice = createClockChoice(true);
  const start = createStartDelay();
  const [minutes, setMinutes] = createSignal(15);
  const rules = createTournamentOptions(model.game);
  const clock = () => (model.timed() ? choice.selection() : undefined);
  const create = () => {
    const time = clock();
    const delayMinutes = start.delay();
    const options = rules.selection();
    if (time !== null && delayMinutes !== null && options !== null)
      void props.actions.send({
        operation: 'create',
        ...(options ? { options } : {}),
        ...(delayMinutes ? { delayMinutes } : {}),
        ...(model.selected() ? { format: model.selected() } : {}),
        ...(model.arena() ? { durationMinutes: minutes() } : {}),
        game: model.game(),
        ...(time ? { clock: time } : {}),
      });
  };
  return (
    <Show
      when={props.actions.host() && model.available()}
      fallback={
        <Narrative purpose="metadata">
          <Trans>
            Ask the space host to open registration for a game with friends.
          </Trans>
        </Narrative>
      }
    >
      <Show when={model.arena()}>
        <ArenaDuration minutes={minutes()} change={setMinutes} />
      </Show>
      <TournamentOptions choice={rules} />
      <StartDelay choice={start} />
      <Show when={model.timed()}>
        <ClockChoice choices={choice} />
      </Show>
      <Action
        purpose="support"
        scope="item"
        label={t`Create tournament`}
        dataSet={{ testid: 'tournament-create' }}
        disabled={
          props.actions.disabled() ||
          clock() === null ||
          start.delay() === null ||
          rules.selection() === null
        }
        run={create}
      />
    </Show>
  );
}
function Standings(props: {
  entry: Tournament;
  model: Model;
  actions: Actions;
  me: string;
}) {
  const model = props.model;
  return (
    <Show when={model.scores()}>
      {(scores) => (
        <>
          {' '}
          <TournamentTable
            scores={scores()}
            arena={model.arena()}
            expired={model.expired()}
            live={props.actions.fixture() === props.entry.id}
            pair={
              props.entry.limit === null &&
              !model.expired() &&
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
            open={model.open}
            me={props.me}
          />
          <Show
            when={
              model.arena() && !model.expired() && props.entry.limit === null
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
function Competition(props: { model: Model; actions: Actions; me: string }) {
  const model = props.model;
  return (
    <Show
      when={model.entry()}
      fallback={<CreateTournament model={model} actions={props.actions} />}
    >
      {(entry) => (
        <>
          <Show when={shortRoster(entry())}>
            <Narrative purpose="metadata" update="event">
              <Trans>
                Too few players remain to make another pairing. Completed games
                still count.
              </Trans>
            </Narrative>
          </Show>
          <Show when={entry().durationMinutes}>
            {(minutes) => (
              <ArenaTime
                minutes={minutes()}
                endsAt={entry().endsAt}
                closed={entry().limit !== null || shortRoster(entry())}
              />
            )}
          </Show>
          <Show
            when={entry().first === null}
            fallback={
              <Standings
                entry={entry()}
                model={model}
                actions={props.actions}
                me={props.me}
              />
            }
          >
            <Registration
              entry={entry()}
              actions={props.actions}
              me={props.me}
            />
          </Show>
          <CloseTournament
            entry={entry()}
            finished={model.expired() || !!model.scores()?.finished}
            actions={props.actions}
          />
        </>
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
  const actions = props.actions;
  return (
    <Show when={!actions.synced() || actions.pending() || actions.error()}>
      <Narrative purpose="metadata" update="event" testId="tournament-feedback">
        {!actions.synced()
          ? t`Reconnect to update this tournament.`
          : actions.pending()
            ? t`Updating tournament…`
            : actions.error()}
      </Narrative>
    </Show>
  );
}

function LiveFixture(page: {
  route: StandingsProps;
  model: Model;
  actions: Actions;
}) {
  const { route: props, model, actions } = page;
  return (
    <Show
      when={
        actions.fixture() &&
        actions.fixture() === model.entry()?.id &&
        props.onPlayFriends
      }
    >
      <Action
        purpose="support"
        scope="item"
        label={t`Open live game`}
        dataSet={{ testid: 'tournament-watch' }}
        run={() => props.onPlayFriends?.()}
      />
    </Show>
  );
}

export function TournamentRoute(page: { route: StandingsProps }) {
  const props = page.route;
  const model = useTournament(props);
  const actions = useTournamentActions(props);
  return (
    <>
      <DefineSpaceTitle title={t`Tournaments`} />
      <DefineBackButton
        label={
          props.view.tournament
            ? t`Tournaments`
            : (props.backLabel ?? t`Game history`)
        }
        onPress={() =>
          props.choose(props.view.tournament ? { tournament: '' } : null)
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
          model.minimum() === model.maximum()
            ? t`Private to this space · ${model.minimum()} players`
            : t`Private to this space · ${model.minimum()}–${model.maximum()} players`
        }
      >
        <Show when={!model.entry() && actions.host() && model.available()}>
          {props.modeControl?.()}
          <FormatChoice format={model.format()} change={model.setFormat} />
        </Show>
        <TournamentRules
          swiss={model.selected() === 'swiss'}
          arena={model.arena()}
          seats={model.seats()}
          entry={model.entry()}
          timed={model.timed()}
        />
        <Feedback actions={actions} />
        <LiveFixture route={props} model={model} actions={actions} />
        <Competition model={model} actions={actions} me={props.myId} />
        <History model={model} route={props} />
      </Activity>
    </>
  );
}
