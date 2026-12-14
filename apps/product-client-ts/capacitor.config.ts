// @io-wall-ok environment
import type { CapacitorConfig } from '@capacitor/cli';
import {
  brandOrigin,
  webOrigin,
} from '@libs/product-identity-shared-ts/brand-hosts';
import { androidApplicationId } from '@libs/product-identity-shared-ts/mobile-identity';
import { PRODUCT as identity } from '@libs/product-identity-shared-ts/product-identity';
import { COLOR_PALETTE } from '@pkgs/ui-root-shared-ts/color-palette';
import { version } from './package.json';

const commit = process.env['VITE_COMMIT_HASH'];
const config: CapacitorConfig = {
  appId: androidApplicationId(identity),
  appName: identity.brand.name,
  webDir: 'dist-mobile',
  backgroundColor: COLOR_PALETTE.background,
  plugins: {
    SystemBars: { initialViewportFitValueHint: 'cover' },
    CapacitorUpdater: {
      version: commit ? version + '+' + commit : version,
      autoUpdate: process.env['VITE_API_URL'] === brandOrigin('api'),
      updateUrl: webOrigin() + '/api/mobile-update/' + version,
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
