import { DEFAULT_LEXICON_KEY, SHORT_LEXICON } from './word-tiles-dictionary';

const MODES = ['single', 'double', 'five'];
export function challengeMode(settings: string): string {
  return settings.split('.').find((key) => MODES.includes(key)) ?? 'strict';
}
export function dictionaryKey(settings: string): string {
  return settings.split('.').includes('short')
    ? SHORT_LEXICON.key
    : DEFAULT_LEXICON_KEY;
}
export function changeSetting(settings: string, choice: string): string | null {
  let layout = settings.split('.')[0];
  let short = dictionaryKey(settings) === SHORT_LEXICON.key;
  let mode = challengeMode(settings);
  if (['r1', 'mini', 'modern', 'super'].includes(choice)) layout = choice;
  else if (['short', 'full'].includes(choice)) short = choice === 'short';
  else if (choice === 'strict' || MODES.includes(choice)) mode = choice;
  else return null;
  return [layout, short ? 'short' : '', mode === 'strict' ? '' : mode]
    .filter(Boolean)
    .join('.');
}
