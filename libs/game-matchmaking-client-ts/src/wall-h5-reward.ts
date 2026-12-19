declare global {
  interface Window {
    adsbygoogle?: { push(options: Record<string, unknown>): unknown };
  }
}
let ready: Promise<void> | undefined;
function adBreak(options: Record<string, unknown>) {
  (window.adsbygoogle ??= []).push(options);
}
function initialize(client: string) {
  return new Promise<void>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.async = true;
    tag.crossOrigin = 'anonymous';
    tag.src =
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' +
      client;
    tag.dataset['adClient'] = client;
    const timeout = window.setTimeout(
      () => reject(new Error('Ads unavailable')),
      15000
    );
    tag.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('Ads unavailable'));
    };
    adBreak({
      preloadAdBreaks: 'on',
      sound: 'off',
      onReady: () => {
        window.clearTimeout(timeout);
        resolve();
      },
    });
    document.head.append(tag);
  });
}
export async function playH5Reward(client: string) {
  if (!/^ca-pub-\d{16}$/.test(client)) throw new Error('Invalid publisher');
  await (ready ??= initialize(client).catch((error) => {
    ready = undefined;
    throw error;
  }));
  return requestReward(adBreak);
}
export function requestReward(
  place: (options: {
    type: 'reward';
    name: string;
    beforeReward: (show: () => void) => void;
    adViewed: () => void;
    adDismissed: () => void;
    adBreakDone: () => void;
  }) => void
) {
  return new Promise<void>((resolve, reject) => {
    let completed = false;
    place({
      type: 'reward',
      name: 'matched-games',
      beforeReward: (show: () => void) => show(),
      adViewed: () => {
        completed = true;
      },
      adDismissed: () => {
        completed = false;
      },
      adBreakDone: () =>
        completed ? resolve() : reject(new Error('Ad incomplete')),
    });
  });
}
