import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import type { GameLesson } from './lesson';

type LessonsProps = {
  readonly children: (lesson: GameLesson) => JSX.Element;
};

export type GameCourse = {
  readonly lessonIds: readonly string[];
  readonly load: () => Promise<GameLesson>;
  readonly peek: () => GameLesson | undefined;
  readonly Lessons: (props: LessonsProps) => JSX.Element;
};

export function defineCourse(
  lessonIds: readonly [string, string, ...string[]],
  download: () => Promise<GameLesson>
): GameCourse {
  const lesson = deferredModule(async () => {
    const downloaded = await download();
    const ids = downloaded.map((step) => step.id);
    assert.ok(
      ids.join() === lessonIds.join(),
      'a course lists the ids of its lessons in order',
      { listed: lessonIds, downloaded: ids }
    );
    return downloaded;
  });
  const Lessons = deferredComponent(async () => {
    const opened = await lesson.load();
    return {
      Lessons: (props: LessonsProps) => <>{props.children(opened)}</>,
    };
  }, 'Lessons');
  return {
    lessonIds,
    load: async () => {
      await Lessons.preload();
      return lesson.load();
    },
    peek: lesson.peek,
    Lessons,
  };
}
