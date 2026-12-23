import { createSignal } from 'solid-js';

export type AdPrivacyAction = {
  readonly open: () => Promise<void>;
};

export const [adPrivacy, setAdPrivacy] = createSignal<AdPrivacyAction | null>(
  null
);

let refreshPrivacy: (() => void) | undefined;

export function registerAdPrivacyRefresh(
  refresh: (() => void) | undefined
): void {
  refreshPrivacy = refresh;
}

export function refreshAdPrivacy(): void {
  refreshPrivacy?.();
}
