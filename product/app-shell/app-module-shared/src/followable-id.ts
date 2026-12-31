import { isValidTopic } from '@platform/pubsub-shared/topic';
import * as z from 'zod';
import { userTopic } from './sync';

export const followableId = z
  .string()
  .min(1)
  .refine(
    (id) => isValidTopic(userTopic(id)),
    'not an id that can be followed'
  );
