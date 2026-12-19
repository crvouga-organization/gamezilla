import type { Tournament } from '@libs/game-session-shared-ts/space-tournament';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { createSignal, Show } from 'solid-js';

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
export function TournamentRules(props: {
  seats: number;
  entry?: Tournament | undefined;
  timed: boolean;
}) {
  const [expanded, setExpanded] = createSignal(false);
  return (
    <>
      <ClockLabel timed={props.timed} entry={props.entry} />
      <Narrative purpose="metadata">
        <Trans>
          Each group of {props.seats} plays once. The first qualifying game
          after the host starts the tournament counts.
        </Trans>
      </Narrative>
      <Action
        purpose="support"
        scope="item"
        label={expanded() ? t`Hide tournament rules` : t`Scoring and rules`}
        run={() => setExpanded(!expanded())}
        dataSet={{ testid: 'tournament-rules' }}
      />
      <Show when={expanded()}>
        <Narrative purpose="metadata">
          <Trans>Win 3 · Shared win 2 · Draw 1 · Loss 0.</Trans>
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            The host can invite a group from the list or set up a game with
            friends. Any competitive variant counts. Once play begins, you can
            resign but cannot cancel.
          </Trans>
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            Play with separate accounts. Games with bots, stand-ins, cooperative
            scoring or the wrong clock do not count. Ratings stay unchanged.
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
