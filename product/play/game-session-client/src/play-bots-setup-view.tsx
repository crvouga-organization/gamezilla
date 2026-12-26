import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { PracticeOpponent } from '@product/game-ui-client/game-subject';
import { Side } from '@product/game-ui-client/participants';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { BotSeatChoice } from './bot-seat-choice';
import { FrameHolderAvatar, FrameHolderName } from './game-frame-people';
import { FrameStartView } from './game-frame-start-line-view';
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

function OpponentHelp(props: { level: BotDifficulty | undefined }) {
  return (
    <Details
      purpose="help"
      title={t`About this opponent`}
      toggleTestId="play-bots-opponent-help"
    >
      <Narrative purpose="body">{botLine(props.level)}</Narrative>
    </Details>
  );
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
      seat={
        <>
          <SeatFacts seat={props.seat} />
          <Show when={props.speaks}>
            <OpponentHelp level={level()} />
          </Show>
        </>
      }
      message={undefined}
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

export function BotTable(props: { readonly session: Props }): JSX.Element {
  const bots = () => props.session.setup.seats.filter(isBot);
  const people = () => props.session.setup.seats.filter((seat) => !isBot(seat));
  const soloYou = () => people().length === 1 && people()[0]?.own === true;
  const showPeople = () =>
    people().length > 0 && !(props.session.phase === 'none' && soloYou());
  return (
    <Section purpose="chapter" testId="play-bots-setup-seats">
      <For keyed={false} each={bots()}>
        {(seat) => (
          <Show
            when={
              bots().length > 1 &&
              (seat().choices?.difficulties.length ?? 0) > 1
            }
            fallback={
              <BotOpponent
                session={props.session}
                seat={seat()}
                speaks={bots().length === 1}
              />
            }
          >
            <BotSeatChoice
              seat={seat()}
              friends={false}
              choose={(input) => {
                void props.session.onChoose(input).catch(() => undefined);
              }}
            />
          </Show>
        )}
      </For>
      <Show when={showPeople()}>
        <Collection
          scope="topic"
          title={
            <Show when={soloYou()} fallback={<Trans>Players</Trans>}>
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

function aloneWithBots(setup: FrameSetup): boolean {
  return setup.seats.every((seat) => seat.own || seat.holder.kind === 'bot');
}

export function BotStartDock(props: {
  readonly session: Pick<
    Props,
    'setup' | 'onChoose' | 'onReady' | 'onStartBots' | 'connection'
  >;
}): JSX.Element {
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
      alone={aloneWithBots(props.session.setup)}
    />
  );
}

export function PlayBotsSetupPlace(props: {
  readonly session: Props;
}): JSX.Element {
  return (
    <>
      <BotTable session={props.session} />
      <Show when={props.session.setup.viewerNotice}>
        {(text) => (
          <Narrative purpose="explanation" testId="play-bots-viewer">
            {text()}
          </Narrative>
        )}
      </Show>
    </>
  );
}
