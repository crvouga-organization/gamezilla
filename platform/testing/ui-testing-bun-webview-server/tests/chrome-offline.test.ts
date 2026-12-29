import { expect, test } from 'bun:test';
import { chromeOffline } from '@platform/ui-testing-bun-webview-server/chrome-offline';

const APP = 'http://app.test:4000';
const SERVER = 'http://api.test:8787';

const FILE = `${APP}/assets/board.js`;
const APP_SERVER = `${APP}/api/query`;
const ROOM_TICKET = `${SERVER}/api/room/ticket`;
const ROOM = `${SERVER.replace('http', 'ws')}/api/room`;
const PLACES = [FILE, APP_SERVER, ROOM_TICKET, ROOM];

type Rule = { readonly urlPattern: string; readonly offline: boolean };
type Told = { readonly online: boolean; readonly reached: readonly string[] };

function isRule(value: unknown): value is Rule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'urlPattern' in value &&
    typeof value.urlPattern === 'string' &&
    'offline' in value &&
    typeof value.offline === 'boolean'
  );
}

function chrome() {
  let rules: readonly Rule[] = [];
  let outdatedSwitch: unknown;
  const told: Told[] = [];
  const matches = (rule: Rule, url: string): boolean =>
    url.startsWith(rule.urlPattern.replace(/\*$/, ''));
  const reached = (): readonly string[] =>
    PLACES.filter((url) =>
      outdatedSwitch === undefined
        ? rules.find((rule) => matches(rule, url))?.offline !== true
        : outdatedSwitch !== true
    );
  const cdp = async (
    method: string,
    params: Record<string, unknown> = {}
  ): Promise<unknown> => {
    if (method === 'Network.emulateNetworkConditionsByRule') {
      outdatedSwitch = params['offline'];
      const next = params['matchedNetworkConditions'];
      rules = Array.isArray(next) ? next.filter(isRule) : [];
    }
    if (method === 'Network.overrideNetworkState')
      told.push({ online: params['offline'] === false, reached: reached() });
    return {};
  };
  return { cdp, told };
}

// regression: browser-offline-cut-nothing
test('a person whose network is cut keeps the files of the app and nothing else', async () => {
  const browser = chrome();
  const setOffline = chromeOffline(browser.cdp, APP);

  expect(await setOffline(true)).toBe(true);
  expect(await setOffline(false)).toBe(true);

  expect(browser.told).toEqual([
    { online: false, reached: [FILE] },
    { online: true, reached: PLACES },
  ]);
});
