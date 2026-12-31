import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import type { Tournament } from '@product/game-session-shared/space-tournament';
import { Show } from 'solid-js';
import { clockLabel } from './clock-choice';
import { TournamentVariant } from './tournament-options';

function ClockLabel(props: { timed: boolean; entry?: Tournament | undefined }) {
  return (
    <Show when={props.timed && props.entry}>
      <Narrative purpose="metadata" testId="tournament-clock">
        <Show
          keyed
          when={props.entry?.clock}
          fallback={<Trans>Any time control</Trans>}
        >
          {(clock) =>
            clock.minutes === 0
              ? t`Untimed only`
              : t`Fixed clock · ${clockLabel(clock.minutes, clock.increment)}`
          }
        </Show>
      </Narrative>
    </Show>
  );
}
export function formatName(format: Tournament['format']) {
  if (format === 'arena') return t`Arena`;
  return format === 'swiss' ? t`Swiss` : t`Round robin`;
}

export function FormatChoice(props: {
  format: string;
  change: (value: string) => void;
}) {
  return (
    <SetupChoice
      dataSet={{ testid: 'tournament-format' }}
      label={t`Format`}
      value={props.format}
      change={props.change}
      options={[
        {
          key: 'round-robin',
          art: {
            lines:
              'M6 15a10 10 0 0 1 17-6M26 17a10 10 0 0 1-17 6M23 5v5h-5M9 27v-5h5',
            accent: 'M13 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
          },
          label: t`Round robin`,
          testid: 'tournament-format-round-robin',
        },
        {
          key: 'arena',
          art: {
            lines: 'M6 25L24 7M8 7l18 18M5 19l8 8M27 19l-8 8',
            accent: 'M4 4l8 2-6 6zM28 4l-2 8-6-6z',
          },
          label: t`Arena`,
          testid: 'tournament-format-arena',
        },
        {
          key: 'swiss',
          art: {
            lines: 'M6 7h6l8 9h6M6 25h6l8-9M6 16h5',
            accent: 'M21 4h6v6h-6zM21 22h6v6h-6z',
          },
          label: t`Swiss`,
          testid: 'tournament-format-swiss',
        },
      ]}
    />
  );
}

function FormatRules(props: { arena: boolean; swiss: boolean; seats: number }) {
  return (
    <Narrative purpose="metadata">
      {props.arena
        ? t`One game at a time. Players with fewer games go first. Start before time runs out to count, even if a game finishes later.`
        : props.swiss
          ? t`Up to three rounds. Finish each round to get new opponents based on points. Play in the listed seat order. A bye earns 3 points.`
          : t`Each group of ${props.seats} plays once. Finish the current round before inviting the next players. A bye earns no points.`}
    </Narrative>
  );
}

export function TournamentSummary(props: {
  entry: Tournament;
  timed: boolean;
}) {
  return (
    <Section purpose="description">
      <ClockLabel timed={props.timed} entry={props.entry} />
      <Show when={props.entry.options}>
        <TournamentVariant entry={props.entry} />
      </Show>
    </Section>
  );
}

export function TournamentRules(props: {
  arena: boolean;
  swiss: boolean;
  seats: number;
}) {
  return (
    <Details
      purpose="help"
      title={t`Scoring and rules`}
      toggleTestId="tournament-rules"
    >
      <Section purpose="description">
        <Narrative purpose="metadata">
          <Trans>Only people in this space can join.</Trans>
        </Narrative>
        <FormatRules
          arena={props.arena}
          swiss={props.swiss}
          seats={props.seats}
        />
        <Narrative purpose="metadata">
          <Trans>
            Win 3 · Shared win 2 · Draw 1 · Loss 0. Equal scores share a rank.
          </Trans>
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            If you set an earliest start, players can join immediately. The host
            starts play after the wait.
          </Trans>
        </Narrative>
        <DepartureRules arena={props.arena} />
        <EligibleGames arena={props.arena} />
        <Show when={props.arena && props.seats > 2}>
          <Narrative purpose="metadata">
            <Trans>
              Resigning ends your Arena run. Nobody scores for that game. You
              keep your earlier points.
            </Trans>
          </Narrative>
        </Show>
        <Narrative purpose="metadata">
          <Trans>
            Play with separate accounts. Games with bots, stand-ins, multiplayer
            withdrawals, cooperative scoring or the wrong clock do not count.
            Ratings stay unchanged.
          </Trans>
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            Removing an opponent counts as resigning. In games with more than
            two players, the others share the win. If a host outside the game
            removes a player, the game does not count.
          </Trans>
        </Narrative>
      </Section>
    </Details>
  );
}

function EligibleGames(props: { arena: boolean }) {
  return (
    <Narrative purpose="metadata">
      <Show
        when={props.arena}
        fallback={
          <Trans>
            For fixed variants, the host must invite a group from the
            tournament. Otherwise, games with friends using any competitive
            variant can count. Once play begins, you can resign but cannot
            cancel.
          </Trans>
        }
      >
        <Trans>
          Only games set up from the next Arena pairing count. Seats rotate
          between games. Once play begins, you can resign but cannot cancel.
        </Trans>
      </Show>
    </Narrative>
  );
}

function DepartureRules(props: { arena: boolean }) {
  return (
    <Show when={!props.arena}>
      <Narrative purpose="metadata">
        <Trans>
          If someone withdraws or leaves the space, completed games still count.
          Unplayed games with them are skipped. Nobody scores for a skipped
          game.
        </Trans>
      </Narrative>
    </Show>
  );
}
