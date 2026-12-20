import * as z from 'zod';

export const inputPoint = z.object({
  kind: z.enum([
    'press',
    'release',
    'tap',
    'move',
    'drag',
    'focus',
    'key',
    'wheel',
  ]),
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
  width: z.number().positive(),
  height: z.number().positive(),
});
const inputMark = inputPoint.extend({
  actor: z.string(),
  at: z.number().nonnegative(),
});
export type InputMark = z.infer<typeof inputMark>;
export const inputs = z.object({
  schema: z.literal(1),
  events: z.array(inputMark),
});
