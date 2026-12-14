import type { JSX } from '@solidjs/web';
import { AppTabBarView } from './app-tab-bar-view';
import type { AppTabSpec } from './app-tabs';
import { useAppTabs } from './app-tabs';

export type AppTabBarProps = {
  readonly pathname: string;
  readonly onSelect: (tab: AppTabSpec) => void;
  /** An activity the participant can resume. */
  readonly ongoing?: JSX.Element;
};

/** Wires `AppTabBarView` to the composed subs' tabs. */
export function AppTabBar(props: AppTabBarProps): JSX.Element {
  const tabs = useAppTabs();
  return (
    <AppTabBarView
      tabs={tabs()}
      pathname={props.pathname}
      onSelect={props.onSelect}
      ongoing={props.ongoing}
    />
  );
}
