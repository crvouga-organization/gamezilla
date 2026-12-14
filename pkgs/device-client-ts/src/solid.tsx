import type { ClipboardPort } from '@pkgs/device-shared-ts/clipboard';
import type { HapticsPort } from '@pkgs/device-shared-ts/haptics';
import { noopHaptics } from '@pkgs/device-shared-ts/haptics';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { booleanKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import type { AppLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, type ParentProps } from 'solid-js';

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

const HAPTICS_ENABLED_ROW_KEY = asKeyword('ui.prefs/haptics-enabled');
const HAPTICS_VALUE_ATTR = asKeyword('ui.prefs/value');
const HAPTICS_ENABLED_CODEC = booleanKvCodec(HAPTICS_VALUE_ATTR);

export type HapticsPreference = {
  readonly enabled: Accessor<boolean>;
  readonly setEnabled: (next: boolean | ((prev: boolean) => boolean)) => void;
};

const HapticsPreferenceContext =
  defineContext<HapticsPreference>('HapticsPreference');

/**
 * Provides the persisted haptic feedback preference backed by the ambient KV store.
 */
export function HapticsPreferenceProvider(props: ParentProps): JSX.Element {
  const [enabled, setEnabled] = createKvState<boolean>({
    key: HAPTICS_ENABLED_ROW_KEY,
    default: true,
    codec: HAPTICS_ENABLED_CODEC,
  });
  return (
    <HapticsPreferenceContext.Provider value={{ enabled, setEnabled }}>
      {props.children}
    </HapticsPreferenceContext.Provider>
  );
}

export function useOptionalHapticsPreference(): HapticsPreference | undefined {
  return HapticsPreferenceContext.useOptional();
}

export function useHapticsControlState(): HapticsPreference {
  const provided = useOptionalHapticsPreference();
  if (provided !== undefined) return provided;
  const [enabled, setEnabled] = createSignal(true);
  return { enabled, setEnabled };
}
