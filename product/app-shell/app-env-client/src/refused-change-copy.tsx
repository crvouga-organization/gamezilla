import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  isRefusedChangeToldInContext,
  type RefusedChangeToldInContext,
} from './refused-changes-told-in-context';
import { useRefusedPublicationCopy } from './refused-publication-copy';

export type RefusedChangeCopy = {
  readonly title: (mutationName: string | null, code: string) => string;
  readonly detail: (code: string, meta: string | null) => string;
};

export function useRefusedChangeCopy(): RefusedChangeCopy {
  const { t } = useLingui();
  const publicationDetail = useRefusedPublicationCopy();
  const whatWasNotSaved = (name: string): string | undefined => {
    const copy: Readonly<Record<RefusedChangeToldInContext, () => string>> = {
      renameSpace: () => t`Your space wasn't renamed`,
      setSpaceDiscoverable: () => t`Who can find your space wasn't changed`,
      stopSpace: () => t`Your space wasn't ended`,
      leaveSpace: () => t`You didn't leave the space`,
      startSpace: () => t`Your new space wasn't created`,
      addSpaceUser: () => t`That person wasn't added to the space`,
      removeSpaceUser: () => t`That person wasn't removed from the space`,
      blockUser: () => t`Your block or report wasn't saved`,
      unblockUser: () => t`That person wasn't unblocked`,
      removeFriend: () => t`That friend wasn't removed`,
      cancelFriendRequest: () => t`Your friend request wasn't cancelled`,
      declineFriendRequest: () => t`That friend request wasn't declined`,
      updateProfileAppearance: () => t`Your profile changes weren't saved`,
      patchAvatar: () => t`Your avatar change wasn't saved`,
      savePuzzleFeedSettings: () => t`Your puzzle settings weren't saved`,
      publishPuzzleContent: () => t`Publication did not go ahead`,
    };
    return isRefusedChangeToldInContext(name) ? copy[name]() : undefined;
  };
  return {
    title: (mutationName, code) => {
      if (code === 'SPACE_NOT_FOUND') return t`That space could not be found`;
      if (mutationName !== null) {
        const action = whatWasNotSaved(mutationName);
        if (action !== undefined) return action;
      }
      if (code === 'VALIDATION_FAILED') return t`Some details weren’t accepted`;
      if (code === 'FORBIDDEN') return t`Permission needed`;
      return t`A change wasn't saved`;
    },
    detail: (code, meta) => {
      const publication = publicationDetail(code, meta);
      if (publication !== undefined) return publication;
      if (code === 'VALIDATION_FAILED')
        return t`Check what you entered, then try saving again.`;
      if (code === 'FORBIDDEN')
        return t`Check that you’re using the right account or ask for access.`;
      if (code === 'SPACE_NOT_FOUND')
        return t`This request could not be applied. Dismiss this notice and choose another space from the lobby.`;
      if (code === 'SPACE_TITLE_NOT_ALLOWED')
        return t`That space name is not allowed. The change was undone.`;
      if (code === 'REPORT_LIMIT')
        return t`You've sent as many reports as one day allows. You can still block this person without a report.`;
      if (code === 'SPACE_TAKEN')
        return t`That space belongs to the account you used before signing in, so it can't be created again here. Dismiss this notice and start a new space.`;
      return t`This request was not saved. Check the current details before trying again.`;
    },
  };
}
