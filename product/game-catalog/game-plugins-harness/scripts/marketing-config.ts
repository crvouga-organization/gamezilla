// @io-wall-ok environment process

import { wallClock } from '@platform/clock-shared/wall';
import { PRODUCT } from '@product/product-identity-shared/product-identity';

const daily = process.argv.includes('--daily');
const date = new Date(wallClock.now()).toLocaleDateString('sv-SE', {
  timeZone: 'America/Phoenix',
});
const day = Date.parse(date) / 86400000;
const root = process.env['MARKETING_DIR'] ?? 'dist/marketing';
const folder = daily ? root + '/' + date : root;

const brand =
  process.env['MARKETING_NAME'] ??
  (PRODUCT.brand.domain.endsWith('.example') ? '' : PRODUCT.brand.name);

export { brand, daily, day, folder };
