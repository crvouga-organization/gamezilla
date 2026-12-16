import { MenuList } from '@pkgs/ui-root-client-ts/menu-list';
import {
  MenuSection,
  MenuSectionContent,
} from '@pkgs/ui-root-client-ts/menu-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { EntrySubject, Tracking } from './structure-policy';

export type { EntrySubject };

export type Common = { dataSet?: Tracking | undefined };

type CollectionProps = Common & { children: JSX.Element } & (
  | {
      scope: 'sequence';
      title?: never;
      summary?: never;
      note?: never;
      requirement?: never;
    }
  | ({
      scope: 'topic' | 'directory';
      title?: JSX.Element;
      summary?: JSX.Element;
    } & (
      | { note?: JSX.Element; requirement?: never }
      | { requirement: JSX.Element; note?: never }
    ))
);

/** A standalone topic, a directory with its own collection, or a sequence belonging to a parent topic. */
export function Collection(props: CollectionProps): JSX.Element {
  return (
    <Show
      when={props.scope === 'sequence'}
      fallback={
        <MenuSection
          title={props.title}
          description={props.summary}
          footer={props.requirement ?? props.note}
          footerInside={'requirement' in props}
          ownPanel={props.scope === 'directory'}
          dataSet={props.dataSet}
        >
          {props.children}
        </MenuSection>
      }
    >
      <MenuList dataSet={props.dataSet}>{props.children}</MenuList>
    </Show>
  );
}

export function CollectionContext(
  props: Common & { children: JSX.Element }
): JSX.Element {
  return (
    <MenuSectionContent dataSet={props.dataSet}>
      {props.children}
    </MenuSectionContent>
  );
}
