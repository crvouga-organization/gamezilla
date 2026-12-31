export const LANGUAGE_CHOICES = ['device', 'en', 'pl', 'ar'] as const;
export type LanguageChoice = (typeof LANGUAGE_CHOICES)[number];
export type Language = Exclude<LanguageChoice, 'device'>;
