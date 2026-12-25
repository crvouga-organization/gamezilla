import { verifyDeclaredEnvironment } from '@libs/infra-server-ts/drift-verify';
import { Then } from './define';

Then(
  'comparing this environment with the declared plan finds no pending changes',
  async () => {
    await verifyDeclaredEnvironment();
  }
);
