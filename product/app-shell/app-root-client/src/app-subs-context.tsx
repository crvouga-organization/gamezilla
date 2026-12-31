import { defineContext } from '@platform/solid-context-client/define-context';
import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import type { ComposedSubClients } from '@product/app-module-client/compose-client';
import type { ComposedSubs } from '@product/app-module-shared/compose';

export type LoadComposedSubs = () => Promise<ComposedSubs>;

export type AppComposition = {
  readonly clients: ComposedSubClients;
  readonly loadApp: LoadComposedSubs;
  readonly releasedAnswers?: ReleasedAnswers | undefined;
};

const AppCompositionContext = defineContext<AppComposition>('AppComposition');

export const AppCompositionProvider = AppCompositionContext.Provider;

export function useAppSubs(): ComposedSubClients {
  return AppCompositionContext.use().clients;
}

export function useAppData(): LoadComposedSubs {
  return AppCompositionContext.use().loadApp;
}

export function useReleasedAnswers(): ReleasedAnswers | undefined {
  return AppCompositionContext.use().releasedAnswers;
}
