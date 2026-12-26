import { actorEntry } from '@platform/actor-shared/actor';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import { loadAvatarStyle } from '@product/profile-shared/dicebear-styles';
import { profileAvatarSvg } from '@product/profile-shared/profile-dicebear';
import { avatarContract } from './avatar-actor';

export default actorEntry({
  ...avatarContract,
  create:
    () =>
    async ({ config, size }, { signal }) => {
      const picture = parseAvatarConfig(config);
      if (!picture) throw new Error('Invalid portrait');
      const style = await loadAvatarStyle(picture.style);
      signal.throwIfAborted();
      return profileAvatarSvg(style, picture, size);
    },
});
