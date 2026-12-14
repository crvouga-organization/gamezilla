import { isAppTabActive } from '@libs/app-root-shared-ts/is-app-tab-active';
import { brandMarkSource } from '@libs/product-brand-shared-ts/brand-mark';
import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { Navigation } from '@pkgs/ui-semantic-client-ts/semantic-page';
import type { JSX } from '@solidjs/web';
import type { AppTabSpec } from './app-tabs';

export type AppBarViewProps = {
  /** The composed subs' tabs, in their declared order. */
  readonly tabs: readonly AppTabSpec[];
  /** The current route; its tab is the current page. */
  readonly pathname: string;
  readonly onSelect: (tab: AppTabSpec) => void;
};

/** Gives access to the main destinations, the current account and ongoing activities. */
export function AppBarView(props: AppBarViewProps): JSX.Element {
  return (
    <Navigation
      scope="application"
      routes={props.tabs}
      current={(tab) =>
        isAppTabActive(tab.href, props.pathname, tab.alsoActiveUnder)
      }
      open={(tab) => props.onSelect(tab)}
      product={PRODUCT_NAME}
      mark={brandMarkSource()}
    />
  );
}
