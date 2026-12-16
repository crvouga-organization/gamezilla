import { ScreenBodyScrollView } from '@pkgs/ui-root-client-ts/screen-body-scroll-view';
import { Tabs } from '@pkgs/ui-root-client-ts/tabs';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type Topic<K extends string> = {
  readonly value: K;
  readonly label: string;
  readonly badge?: string | number | undefined;
  readonly testId?: string | undefined;
};

type TopicsProps<K extends string> = {
  readonly purpose: 'directory' | 'sections';
  readonly label: string;
  readonly topics: readonly Topic<K>[];
  readonly current: K;
  readonly choose: (value: K) => void;
  readonly keepMounted?: boolean | undefined;
  readonly testId?: string;
  readonly children: (value: K) => JSX.Element;
};

/** Mutually exclusive views of one place: one tab row, the same on every page and sheet. */
export function Topics<K extends string>(props: TopicsProps<K>): JSX.Element {
  const directory = (): boolean => props.purpose === 'directory';
  const panel = (value: K): JSX.Element => (
    <Show when={directory()} fallback={props.children(value)}>
      <ScreenBodyScrollView fill scrollScope={value}>
        {props.children(value)}
      </ScreenBodyScrollView>
    </Show>
  );
  return (
    <Show when={props.topics.length > 1} fallback={panel(props.current)}>
      <Tabs<K>
        aria-label={props.label}
        fill={directory()}
        items={props.topics}
        value={props.current}
        onValueChange={props.choose}
        keepMounted={props.keepMounted}
        testId={props.testId}
      >
        {panel}
      </Tabs>
    </Show>
  );
}
