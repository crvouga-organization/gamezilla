import type { SyntheticPopulationOverview } from '@product/synthetic-population-shared/population-views';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { useEventTime } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { type Accessor, Show } from 'solid-js';

function usePopulationSentences() {
  const { t } = useLingui();
  return {
    online: (overview: SyntheticPopulationOverview): string => {
      const online = overview.online;
      return t`${online} online now`;
    },
    activity: (overview: SyntheticPopulationOverview): string => {
      const playing = overview.playing;
      const looking = overview.matchmaking;
      const recovering = overview.recovering;
      return t`${playing} playing, ${looking} looking for an opponent, ${recovering} recovering`;
    },
  };
}

export function useFreshness(
  observedAtMs: Accessor<number | undefined>,
  stale: Accessor<boolean>
): Accessor<string | undefined> {
  const { t } = useLingui();
  const updated = useEventTime(() =>
    new Date(observedAtMs() ?? 0).toISOString()
  );
  return () => {
    if (stale() || observedAtMs() === undefined) return undefined;
    const when = updated();
    return t`Updated ${when}`;
  };
}

/**
 * The population's state in one line, leading its hub and its Synthetic
 * Users: how many are wanted, how many are online now, what they are doing,
 * and how fresh the reading is.
 */
export function PopulationState(props: {
  readonly overview: SyntheticPopulationOverview;
  /** The last refresh failed, so the reading may be out of date. */
  readonly stale: boolean;
}): JSX.Element {
  const sentences = usePopulationSentences();
  const freshness = useFreshness(
    () => props.overview.observedAtMs,
    () => props.stale
  );
  return (
    <Narrative purpose="annotation" testId="synthetic-population-state">
      <Trans>
        Desired synthetic population{' '}
        <Phrase purpose="reference" testId="synthetic-population-desired-value">
          {props.overview.config.desired}
        </Phrase>
      </Trans>
      {' · '}
      <Show
        when={props.overview.online > 0}
        fallback={<Trans>none online</Trans>}
      >
        {sentences.online(props.overview)}
        {' · '}
        {sentences.activity(props.overview)}
      </Show>
      <Show when={freshness()}>{(label) => <> · {label()}</>}</Show>
    </Narrative>
  );
}
