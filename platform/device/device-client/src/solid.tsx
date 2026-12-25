import type { ClipboardPort } from '@platform/device-shared/clipboard';
import type { HapticsPort } from '@platform/device-shared/haptics';
import { noopHaptics } from '@platform/device-shared/haptics';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';

const ClipboardContext = defineContext<ClipboardPort>('Clipboard');

export type ClipboardProviderProps = ParentProps<{
  readonly value: ClipboardPort;
}>;

export const ClipboardProvider: (props: ClipboardProviderProps) => JSX.Element =
  ClipboardContext.Provider;

export function useClipboard(): ClipboardPort {
  return ClipboardContext.use();
}

const AppLifecycleContext = defineContext<AppLifecycle>('AppLifecycle');

export type AppLifecycleProviderProps = ParentProps<{
  readonly value: AppLifecycle;
}>;

export const AppLifecycleProvider: (
  props: AppLifecycleProviderProps
) => JSX.Element = AppLifecycleContext.Provider;

export function useAppLifecycle(): AppLifecycle {
  return AppLifecycleContext.use();
}

const HapticsContext = defineContext<HapticsPort>('Haptics');

export type HapticsProviderProps = ParentProps<{
  readonly value: HapticsPort;
}>;

export const HapticsProvider: (props: HapticsProviderProps) => JSX.Element =
  HapticsContext.Provider;

export function useHaptics(): HapticsPort {
  return HapticsContext.use();
}

export function useOptionalHaptics(): HapticsPort {
  return HapticsContext.useOptional() ?? noopHaptics();
}
export type RewardProvider = {
  platform: 'web' | 'android' | 'ios';
  play: (placement: string, ticket: string) => Promise<void>;
};

const RewardContext = defineContext<RewardProvider | undefined>('Reward');
export const RewardProviderRoot = RewardContext.Provider;
export const useRewardProvider = RewardContext.useOptional;
