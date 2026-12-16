import { isAppTabActive } from '@libs/app-root-shared-ts/is-app-tab-active';
import { Navigation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import type { AppTabSpec } from './app-tabs';

export type AppTabBarViewProps = {
  /** The composed subs' tabs, in their declared order. */
  readonly tabs: readonly AppTabSpec[];
  /** The current route; the tab it belongs to is the current page. */
  readonly pathname: string;
  readonly onSelect: (tab: AppTabSpec) => void;
  /** An activity the participant can resume. */
  readonly ongoing?: JSX.Element;
};

/** Switches between workspaces and lets a participant resume an ongoing space. */
export function AppTabBarView(props: AppTabBarViewProps): JSX.Element {
  return (
    <Navigation
      scope="workspace"
      routes={props.tabs}
      current={(tab) =>
        isAppTabActive(tab.href, props.pathname, tab.alsoActiveUnder)
      }
      open={(tab) => props.onSelect(tab)}
      ongoing={props.ongoing}
    />
  );
}
