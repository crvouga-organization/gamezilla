import { stagedAssets } from './staged-assets';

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

async function loadOpeningStyles(document: Document): Promise<void> {
  for (const failed of document.querySelectorAll(APPLIED_STYLES))
    failed.remove();
  const printed = document.head.querySelector(PRINTED_STYLES);
  const links = stagedAssets(document, OPENING_STYLES)
    .flat()
    .map((url) => {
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

export function applyOpeningStyles(document: Document): Promise<void> {
  const current = loading.get(document) ?? loadOpeningStyles(document);
  loading.set(document, current);
  return current;
}
