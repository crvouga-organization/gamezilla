import { Capacitor, registerPlugin } from '@capacitor/core';

export type LaunchIconVariantName = 'violet' | 'ink' | 'paper';

export type LaunchIconPort = {
  setLaunchIcon: (variant: LaunchIconVariantName) => Promise<void>;
};

type NativeLaunchIconPlugin = {
  set(options: { readonly variant: LaunchIconVariantName }): Promise<void>;
};

const LaunchIcon = registerPlugin<NativeLaunchIconPlugin>('LaunchIcon');

export function createCapacitorLaunchIcon(): LaunchIconPort | undefined {
  const platform = Capacitor.getPlatform();
  if (platform !== 'ios' && platform !== 'android') return undefined;
  return {
    setLaunchIcon: (variant) => LaunchIcon.set({ variant }),
  };
}
