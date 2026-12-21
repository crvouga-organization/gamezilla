export const STYLE_KEYS = [
  'adventurer',
  'adventurerNeutral',
  'avataaars',
  'avataaarsNeutral',
  'bigEars',
  'bigEarsNeutral',
  'bigSmile',
  'bottts',
  'botttsNeutral',
  'croodles',
  'croodlesNeutral',
  'dylan',
  'funEmoji',
  'glass',
  'icons',
  'identicon',
  'initials',
  'lorelei',
  'loreleiNeutral',
  'micah',
  'miniavs',
  'notionists',
  'notionistsNeutral',
  'openPeeps',
  'personas',
  'pixelArt',
  'pixelArtNeutral',
  'rings',
  'shapes',
  'thumbs',
  'toonHead',
] as const;

export type StyleKey = (typeof STYLE_KEYS)[number];

export const DEFAULT_STYLE_KEY: StyleKey = 'funEmoji';

const ACRONYMS = new Set(['svg', 'ui', 'api']);

export function styleLabel(key: StyleKey): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^[a-z]/, (c) => c.toUpperCase())
    .split(' ')
    .map((word) =>
      ACRONYMS.has(word.toLowerCase()) ? word.toUpperCase() : word
    )
    .join(' ');
}

export function isStyleKey(key: string): key is StyleKey {
  return STYLE_KEYS.some((styleKey) => styleKey === key);
}

export function styleKeyOrDefault(key: string): StyleKey {
  return isStyleKey(key) ? key : DEFAULT_STYLE_KEY;
}
