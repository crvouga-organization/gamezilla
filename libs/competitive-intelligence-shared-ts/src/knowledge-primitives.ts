import * as z from 'zod';

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const slug = z.string().regex(SLUG);
export const dottedId = z.string().regex(/^[a-z0-9]+(?:[-.][a-z0-9]+)*$/);
export const instant = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}Z)?$/);
export const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const visualHash = z.string().regex(/^[0-9a-f]{16}$/);
export const sentence = z.string().trim().min(12).max(900);
export const label = z.string().trim().min(2).max(160);
export const sentences = z.array(sentence).max(12);
export const rating = z.number().int().min(1).max(5);
