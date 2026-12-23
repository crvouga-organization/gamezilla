import type { ComposedSubClients } from '@product/sub-client/compose-client';
import type { ComposedSubs } from '@product/sub-shared/compose';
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
