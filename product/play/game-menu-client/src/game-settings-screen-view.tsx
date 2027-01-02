import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
  settingTopic,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';

import { Empty } from '@platform/ui-semantic-client/semantic-state';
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

export type GameSettingsSectionView = {
  readonly key: string;
  readonly title: JSX.Element;
  readonly summary?: JSX.Element | undefined;
  readonly controls: JSX.Element;
};

export type GameSettingsScreenViewProps = {
  /** The group shown: the settings' root, or one a row opened. */
  readonly place: GameSettingsPlace;
  /** The group's name: "Settings" for the root, else its row's title. */
  readonly title: JSX.Element;
  /** One line under the name. */
  readonly subtitle?: JSX.Element | undefined;
  /** Optional game parameter controls shown at the root of settings. */
  readonly gameControl?: JSX.Element | undefined;
  /**
   * The settings the person may change, each set under the name its game
   * gave it and changed in place.
   */
  readonly sections?: readonly GameSettingsSectionView[] | undefined;
  /** The rows leading onward to a group of groups, in the order declared. */
  readonly rows: readonly GameSettingsRowView[];
  /** Puts the settings shown back as the game ships them; absent while they already are. */
  readonly onReset?: (() => void) | undefined;
  readonly onOpen: (place: GameSettingsPlace) => void;
  /** Leaves a group with nothing the person may change. */
  readonly onBack?: (() => void) | undefined;
};

function NothingToChange(props: {
  readonly onBack: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const back = () => props.onBack;
  return (
    <Empty
      announce
      scope="section"
      title={<Trans>Nothing to change here</Trans>}
      body={<Trans>None of these settings are available to you.</Trans>}
      action={
        back() === undefined
          ? undefined
          : { label: t`Go back`, onClick: () => back()?.() }
      }
      dataSet={{ testid: 'game-settings-empty' }}
    />
  );
}

function OnwardRows(props: {
  readonly rows: readonly GameSettingsRowView[];
  readonly onOpen: (place: GameSettingsPlace) => void;
}): JSX.Element {
  return (
    <Show when={props.rows.length > 0}>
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
  );
}

function ResetToDefaults(props: {
  readonly onReset: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.onReset} keyed>
      {(reset) => (
        <Section purpose="commands">
          <Action
            purpose="support"
            task="restart"
            label={t`Reset to defaults`}
            run={reset}
            dataSet={{ testid: 'game-settings-reset' }}
          />
        </Section>
      )}
    </Show>
  );
}

/**
 * One group of a game's settings, presentational: every setting the group
 * holds is on this one page under the name its game gave it, showing its
 * current value and changed in place. Only a group of groups is a row
 * leading onward. A group with nothing the person may change says so,
 * with the way out. `GameSettingsScreen` reads the game's tree, hides rows
 * by permission and keeps the place.
 */
export function GameSettingsScreenView(
  props: GameSettingsScreenViewProps
): JSX.Element {
  const sections = () => props.sections ?? [];
  return (
    <Activity
      purpose="task"
      route="game-settings"
      title={props.title}
      description={props.subtitle}
      decision={null}
      dataSet={{ testid: 'game-settings', place: props.place.screen }}
    >
      {props.gameControl}
      <Show
        when={sections().length > 0 || props.rows.length > 0}
        fallback={<NothingToChange onBack={props.onBack} />}
      >
        <For each={sections()}>
          {(section) => (
            <Collection
              scope="topic"
              title={section.title}
              summary={section.summary}
              dataSet={{ testid: `game-settings-section-${section.key}` }}
            >
              {section.controls}
            </Collection>
          )}
        </For>
        <OnwardRows rows={props.rows} onOpen={props.onOpen} />
        <ResetToDefaults onReset={props.onReset} />
      </Show>
    </Activity>
  );
}
