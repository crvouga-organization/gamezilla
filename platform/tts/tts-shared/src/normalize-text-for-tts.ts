import { speakNotation } from './speak-notation';

function replaceDashesWithComma(text: string): string {
  const parts = text.split(/[—–]/);
  if (parts.length === 1) return text;
  return parts
    .map((part, index) => {
      if (index === 0) return part.trimEnd();
      if (index === parts.length - 1) return part.trimStart();
      return part.trim();
    })
    .join(', ');
}

export function normalizeTextForTts(text: string): string {
  return replaceDashesWithComma(speakNotation(text))
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2026/g, '...')
    .replace(/  +/g, ' ')
    .trim();
}
