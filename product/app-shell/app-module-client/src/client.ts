import type { JSX } from '@solidjs/web';
import type { Accessor, Component } from 'solid-js';

export type SubRoute = {
  readonly path: string;
  readonly component: Component & { readonly preload?: () => Promise<unknown> };
  readonly tab?: true | undefined;
};

export type SubTab = {
  readonly name: string;
  readonly href: string;
  readonly order: number;
  readonly label: () => string;
  readonly destination:
    | 'home'
    | 'spaces'
    | 'search'
    | 'profile'
    | { readonly inbox: () => () => number };
  readonly testID: string;
  readonly alsoActiveUnder?: readonly string[] | undefined;
  readonly showInSpaceBar?: boolean | undefined;
};

export type SubProvider = Component<{ readonly children: JSX.Element }>;

export type NameReader = (playerId: Accessor<string>) => Accessor<string>;

export type SubClient = {
  readonly name: string;
  readonly subs?: readonly SubClient[];
  readonly routes: readonly SubRoute[];
  readonly tabs?: readonly SubTab[];
  readonly chrome?: SubProvider;
  readonly session?: SubProvider;
  readonly tabsDock?: Component;
  readonly tabsDockPlace?: Component;
  readonly ownName?: NameReader;
  readonly prefetch?: () => Promise<unknown>;
};

export function defineSubClient(client: SubClient): SubClient {
  return client;
}
