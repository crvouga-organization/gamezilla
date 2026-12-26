import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { gameSides } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { shortRoster } from '@product/game-session-shared/arena-membership';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  TournamentsAttr,
  tournamentRevision,
  tournamentSize,
} from '@product/game-session-shared/space-tournament';
import {
  TournamentRoster,
  TournamentSetup,
} from '@product/game-ui-client/game-menu-screen';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import {
  DefineBackButton,
  DefineSpaceTitle,
} from '@product/spaces-client/spaces-nav-context';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { RecordList } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { usePersonName } from './game-session-status';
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
import { useStandingsReplay } from './use-standings-replay';
import { type Actions, useTournamentActions } from './use-tournament-actions';
import type { StandingsProps } from './weekly-route';
import { competitiveGame, tournamentResults } from './weekly-standings';

function EntrantAvatar(props: { id: string }) {
  const name = usePersonName(() => props.id);
  return (
    <UserProfileAvatar profileId={props.id} name={name()} purpose="roster" />
  );
}

function RegistrationList(props: {
  entry: Tournament;
  limit: number;
  me: string;
}) {
  return (
    <TournamentRoster
      players={props.entry.players}
      limit={props.limit}
      me={props.me}
      avatar={(id) => <EntrantAvatar id={id} />}
      name={(id) => (
        <UserUsername profileId={id} purpose="player" withAt={false} />
      )}
    />
  );
}

type RegistrationProps = {
  entry: Tournament;
  me: string;
  actions: Actions;
};

function useRegistration(props: RegistrationProps) {
  const joined = createMemo(() => props.entry.players.includes(props.me));
  const size = createMemo(() =>
    tournamentSize(props.entry.seats, props.entry.format)
  );
  const ready = useStartReady(() => props.entry.startsAt);
  const missing = () => size().min - props.entry.players.length;
  const full = () => props.entry.players.length >= size().max;
  const canStart = () => ready() && missing() <= 0;
  const waiting = () => {
    if (!joined() && full()) return t`Registration is full.`;
    if (!joined() && !props.actions.host()) return;
    if (missing() > 0)
      return missing() === 1
        ? t`Waiting for one more player.`
        : t`Waiting for ${missing()} more players.`;
    if (joined() && !props.actions.host() && !props.entry.startsAt)
      return t`You’re in. Waiting for the host to start.`;
    return undefined;
  };
  const joinFirst = () =>
    !joined() && !full() && (!props.actions.host() || missing() > 0);
  const startDisabled = () =>
    !canStart() || props.actions.disabled() || props.actions.playing();
  return { joined, size, ready, full, joinFirst, startDisabled, waiting };
}

function Registration(props: RegistrationProps) {
  const { joined, size, ready, full, joinFirst, startDisabled, waiting } =
    useRegistration(props);
  return (
    <Section purpose="workflow">
      <Schedule startsAt={props.entry.startsAt} ready={ready()} />
      <Show when={waiting()}>
        <Narrative purpose="metadata" update="event">
          {waiting()}
        </Narrative>
      </Show>
      <Section purpose="decisions" scope="task">
        <Show when={props.actions.host()}>
          <Action
            purpose={joinFirst() ? 'alternative' : 'primary'}
            scope="choice"
            task="play"
            label={t`Start tournament`}
            dataSet={{ testid: 'tournament-start' }}
            disabled={startDisabled()}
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
          purpose={joinFirst() ? 'primary' : 'alternative'}
          scope="choice"
          task={joined() ? 'leave' : undefined}
          label={joined() ? t`Leave tournament` : t`Join tournament`}
          dataSet={{
            testid: joined() ? 'tournament-leave' : 'tournament-join',
          }}
          disabled={props.actions.disabled() || (!joined() && full())}
          run={() =>
            void props.actions.send({
              operation: joined() ? 'leave' : 'join',
              id: props.entry.id,
            })
          }
        />
      </Section>
      <RegistrationList entry={props.entry} limit={size().max} me={props.me} />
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
    <Section purpose="workflow">
      <DefineBackButton label={t`Tournaments`} onPress={props.cancel} />
      <Narrative purpose="metadata">
        {props.entry.first === null
          ? t`Cancel registration for everyone?`
          : t`Freeze these results and move this tournament to past tournaments?`}
      </Narrative>
      <Section purpose="decisions" scope="task">
        <Action
          purpose={props.archiving ? 'primary' : 'request-removal'}
          scope="choice"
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
          scope="choice"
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

function useTournament(props: StandingsProps) {
  const all = useSpaceRoomSelector(TournamentsAttr.from);
  const entry = createMemo(() => {
    const id = props.view.tournament;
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
  const game = createMemo(() => entry()?.game ?? props.gameId);
  const name = (id: string) => presentation(rules.byId(id).initial()).name();
  const scores = createMemo(() => {
    const active = entry();
    if (!active || active.first === null) return null;
    return tournamentResults(active, props.model.spaceGames(), (fen) =>
      competitiveGame(rules, fen)
    );
  });
  const open = useStandingsReplay(props);
  const seats = createMemo(() => gameSides(rules.byId(game())).length);
  return {
    entry,
    format,
    setFormat,
    selected,
    expired: () => timeUp() || shortRoster(entry()),
    arena: () => selected() === 'arena',
    size: createMemo(() => tournamentSize(seats(), selected())),
    game,
    name,
    scores,
    seats,
    open,
    history: createMemo(() => all().filter((e) => e.limit !== null)),
    timed: createMemo(
      () => rules.turnsForPosition(rules.byId(game()).initial()) !== undefined
    ),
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
  const model = props.model;
  return (
    <Show
      when={model.entry()}
      fallback={
        <CreateTournament
          model={model}
          actions={props.actions}
          modeControl={props.modeControl}
        />
      }
    >
      {(entry) => (
        <ActiveCompetition
          entry={entry()}
          model={model}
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
      <Collection scope="directory" title={t`Past tournaments`}>
        <RecordList
          items={props.model.history()}
          identify={(entry) => entry.id}
        >
          {(entry, index) => (
            <Entry
              behavior="open"
              title={
                <>
                  #{props.model.history().length - index} ·{' '}
                  {formatName(entry().format)} ·{' '}
                  {props.model.name(entry().game)}
                </>
              }
              description={<Names players={entry().players} />}
              value={new Date(entry().createdAt).toISOString().slice(0, 10)}
              dataSet={{ testid: 'tournament-archive' }}
              run={() => props.route.choose({ tournament: entry().id })}
            />
          )}
        </RecordList>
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
  const configuring = useSpaceRoomSelector((state) => {
    const game = GameSessionsAttr.from(state).current;
    return game?.status === 'configuring' ? game.tournamentId : undefined;
  });
  const setup = () => !!configuring() && configuring() === model.entry()?.id;
  return (
    <Show
      when={
        (setup() ||
          (!!actions.fixture() && actions.fixture() === model.entry()?.id)) &&
        props.onPlayFriends
      }
    >
      <Section purpose="quickActions">
        <Action
          purpose="primary"
          scope="task"
          task="play"
          label={setup() ? t`Open game setup` : t`Open live game`}
          dataSet={{ testid: 'tournament-watch' }}
          run={() => props.onPlayFriends?.()}
        />
      </Section>
    </Show>
  );
}

function TournamentContent(page: {
  route: StandingsProps;
  actions: Actions;
  model: Model;
}) {
  const { route: props, actions, model } = page;
  return (
    <TournamentSetup
      gameId={model.game()}
      title={model.name(model.game())}
      format={
        <>
          {formatName(model.selected())} ·{' '}
          {model.size().min === model.size().max
            ? t`${model.size().min} players`
            : t`${model.size().min}–${model.size().max} players`}
        </>
      }
      help={
        <TournamentRules
          swiss={model.selected() === 'swiss'}
          arena={model.arena()}
          seats={model.seats()}
        />
      }
    >
      <Show when={model.entry()}>
        {(entry) => <TournamentSummary entry={entry()} timed={model.timed()} />}
      </Show>
      <Feedback actions={actions} />
      <LiveFixture route={props} model={model} actions={actions} />
      <Competition
        model={model}
        actions={actions}
        me={props.myId}
        modeControl={props.modeControl}
      />
      <History model={model} route={props} />
    </TournamentSetup>
  );
}

/** A tournament page: its rounds, standings and the way to join or play on. */
export function TournamentView(page: {
  route: StandingsProps;
  actions: Actions;
}) {
  const props = page.route;
  const model = useTournament(props);
  const actions = page.actions;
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
      <Show
        when={!props.view.tournament || model.entry()}
        fallback={
          <Section purpose="workflow">
            <Narrative purpose="metadata">
              <Trans>This tournament is no longer available.</Trans>
            </Narrative>
            <Action
              purpose="primary"
              scope="step"
              label={t`Back to tournaments`}
              run={() => props.choose({ tournament: '' })}
            />
          </Section>
        }
      >
        <TournamentContent route={props} actions={actions} model={model} />
      </Show>
    </>
  );
}

export function TournamentRoute(page: { route: StandingsProps }) {
  const actions = useTournamentActions(page.route);
  return <TournamentView route={page.route} actions={actions} />;
}
