import { SetupError } from '@platform/os-server/tool-form';
import type { AppleClient } from './mobile-release-asc-check';

type Group = Awaited<ReturnType<AppleClient['list']>>[number];

export async function inviteInternalTester(
  apple: AppleClient,
  group: Group,
  email: string,
  approve: (question: string) => Promise<boolean>
) {
  const invite = await prepareTester(apple, email);
  return invite(group, approve);
}

export async function prepareTester(apple: AppleClient, email: string) {
  const filter = encodeURIComponent(email);
  const users = await apple.list('users?filter[username]=' + filter);
  if (!users.some((user) => user.attributes['username'] === email))
    throw new SetupError(
      'Use the email of an existing App Store Connect user with access to this app.'
    );
  const testers = await apple.list('betaTesters?filter[email]=' + filter);
  const tester = testers.find((item) => item.attributes['email'] === email);
  return async (
    group: Group,
    approve: (question: string) => Promise<boolean>
  ) => {
    if (group.attributes['isInternalGroup'] !== true)
      throw new SetupError('Expected an internal group.');
    const path = 'betaGroups/' + encodeURIComponent(group.id);
    if (tester) {
      const members = await apple.list(path + '/betaTesters?limit=200');
      if (members.some((member) => member.id === tester.id))
        return 'Already in the group.';
    }
    if (
      !(await approve(
        'Invite ' +
          email +
          ' to ' +
          group.attributes['name'] +
          ' for internal testing?'
      ))
    )
      return 'Invitation skipped.';
    if (tester) {
      await apple.addTester(group.id, tester.id);
    } else {
      await apple.create(
        'betaTesters',
        { email },
        {
          betaGroups: { data: [{ type: 'betaGroups', id: group.id }] },
        }
      );
    }
    return 'Apple accepted the tester request.';
  };
}
