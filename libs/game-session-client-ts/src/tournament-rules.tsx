import type { Tournament } from '@libs/game-session-shared-ts/space-tournament';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createSignal, Show } from 'solid-js';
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
              : t`Fixed clock · ${clock.minutes}+${clock.increment}`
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
    <Choice
      purpose="mode"
      label={<Trans>Format</Trans>}
      value={props.format}
      change={props.change}
      options={[
        {
          key: 'round-robin',
          label: t`Round robin`,
          testid: 'tournament-format-round-robin',
        },
        { key: 'arena', label: t`Arena`, testid: 'tournament-format-arena' },
        { key: 'swiss', label: t`Swiss`, testid: 'tournament-format-swiss' },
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
          ? t`Three rounds. Finish each round to get new opponents based on points. Play in the listed seat order. A bye earns 3 points.`
          : t`Each group of ${props.seats} plays once. The first qualifying game after the host starts the tournament counts.`}
    </Narrative>
  );
}

export function TournamentRules(props: {
  arena: boolean;
  swiss: boolean;
  seats: number;
  entry?: Tournament | undefined;
  timed: boolean;
}) {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <>
      <ClockLabel timed={props.timed} entry={props.entry} />
      <Show when={props.entry?.options && props.entry}>
        {(entry) => <TournamentVariant entry={entry()} />}
      </Show>
      <FormatRules
        seats={props.seats}
        arena={props.arena}
        swiss={props.swiss}
      />
      <Action
        purpose="support"
        scope="item"
        label={expanded() ? t`Hide tournament rules` : t`Scoring and rules`}
        run={() => setExpanded(!expanded())}
        dataSet={{ testid: 'tournament-rules' }}
      />
      <Show when={expanded()}>
        <Narrative purpose="metadata">
          <Trans>
            Win 3 · Shared win 2 · Draw 1 · Loss 0. Equal scores share a rank.
          </Trans>
        </Narrative>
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
      </Show>
    </>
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
