// @io-wall-ok environment
import { requireNonEmpty, Secret } from './secret';
import { SHARED_DATA_SECRET_NAMES } from './shared-data-secret-names';

export { SHARED_DATA_SECRET_NAMES };

export const SHARED_DATA_SECRETS = SHARED_DATA_SECRET_NAMES.map(
  (name) =>
    new Secret({
      name,
      hint: 'Shared reference data storage, managed by the OpenTofu fleet stack',
      pushToApiWorker: true,
      managedBy: 'tofu',
      validate: async ({ secretValue }) => requireNonEmpty(secretValue, name),
    })
);
