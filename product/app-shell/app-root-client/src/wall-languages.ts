// @io-wall-ok platform

export function deviceLanguages(): readonly string[] {
  const browser = globalThis.navigator;
  if (browser?.languages?.length) return browser.languages;
  return browser?.language ? [browser.language] : [];
}
