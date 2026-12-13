import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
  settingTopic,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';

import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { GameSettingsPlace } from './game-settings';

export type GameSettingsRowView = {
  readonly key: string;
  readonly title: JSX.Element;
  readonly caption?: JSX.Element | undefined;
  readonly testId: string;
  readonly opens: GameSettingsPlace;
};

export type GameSettingsScreenViewProps = {
  /** The group shown: the settings' root, or one a row opened. */
  readonly place: GameSettingsPlace;
  /** The group's name: "Settings" for the root, else its row's title. */
  readonly title: JSX.Element;
  /** One line under the name. */
  readonly subtitle?: JSX.Element | undefined;
  /** The rows the person may see, in the order the game declared. */
  readonly rows: readonly GameSettingsRowView[];
  /**
   * The controls of a group that holds settings rather than rows leading
   * onward: the platform draws them as menu rows in one section.
   */
  readonly controls?: JSX.Element | undefined;
  readonly onOpen: (place: GameSettingsPlace) => void;
};

/**
 * One group of a game's settings, presentational: a hub of the rows the
 * game declared as data, each leading onward to a nested group.
 * A group none of whose rows the person
 * may see says so instead of standing blank. `GameSettingsScreen` reads the
 * game's tree, hides rows by permission and keeps the place.
 */
export function GameSettingsScreenView(
  props: GameSettingsScreenViewProps
): JSX.Element {
  return (
    <Activity
      purpose="task"
      route="game-settings"
      title={props.title}
      description={props.subtitle}
      dataSet={{ testid: 'game-settings', place: props.place.screen }}
    >
      <Show
        when={props.controls === undefined}
        fallback={<Collection scope="topic">{props.controls}</Collection>}
      >
        <Show
          when={props.rows.length > 0}
          fallback={
            <Empty
              announce
              scope="section"
              title={<Trans>Nothing to open here</Trans>}
              body={
                <Trans>
                  None of these settings are available to you. Go back to choose
                  something else.
                </Trans>
              }
              dataSet={{ testid: 'game-settings-empty' }}
            />
          }
        >
          <Collection scope="topic">
            <For each={props.rows}>
              {(row) => (
                <Entry
                  behavior="open"
                  topic={settingTopic(row.key)}
                  title={row.title}
                  description={row.caption}
                  run={() => props.onOpen(row.opens)}
                  dataSet={{ testid: row.testId }}
                />
              )}
            </For>
          </Collection>
        </Show>
      </Show>
    </Activity>
  );
}
