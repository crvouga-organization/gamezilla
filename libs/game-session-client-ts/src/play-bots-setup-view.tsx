import { t } from '@lingui/core/macro';
import {
  PlayConditions,
  PracticeOpponent,
  SetupDecision,
} from '@pkgs/game-ui-client-ts/game-subject';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import {
  FrameAgreedSections,
  FramePrivateSetupSheet,
} from './game-frame-agreed-view';
import { FrameHolderAvatar, FrameHolderName } from './game-frame-people';
import { FrameLobbyPage } from './game-frame-shell';
import { FrameStartView } from './game-frame-start-line-view';
import { setupTimeControl } from './game-frame-status-view';
import type { FrameSetup, FrameSetupSeat } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps & { readonly setup: FrameSetup };

function SeatFacts(props: { readonly seat: FrameSetupSeat }): JSX.Element {
  return (
    <Section purpose="identity">
      <Side player={props.seat.participant} />
      <Phrase purpose="annotation">{props.seat.sideLabel}</Phrase>
    </Section>
  );
}

function SeatName(props: {
  readonly people: Props['people'];
  readonly seat: FrameSetupSeat;
}) {
  return (
    <Phrase purpose="citation" testId={`play-bots-${props.seat.side}-person`}>
      <FrameHolderName
        holder={props.seat.holder}
        plainName={props.seat.plainName}
        people={props.people}
      />
    </Phrase>
  );
}

function botLine(level: BotDifficulty | undefined): string {
  switch (level) {
    case 'easy':
      return t`I'm still learning the game. Take your time.`;
    case 'medium':
      return t`I play a steady game. Let's see how you do.`;
    case 'hard':
      return t`I don't give much away. Bring your best game.`;
    case undefined:
      return t`Ready when you are.`;
  }
}

function BotOpponent(
  props: { readonly session: Props } & {
    readonly seat: FrameSetupSeat;
    readonly speaks: boolean;
  }
): JSX.Element {
  const side = () => props.seat.side;
  const offered = () => props.seat.choices;
  const levels = () => offered()?.difficulties ?? [];
  const level = () =>
    props.seat.holder.kind === 'bot' ? props.seat.holder.level : undefined;
  return (
    <PracticeOpponent
      opponent="player"
      identity={
        <FrameHolderAvatar
          holder={props.seat.holder}
          plainName={props.seat.plainName}
          purpose="opponent"
          setup
          people={props.session.people}
        />
      }
      name={<SeatName seat={props.seat} people={props.session.people} />}
      seat={<SeatFacts seat={props.seat} />}
      message={props.speaks ? botLine(level()) : undefined}
      id={
        offered() === null
          ? `play-bots-${side()}`
          : `play-bots-${side()}-choices`
      }
      strength={{
        get side() {
          return side();
        },
        get levels() {
          return levels();
        },
        get selected() {
          return offered()?.difficulty;
        },
        choose: (difficulty) => {
          void props.session
            .onChoose({ operation: 'difficulty', side: side(), difficulty })
            .catch(() => undefined);
        },
      }}
    />
  );
}

function PersonSeatRow(
  props: { readonly session: Props } & { readonly seat: FrameSetupSeat }
): JSX.Element {
  return (
    <Entry
      behavior="read"
      identity={
        <FrameHolderAvatar
          holder={props.seat.holder}
          plainName={props.seat.plainName}
          purpose="seat"
          setup
          people={props.session.people}
        />
      }
      title={<SeatName seat={props.seat} people={props.session.people} />}
      description={<SeatFacts seat={props.seat} />}
      dataSet={{ testid: `play-bots-${props.seat.side}` }}
    />
  );
}

const isBot = (seat: FrameSetupSeat): boolean => seat.holder.kind === 'bot';

function BotTable(props: { readonly session: Props }): JSX.Element {
  const bots = () => props.session.setup.seats.filter(isBot);
  const people = () => props.session.setup.seats.filter((seat) => !isBot(seat));
  return (
    <Section purpose="chapter" testId="play-bots-setup-seats">
      <For keyed={false} each={bots()}>
        {(seat) => (
          <BotOpponent
            session={props.session}
            seat={seat()}
            speaks={bots().length === 1}
          />
        )}
      </For>
      <Show when={people().length > 0}>
        <Collection
          scope="topic"
          title={
            <Show
              when={people().length === 1 && people()[0]?.own === true}
              fallback={<Trans>Players</Trans>}
            >
              <Trans>You</Trans>
            </Show>
          }
        >
          <For keyed={false} each={people()}>
            {(seat) => <PersonSeatRow session={props.session} seat={seat()} />}
          </For>
        </Collection>
      </Show>
    </Section>
  );
}

function BotAgreed(
  props: { readonly session: Props } & { readonly onArrange: () => void }
): JSX.Element {
  return (
    <>
      <FrameAgreedSections
        options={props.session.setup.options}
        onChoose={props.session.onChoose}
      />
      <PrivateSetupRow session={props.session} onArrange={props.onArrange} />
    </>
  );
}

function PrivateSetupStatus(props: {
  readonly complete: boolean;
}): JSX.Element {
  return (
    <Phrase
      purpose="citation"
      update="event"
      dataSet={{ testid: 'play-bots-setup-status' }}
    >
      <Show
        when={props.complete}
        fallback={
          <Trans>
            <Supplement purpose="description">
              Your private setup is{' '}
            </Supplement>
            incomplete<Supplement purpose="description">.</Supplement>
          </Trans>
        }
      >
        <Trans>
          <Supplement purpose="description">Your private setup is </Supplement>
          complete<Supplement purpose="description">.</Supplement>
        </Trans>
      </Show>
    </Phrase>
  );
}

function PrivateSetupRow(props: {
  readonly session: Pick<Props, 'setup'>;
  readonly onArrange: () => void;
}): JSX.Element {
  return (
    <Show when={props.session.setup.privateSetup}>
      {(own) => (
        <Collection scope="topic">
          <Entry
            behavior="open"
            topic="privateSetup"
            title={<Trans>Your private setup</Trans>}
            description={<Trans>Only you see it</Trans>}
            value={<PrivateSetupStatus complete={own().complete} />}
            run={() => props.onArrange()}
            dataSet={{ testid: 'play-bots-setup-open' }}
          />
        </Collection>
      )}
    </Show>
  );
}

function aloneWithBots(setup: FrameSetup): boolean {
  return setup.seats.every((seat) => seat.own || seat.holder.kind === 'bot');
}

function BotStartDock(
  props: {
    readonly session: Pick<
      Props,
      'setup' | 'onChoose' | 'onReady' | 'onStartBots' | 'connection'
    >;
  } & { readonly onArrange: () => void }
): JSX.Element {
  return (
    <FrameStartView
      start={props.session.setup.start}
      watching={props.session.setup.start.readiness === null}
      onChoose={props.session.onChoose}
      onReady={props.session.onReady}
      onStart={
        aloneWithBots(props.session.setup)
          ? props.session.onStartBots
          : undefined
      }
      offline={props.session.connection === 'needed'}
      onArrange={
        props.session.setup.privateSetup === null ? undefined : props.onArrange
      }
    />
  );
}

export function PlayBotsSetupPlace(props: {
  readonly session: Props;
}): JSX.Element {
  const [arranging, setArranging] = createSignal(false);
  return (
    <FrameLobbyPage
      status={props.session.status}
      error={props.session.error}
      phase={props.session.phase}
      connection={props.session.connection}
      screenId="vs-bot-setup"
      dock={
        <Show when={!arranging()}>
          <BotStartDock
            session={props.session}
            onArrange={() => setArranging(true)}
          />
        </Show>
      }
    >
      <PlayConditions
        play="bots"
        phase="setup"
        name={props.session.title}
        goal={props.session.goal}
        clock={setupTimeControl(props.session.setup, props.session.status)}
      />
      <BotTable session={props.session} />
      <BotAgreed session={props.session} onArrange={() => setArranging(true)} />
      <Show when={props.session.play.canCancel}>
        <SetupDecision
          task="cancel"
          against="bots"
          request={() => props.session.onConfirm('cancel')}
        />
      </Show>
      <Show when={props.session.setup.viewerNotice}>
        {(text) => (
          <Narrative purpose="explanation" testId="play-bots-viewer">
            {text()}
          </Narrative>
        )}
      </Show>
      {props.session.otherGame}
      <Show when={props.session.setup.privateSetup}>
        {(own) => (
          <FramePrivateSetupSheet
            session={props.session}
            own={own()}
            open={arranging()}
            onClose={() => setArranging(false)}
          />
        )}
      </Show>
    </FrameLobbyPage>
  );
}
