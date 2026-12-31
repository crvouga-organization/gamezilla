import {
  LANGUAGE_CHOICES,
  type LanguageChoice,
} from '@product/app-module-shared/language';

export function readLanguage(value: unknown): LanguageChoice {
  try {
    const record: unknown =
      typeof value === 'string' ? JSON.parse(value) : value;
    if (record && typeof record === 'object' && 'ui' in record) {
      return (
        LANGUAGE_CHOICES.find((choice) => choice === record.ui) ?? 'device'
      );
    }
  } catch {
    return 'device';
  }
  return 'device';
}
