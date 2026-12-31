import { accessibleName } from '@platform/a11y-shared/accessible-name';
import type { FeedbackReportingWorld as World } from './report-world';

export const readScreenshotShowsBugReport = (world: World) =>
  world.app.phone.lastScreenshotShowsBugReport();

export const readScreenshotMarks = (world: World): string | null => {
  const marked = world.app.phone.lastScreenshotMarks();
  if (marked === undefined) throw new Error('No screenshot was taken');
  if (marked === null) return null;
  const things = [
    ...document.querySelectorAll<HTMLElement>('main button, main input'),
  ].filter((thing) => {
    const box = thing.getBoundingClientRect();
    return (
      box.x === marked.x &&
      box.y === marked.y &&
      box.width === marked.width &&
      box.height === marked.height
    );
  });
  const [thing, ...others] = things;
  return thing && others.length === 0 ? accessibleName(thing) : '';
};
