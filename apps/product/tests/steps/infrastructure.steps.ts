import { verifyDeclaredEnvironment } from '@product/infra-server/drift-verify';
import { Then } from './define';

Then(
  'comparing this environment with the declared plan finds no pending changes',
  async () => {
    await verifyDeclaredEnvironment();
  }
);
