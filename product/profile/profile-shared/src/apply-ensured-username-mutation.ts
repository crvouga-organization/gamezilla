import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { userTextArg } from '@product/moderation-shared/moderated-args';
import * as z from 'zod';

export const applyEnsuredUsernameMutation = defineMutation({
  name: 'applyEnsuredUsername',
  args: z.object({
    username: userTextArg('username', z.string().min(1)),
  }),
  async run() {
    throw new MutationError(
      'USERNAME_CHANGE_DISABLED',
      'Choose a username on your profile.'
    );
  },
});
