import { createRoot, createSignal } from 'solid-js';
export const [adPrivacy, setAdPrivacy] = createRoot(() =>
  createSignal<{
    open: () => Promise<void>;
  } | null>(null)
);
