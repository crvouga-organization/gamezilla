import type { ComposedSubClients } from '@product/app-module-client/compose-client';
import type { ComposedSubs } from '@product/app-module-shared/compose';
import { defineContext } from '@platform/solid-context-client/define-context';

export type LoadComposedSubs = () => Promise<ComposedSubs>;

export type AppComposition = {
  readonly clients: ComposedSubClients;
  readonly loadApp: LoadComposedSubs;
};

const AppCompositionContext = defineContext<AppComposition>('AppComposition');

export const AppCompositionProvider = AppCompositionContext.Provider;

export function useAppSubs(): ComposedSubClients {
  return AppCompositionContext.use().clients;
}

export function useAppData(): LoadComposedSubs {
  return AppCompositionContext.use().loadApp;
}
