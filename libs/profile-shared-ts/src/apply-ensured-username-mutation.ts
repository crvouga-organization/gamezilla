import { userTextArg } from '@libs/moderation-shared-ts/moderated-args';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';

export const applyEnsuredUsernameMutation = defineMutation({
  name: 'applyEnsuredUsername',
  args: z.object({
    username: userTextArg('username', z.string().min(1)),
  }),
  run() {
    return new Promise<never>(() => {
      throw new MutationError(
        'USERNAME_CHANGE_DISABLED',
        'Choose a username on your profile.'
      );
    });
  },
});
