import { createSignal } from 'solid-js';

export type AdPrivacyAction = {
  readonly open: () => Promise<void>;
};

export const [adPrivacy, setAdPrivacy] = createSignal<AdPrivacyAction | null>(
  null
);

const [adPrivacyRefreshSignal, setAdPrivacyRefresh] = createSignal<
  (() => void) | undefined
>(undefined);

export const adPrivacyRefresh = adPrivacyRefreshSignal;

export function registerAdPrivacyRefresh(
  refresh: (() => void) | undefined
): void {
  setAdPrivacyRefresh(() => refresh);
}
