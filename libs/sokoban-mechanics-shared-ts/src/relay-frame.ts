import * as z from 'zod';

const indexSchema = z.number().int().min(0).max(399);
export const frameSchema = z
  .object({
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
