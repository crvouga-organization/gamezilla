import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import {
  peekPendingSignupUsername,
  takePendingSignupUsername,
} from '@product/auth-shared/pending-signup-username';
import { ensureProfileMutation } from '@product/profile-shared/ensure-profile-mutation';
import {
  type ProfileRow,
  profileRowByIdSql,
} from '@product/profile-shared/profile-row-sql';

type ProfileClient = Pick<MutationClient, 'mutate'> & {
  query(
    statement: ReturnType<typeof profileRowByIdSql>
  ): Promise<readonly Pick<ProfileRow, 'username'>[]>;
};

export class ProfileEnsurer {
  constructor(
    private readonly mutationClient: ProfileClient,
    private readonly authClient: object
  ) {}

  async ensure(
    profileId: string,
    externalUserId: string | null
  ): Promise<void> {
    const username = peekPendingSignupUsername(this.authClient, externalUserId);
    if (username === null && (await this.isNamed(profileId))) return;
    const result = await this.mutationClient.mutate(
      ensureProfileMutation,
      username === null ? {} : { username }
    );
    if (!result.ok) throw new Error(result.failures[0]?.message);
    if (username !== null) takePendingSignupUsername(this.authClient);
  }

  private async isNamed(profileId: string): Promise<boolean> {
    const [row] = await this.mutationClient.query(profileRowByIdSql(profileId));
    return Boolean(row?.username);
  }
}
