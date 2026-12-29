import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { appendNoteToken, jotNote } from './append-note-mutation';
import {
  amendErrand,
  errandsQuery,
  finishErrand,
  startErrand,
} from './errands';
import { befriend } from './friendship-mutations';
import {
  notesAllV2Query,
  notesAuthorizeThrowQuery,
  notesByFolderQuery,
  retouchNotes,
  setNoteArgsTight,
  setNoteStrictExists,
  setNoteUndeclaredFolderWrite,
  setNoteUniqueSlug,
  setNoteWrongTopic,
} from './hardening-fixtures';
import {
  createSpace,
  endSpace,
  joinSpace,
  leaveSpace,
  setSpaceNote,
} from './membership-mutations';
import {
  openSpaceSessionsQuery,
  spaceMembershipQuery,
} from './membership-query';
import {
  appendNote,
  deleteFolder,
  deleteNote,
  illegalHardDeleteNote,
  moveNote,
  pendingNote,
  requiresOnlineNote,
  serverRejectNote,
  setFolder,
  setNote,
  setNoteNoFanout,
  setNoteV2,
} from './mutations';
import { ensureProfileEmpty, setProfileUsername } from './profile-mutations';
import {
  foldersOnlyQuery,
  notesAllQuery,
  notesDeniedQuery,
  notesLargeAllQuery,
  notesLimitedQuery,
  notesOnlyQuery,
  notesOwnedQuery,
  ownProfileQuery,
} from './queries';
import { exampleResultQueries, folderNotes } from './result-queries';

export const exampleMutationRegistry = mutationRegistry([
  setFolder,
  deleteFolder,
  setNote,
  setNoteV2,
  setNoteNoFanout,
  appendNote,
  deleteNote,
  moveNote,
  illegalHardDeleteNote,
  serverRejectNote,
  requiresOnlineNote,
  pendingNote,
  createSpace,
  joinSpace,
  leaveSpace,
  endSpace,
  setSpaceNote,
  befriend,
  setProfileUsername,
  ensureProfileEmpty,
  setNoteArgsTight,
  setNoteUniqueSlug,
  setNoteUndeclaredFolderWrite,
  setNoteWrongTopic,
  setNoteStrictExists,
  retouchNotes,
  appendNoteToken,
  jotNote,
  startErrand,
  finishErrand,
  amendErrand,
]);

export const exampleQueryRegistry = queryRegistry([
  notesAllQuery,
  notesLargeAllQuery,
  notesAllV2Query,
  notesByFolderQuery,
  notesAuthorizeThrowQuery,
  notesDeniedQuery,
  notesLimitedQuery,
  notesOwnedQuery,
  notesOnlyQuery,
  foldersOnlyQuery,
  ownProfileQuery,
  spaceMembershipQuery,
  openSpaceSessionsQuery,
  folderNotes,
  errandsQuery,
  ...exampleResultQueries,
]);
