import { describe, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { accessibleName } from '@platform/a11y-shared/accessible-name';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { imageName } from '@platform/a11y-shared/name-rules';
import { roleOf } from '@platform/a11y-shared/roles';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { ProfileAvatarFigure } from '@product/profile-client/profile-avatar-figure';

import { render } from '@solidjs/testing-library';

function pictureHeard(): {
  readonly role: string | null;
  readonly name: string;
} {
  const avatar = document.querySelector('[data-component="Avatar"]');
  if (avatar === null) throw new Error('no avatar drawn');
  const picture = avatar.closest('[role="img"]') ?? avatar;
  return { role: roleOf(picture), name: accessibleName(picture) };
}

describe('profile avatar', () => {
  // regression: a11y-profile-avatar-unnamed
  test('is heard as an image named as the person’s avatar', () => {
    const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
    render(() => (
      <I18nProvider i18n={i18n}>
        <TaskContext scope="content">
          <ProfileAvatarFigure>
            <DeviceAvatar
              avatarConfig={null}
              seedFallback="alice"
              purpose="profile"
            />
          </ProfileAvatarFigure>
        </TaskContext>
      </I18nProvider>
    ));
    const heard = pictureHeard();
    expect(heard.role).toBe('img');
    expect(heard.name.toLowerCase()).toContain('avatar');
    expect(auditTree(document.body, [imageName]).map(formatFailure)).toEqual(
      []
    );
  });
});
