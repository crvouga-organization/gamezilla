import type { LanguageChoice } from '@product/app-module-shared/language';
import type { JSX } from '@solidjs/web';
import { type Accessor, type Component, createContext } from 'solid-js';

export type LanguagePreference = {
  readonly choice: Accessor<LanguageChoice | undefined>;
  readonly save: (choice: LanguageChoice) => Promise<boolean>;
};

export type LanguageSource = Component<{
  readonly children: (preference: LanguagePreference) => JSX.Element;
}>;

export const LanguagePreferenceSlot = createContext<LanguageSource | null>(
  null
);

export type SubRoute = {
  readonly path: string;
  readonly component: Component & { readonly preload?: () => Promise<unknown> };
  readonly tab?: true | undefined;
  readonly presentation?: 'modal' | undefined;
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
