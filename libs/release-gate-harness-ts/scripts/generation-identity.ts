// @io-wall-ok filesystem process
import { existsSync } from 'node:fs';

if (
  !existsSync('libs/product-identity/product-identity.json') &&
  !process.argv.some((arg) =>
    /^--(?:dry(?:-run)?|graph|help|version)(?:=|$)/.test(arg)
  )
) {
  const { materializeIdentity } = await import(
    './materialize-product-identity'
  );
  materializeIdentity(true);
}
