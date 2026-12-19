import * as z from 'zod';

const indexSchema = z.number().int().min(0).max(399);
export const frameSchema = z
  .object({
    portals: z
      .array(z.enum(['0', '9']))
      .max(2)
      .optional(),
    turn: z.union([z.literal(0), z.literal(1)]).optional(),
    rooms: z.array(indexSchema).max(2).optional(),
    bots: z.tuple([indexSchema, indexSchema]),
    boxes: z.array(indexSchema).max(400),
    used: z.array(indexSchema).max(400),
    keys: z.number().int().min(0),
    moves: z.number().int().min(0),
    pushes: z.number().int().min(0),
  })
  .strict();
export type Frame = z.infer<typeof frameSchema>;
