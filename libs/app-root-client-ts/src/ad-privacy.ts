import { createSignal } from 'solid-js';

export type AdPrivacyAction = {
  readonly open: () => Promise<void>;
};

export const [adPrivacy, setAdPrivacy] = createSignal<AdPrivacyAction | null>(
  null
);

const [adPrivacyRefresh, setAdPrivacyRefresh] = createSignal<
  (() => void) | undefined
>(undefined);

export function registerAdPrivacyRefresh(
  refresh: (() => void) | undefined
): void {
  setAdPrivacyRefresh(() => refresh);
}

export function refreshAdPrivacy(): void {
  adPrivacyRefresh()?.();
}
