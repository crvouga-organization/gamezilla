import { type FileArrives, stagedAssets } from './staged-assets';

export const OPENING_STYLES = 'opening-styles';
const PRINTED_STYLES = 'style[data-printed-styles]';
const APPLIED_STYLES = 'link[data-opening-styles]';
const loading = new WeakMap<Document, Promise<void>>();

function loaded(link: HTMLLinkElement): Promise<void> {
  return new Promise((resolve, reject) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener(
      'error',
      () => reject(new Error(`Unable to load styles from ${link.href}`)),
      { once: true }
    );
  });
}

async function loadOpeningStyles(
  document: Document,
  arrives: FileArrives | undefined
): Promise<void> {
  for (const failed of document.querySelectorAll(APPLIED_STYLES))
    failed.remove();
  const urls = stagedAssets(document, OPENING_STYLES).flat();
  if (arrives !== undefined) await Promise.all(urls.map(arrives));
  const printed = document.head.querySelector(PRINTED_STYLES);
  const links = urls.map((url) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset['openingStyles'] = '';
    link.crossOrigin = '';
    link.href = url;
    return link;
  });
  const ready = links.map(loaded);
  if (printed === null) document.head.append(...links);
  else printed.before(...links);
  try {
    await Promise.all(ready);
  } catch (error) {
    loading.delete(document);
    throw error;
  }
  printed?.remove();
}

export function applyOpeningStyles(
  document: Document,
  arrives?: FileArrives
): Promise<void> {
  const current = loading.get(document) ?? loadOpeningStyles(document, arrives);
  loading.set(document, current);
  return current;
}
