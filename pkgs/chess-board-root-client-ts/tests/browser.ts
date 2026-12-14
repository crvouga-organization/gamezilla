import './browser.css';

export { renderApplication as mountBoardSubject } from '@pkgs/ui-root-client-ts/render-application';

export function openBoardDocument() {
  document.title = 'Chessboard contract example';
  document.documentElement.lang = 'en';
  const root = document.createElement('main');
  root.id = 'example';
  document.body.append(root);
  return {
    root,
    reducedMotion: installMotionPreference(),
    parent(width: number, scale = 1) {
      root.style.width = `${width}px`;
      root.style.transform = `scale(${scale})`;
    },
  };
}

function installMotionPreference() {
  const matchMedia = window.matchMedia.bind(window);
  let reduced = false;
  let current: MediaQueryList | undefined;
  window.matchMedia = (query) => {
    const media = matchMedia(query);
    if (query === '(prefers-reduced-motion: reduce)') {
      Object.defineProperty(media, 'matches', { get: () => reduced });
      current = media;
    }
    return media;
  };
  return (value: boolean) => {
    reduced = value;
    current?.dispatchEvent(new Event('change'));
  };
}
