export const CHROME_FOR_TESTING_TOOL = 'http:chrome-for-testing';

export function chromeArchivePath(platform: string) {
  if (platform === 'win32') return 'chrome.exe';
  if (platform === 'darwin')
    return 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  return 'chrome';
}
