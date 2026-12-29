type Cdp = (
  method: string,
  params?: Record<string, unknown>
) => Promise<unknown>;

const OPEN = { latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const SHUT = { latency: 0, downloadThroughput: 0, uploadThroughput: 0 };

function installedFilesOnly(appOrigin: string) {
  return [
    { urlPattern: `${appOrigin}/api/*`, ...SHUT, offline: true },
    { urlPattern: `${appOrigin}/*`, ...OPEN, offline: false },
    { urlPattern: '', ...SHUT, offline: true },
  ];
}

export function chromeOffline(cdp: Cdp, appOrigin: string) {
  let networkEnabled = false;
  return async (offline: boolean): Promise<boolean> => {
    if (!networkEnabled) {
      await cdp('Network.enable', {});
      networkEnabled = true;
    }
    await cdp('Network.emulateNetworkConditionsByRule', {
      matchedNetworkConditions: offline ? installedFilesOnly(appOrigin) : [],
    });
    await cdp('Network.overrideNetworkState', {
      offline,
      ...(offline ? SHUT : OPEN),
    });
    return true;
  };
}
