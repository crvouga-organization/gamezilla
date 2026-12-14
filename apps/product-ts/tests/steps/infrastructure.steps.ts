import { verifyDeclaredEnvironment } from '@libs/infra-server-ts/drift-verify';
import { Then } from './define';

Then('this environment is exactly as the team planned it', async () => {
  await verifyDeclaredEnvironment();
});
