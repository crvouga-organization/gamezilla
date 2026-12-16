import type { LocalizedString } from '@pkgs/i18n-shared-ts/localized-string';
import type { JSX } from '@solidjs/web';
import { Entry } from './collection-entry';
import type { Common } from './collection-structure';
import type { EntryTopic } from './collection-topics';
import { Setting } from './semantic-status';
import type { Tracking } from './structure-policy';

/** A boolean preference has one visible title and one identically named switch. */
export function PreferenceToggle(
  props: Common & {
    title: LocalizedString;
    description?: JSX.Element;
    topic?: EntryTopic;
    value: boolean;
    change: (next: boolean) => void;
    disabled?: boolean | undefined;
    switchDataSet?: Tracking;
  }
): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.title}
      description={props.description}
      topic={props.topic}
      control={
        <Setting
          value={props.value}
          change={props.change}
          disabled={props.disabled}
          accessibleName={props.title}
          dataSet={props.switchDataSet}
        />
      }
      dataSet={props.dataSet}
    />
  );
}
