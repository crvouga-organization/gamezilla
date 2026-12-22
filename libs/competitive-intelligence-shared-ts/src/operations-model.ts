import * as z from 'zod';
import {
  dottedId,
  instant,
  rating,
  sentence,
  slug,
  visualHash,
} from './knowledge-primitives';

export const policySchema = z.strictObject({
  freshnessDays: z.strictObject({
    low: z.number().int().positive(),
    medium: z.number().int().positive(),
    high: z.number().int().positive(),
  }),
  priorityMultiplier: z.strictObject({
    leading: z.number().positive(),
    standard: z.number().positive(),
    minor: z.number().positive(),
  }),
  minimumStoreRatings: z.number().int().min(0),
  reviewStoreRatings: z.number().int().min(0),
  audience: z.strictObject({
    minimumStoreRatings: z.number().int().positive(),
    minimumAndroidDownloads: z.number().int().positive(),
    maximumSiteRank: z.number().int().positive(),
  }),
  minimumCompetitorsPerGame: z.number().int().min(0),
  minimumCompetitorsPerJourney: z.number().int().min(0),
  capture: z.strictObject({
    concurrentCompetitors: z.number().int().min(1).max(8),
    attempts: z.number().int().min(1).max(4),
    pauseMs: z.number().int().min(250),
    stepTimeoutMs: z.number().int().positive(),
    maxVisualDistance: z.number().int().min(0).max(64),
    minLandmarkOverlap: z.number().min(0).max(1),
  }),
  repository: z.strictObject({
    maxImageBytes: z.number().int().positive(),
    maxKnowledgeBytes: z.number().int().positive(),
    maxImagesBytes: z.number().int().positive(),
  }),
  issues: z.strictObject({
    minimumImpact: rating,
    minimumConfidence: rating,
    minimumEvidence: z.number().int().positive(),
    maximumOpen: z.number().int().positive(),
  }),
});

export const runSchema = z.strictObject({
  id: slug,
  startedAt: instant,
  finishedAt: instant,
  scope: sentence,
  units: z.array(
    z.strictObject({
      id: dottedId,
      status: z.enum(['done', 'failed', 'skipped']),
      attempts: z.number().int().min(0),
      detail: z.string().max(400),
    })
  ),
});

export const candidatesSchema = z.strictObject({
  candidates: z.array(
    z.strictObject({
      id: slug,
      name: z.string().min(1).max(120),
      url: z.url(),
      games: z.array(slug).min(1),
      ratings: z.number().int().min(0),
      average: z.number().min(0).max(5),
      source: z.enum(['app-store-search', 'web-search', 'referral']),
      firstSeen: instant,
      decision: z.enum(['undecided', 'registered', 'declined']),
      reason: sentence,
    })
  ),
});

export const changesSchema = z.strictObject({
  changes: z.array(
    z.strictObject({
      id: dottedId,
      competitor: slug,
      evidence: dottedId,
      detectedAt: instant,
      previousCapture: instant,
      visualDistance: z.number().int().min(0).max(64),
      landmarkOverlap: z.number().min(0).max(1),
      added: z.array(z.string()),
      removed: z.array(z.string()),
      dhash: visualHash,
      landmarks: z.array(z.string().max(120)).max(60),
      review: z.enum(['pending', 'meaningful', 'noise']),
      note: z.string().max(600),
    })
  ),
});

export type Policy = z.infer<typeof policySchema>;
export type Candidates = z.infer<typeof candidatesSchema>;
export type Changes = z.infer<typeof changesSchema>;
export type Run = z.infer<typeof runSchema>;
