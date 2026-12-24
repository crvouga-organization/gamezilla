import { isAppTabActive } from '@product/app-root-shared/is-app-tab-active';
import { brandMarkSource } from '@product/product-brand-shared/brand-mark';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { Navigation } from '@platform/ui-semantic-client/semantic-page';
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
