// @io-wall-ok environment
import type { CapacitorConfig } from '@capacitor/cli';
import {
  brandOrigin,
  webOrigin,
} from '@product/product-identity-shared/brand-hosts';
import { androidApplicationId } from '@product/product-identity-shared/mobile-identity';
import { PRODUCT as identity } from '@product/product-identity-shared/product-identity';
import { version } from './package.json';
import { installedLane } from './scripts/native-lane';

const commit = process.env['VITE_COMMIT_HASH'];
const platform = process.env['MOBILE_PLATFORM'] === 'ios' ? 'ios' : 'android';
const production = process.env['VITE_API_URL'] === brandOrigin('api');
const lane = installedLane(platform);
const config: CapacitorConfig = {
  appId: androidApplicationId(identity),
  appName: identity.brand.name,
  webDir: 'dist-mobile',
  backgroundColor: identity.brand.backgroundColor,
  plugins: {
    SystemBars: { initialViewportFitValueHint: 'cover' },
    CapacitorUpdater: {
      version: commit ? lane + '+' + commit : version,
      autoUpdate: production && 'onLaunch',
      periodCheckDelay: production ? 600 : 0,
      updateUrl: webOrigin() + '/api/mobile-update/' + lane,
      statsUrl: '',
      channelUrl: '',
      appReadyTimeout: 30000,
    },
  },
  server: { hostname: 'localhost', androidScheme: 'https' },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  ios: {
    allowsLinkPreview: false,
    contentInset: 'never',
    webContentsDebuggingEnabled: false,
  },
};
export default config;
