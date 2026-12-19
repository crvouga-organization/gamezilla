import { createSignal } from 'solid-js';
export const [adPrivacy, setAdPrivacy] = createSignal<{
  open: () => Promise<void>;
} | null>(null);
