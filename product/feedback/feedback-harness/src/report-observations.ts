import { screen } from './example-person-screen';
import type { FeedbackReportingWorld as World } from './report-world';

export const readOpenBugReports = (_world: World) => screen.openBugReports();
export const readDescription = (_world: World) => screen.description();
export const readScreenshots = (_world: World) => screen.screenshots();
export const readAttachments = (_world: World) => screen.attachments();
export const readShowsWhereToDrop = (_world: World) =>
  screen.showsWhereToDrop();
export const readHeardAttachments = (_world: World) =>
  screen.heardAttachments();
export const readNotice = (_world: World) => screen.notice();
export const readToldAboutDebugInfo = (_world: World) =>
  screen.toldAboutDebugInfo();
export const readDraft = async (world: World) => {
  const draft = await world.app.draft();
  const kept = {
    described: draft.description !== '',
    screenshots: draft.screenshots.length,
    attachments: draft.attachments.length,
  };
  return kept.described || kept.screenshots > 0 || kept.attachments > 0
    ? kept
    : null;
};
export const readDescriptionFull = (_world: World) =>
  screen.toldDescriptionIsFull();
