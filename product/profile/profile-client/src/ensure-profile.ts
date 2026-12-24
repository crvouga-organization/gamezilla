import {
  peekPendingSignupUsername,
  takePendingSignupUsername,
} from '@product/auth-shared/pending-signup-username';
import { ensureProfileMutation } from '@product/profile-shared/ensure-profile-mutation';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';

export class ProfileEnsurer {
  constructor(
    private readonly mutationClient: MutationClient,
    private readonly authClient: object
  ) {}

  async ensure(externalUserId: string | null): Promise<void> {
    const username = peekPendingSignupUsername(this.authClient, externalUserId);
    const result = await this.mutationClient.mutate(
      ensureProfileMutation,
      username === null ? {} : { username }
    );
    if (!result.ok) throw new Error(result.failures[0]?.message);
    if (username !== null) takePendingSignupUsername(this.authClient);
  }
}
