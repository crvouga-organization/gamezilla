import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Pace } from '@pkgs/ui-semantic-client-ts/semantic-session';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import {
  MultiplayerRatingFigure,
  MultiplayerRatingGames,
  MultiplayerRatingPoolName,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
/**
 * The person's own multiplayer rating in every pool the game rates, inline
 * on the setup: one row per speed, or the game's one rating, each the
 * number over how many rated games stand behind it.
 */
export function MultiplayerRatingsView(props: {
  readonly ratings: readonly MultiplayerRatingView[];
  readonly modeName?: string | undefined;
}): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={
        <Show when={props.modeName} fallback={<Trans>Your ratings</Trans>}>
          {(mode) => <Trans>Your ratings · {mode()}</Trans>}
        </Show>
      }
      note={
        <Trans>
          Every matched game is rated. A rating moves once when its game ends.
        </Trans>
      }
    >
      <For each={props.ratings}>
        {(rating) => (
          <Entry
            behavior="read"
            identity={<Pace subject="rating" pool={rating.pool} />}
            subject="creation"
            title={<MultiplayerRatingPoolName pool={rating.pool} />}
            description={<MultiplayerRatingGames rating={rating} />}
            value={
              <Phrase
                purpose="statistic"
                testId={`multiplayer-rating-${rating.pool}-value`}
              >
                <MultiplayerRatingFigure rating={rating} />
              </Phrase>
            }
            dataSet={{ testid: `multiplayer-rating-${rating.pool}` }}
          />
        )}
      </For>
    </Collection>
  );
}
