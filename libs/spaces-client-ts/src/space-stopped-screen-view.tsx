import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { ClosedSpace } from '@pkgs/space-ui-client-ts/visit';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useActivityNavigation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Recovery } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type SpaceActivityDay,
  SpaceActivityTimeline,
} from './space-activity-sheet-view';

export type SpaceStoppedScreenViewProps = {
  readonly title: string;
  readonly hostName: string;
  /** The game the space was on when it stopped, when one was chosen. */
  readonly lastGame?: string | null | undefined;
  /** What happened in the space up to the stop, newest day first. */
  readonly days?: readonly SpaceActivityDay[] | undefined;
  readonly earlier?: number | undefined;
  readonly onShowEarlier?: (() => void) | undefined;
  readonly onBackToSpaces: () => void;
};

function StoppedNotice(props: {
  readonly body: string;
  readonly onBackToSpaces: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Recovery
      cause="stopped"
      title={t`This space has stopped`}
      body={props.body}
    >
      <Action
        scope="choice"
        label={<Trans>Back to Spaces</Trans>}
        run={() => props.onBackToSpaces()}
        dataSet={{ testid: Handles.spaceStoppedBack }}
      />
    </Recovery>
  );
}

function StoppedHistory(props: {
  readonly lastGame: string | null;
  readonly days: readonly SpaceActivityDay[];
  readonly earlier: number;
  readonly onShowEarlier: () => void;
}): JSX.Element {
  return (
    <>
      <Show when={props.lastGame}>
        {(game) => (
          <Narrative purpose="overview" testId={Handles.spaceStoppedLastGame}>
            <Trans>It stopped while on {game()}</Trans>
          </Narrative>
        )}
      </Show>
      <Show when={props.days.length > 0}>
        <Section purpose="collection">
          <Heading purpose="section">
            <Trans>Activity</Trans>
          </Heading>
          <SpaceActivityTimeline
            days={props.days}
            earlier={props.earlier}
            onShowEarlier={props.onShowEarlier}
          />
        </Section>
      </Show>
    </>
  );
}

/**
 * Presentational screen shown when a visited space has stopped: the space's
 * own top bar (back and the space's name) over a body that says it stopped,
 * what it was on when it stopped and everything that happened in it, and
 * offers the way back to Spaces. A stopped space is never deleted; it stays
 * listed for its host under "Stopped spaces".
 */
export function SpaceStoppedScreenView(
  props: SpaceStoppedScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  useActivityNavigation();
  const body = (): string => {
    const label = props.title;
    const username = props.hostName;
    return username.length > 0 ? t`${label}, hosted by ${username}` : label;
  };
  const days = (): readonly SpaceActivityDay[] => props.days ?? [];
  const lastGame = (): string | null => props.lastGame ?? null;
  const hasHistory = (): boolean => days().length > 0 || lastGame() !== null;
  return (
    <ClosedSpace
      name={props.title}
      leave={() => props.onBackToSpaces()}
      references={{
        back: Handles.spaceBackToSpaces,
        name: Handles.spaceName,
        stopped: Handles.spaceStopped,
      }}
    >
      <Show
        when={hasHistory()}
        fallback={
          <StoppedNotice
            body={body()}
            onBackToSpaces={() => props.onBackToSpaces()}
          />
        }
      >
        <Section purpose="archive">
          <StoppedNotice
            body={body()}
            onBackToSpaces={() => props.onBackToSpaces()}
          />
          <StoppedHistory
            lastGame={lastGame()}
            days={days()}
            earlier={props.earlier ?? 0}
            onShowEarlier={() => props.onShowEarlier?.()}
          />
        </Section>
      </Show>
    </ClosedSpace>
  );
}
