import {
  askedPublicQuestion,
  publicAnswerPath,
  publicQuestions,
} from '@platform/sync-engine-results-shared/public-answers';
import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { EdgeCache } from '@product/app-root-shared/server-env';
import type { ApiHonoEnv } from '@product/auth-shared/api-hono-env';
import type { AuthContext } from '@product/auth-shared/types';
import { Hono, type MiddlewareHandler } from 'hono';
import { requestWaitUntil } from './outlive-request';

type ApiMiddleware = MiddlewareHandler<ApiHonoEnv<AuthContext>>;

type PublicAnswersArgs = {
  readonly questions: readonly ReleasedQuestion[];
  readonly registry: QueryRegistry;
  readonly now: () => number;
  readonly edgeCache: EdgeCache | undefined;
  readonly database: ApiMiddleware;
};

const PUBLIC_ANSWER_KEPT_SECONDS = 5 * 60;

const ROUTE = '/answers';

export function createPublicAnswersApp(args: PublicAnswersArgs) {
  const questions = publicQuestions(args.questions);
  const { edgeCache, registry } = args;

  const answerNearby: ApiMiddleware = async (c, next) => {
    const question = askedPublicQuestion(questions, c.req.url);
    if (question === undefined) return c.notFound();
    if (edgeCache === undefined) return next();
    const place = new URL(publicAnswerPath(question), c.req.url).href;
    const held = await edgeCache.match(place);
    if (held !== undefined) return new Response(held.body, held);
    await next();
    if (!c.res.ok) return;
    const keeping = edgeCache.put(place, c.res.clone());
    const waitUntil = requestWaitUntil(c);
    if (waitUntil === undefined) await keeping;
    else waitUntil(keeping);
  };

  return new Hono<ApiHonoEnv<AuthContext>>()
    .use(ROUTE, answerNearby)
    .use(ROUTE, args.database)
    .get(ROUTE, async (c) => {
      const question = askedPublicQuestion(questions, c.req.url);
      if (question === undefined) return c.notFound();
      const answer = await answerForEveryone(
        {
          db: c.get('sqlClient'),
          registry,
          now: () => new Date(args.now()),
        },
        question
      );
      return c.json(answer, 200, {
        'Cache-Control': `public, max-age=${PUBLIC_ANSWER_KEPT_SECONDS}`,
      });
    });
}
