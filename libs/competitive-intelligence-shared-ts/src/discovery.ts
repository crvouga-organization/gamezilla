import * as z from 'zod';
import type { Knowledge } from './knowledge-model';
import type { Candidates } from './operations-model';
import { byId, compareText } from './ordering';

const storeResponseSchema = z.object({
  results: z.array(
    z.object({
      trackName: z.string(),
      trackViewUrl: z.string(),
      sellerName: z.string().optional(),
      userRatingCount: z.number().optional(),
      averageUserRating: z.number().optional(),
      primaryGenreName: z.string().optional(),
    })
  ),
});

export type Candidate = Candidates['candidates'][number];

export function slugOf(name: string): string {
  return name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

export function parseStoreResults(
  body: unknown,
  game: string,
  seenAt: string
): Candidate[] {
  const parsed = storeResponseSchema.safeParse(body);
  if (!parsed.success) return [];
  return parsed.data.results.flatMap((entry): Candidate[] => {
    const id = slugOf(entry.trackName);
    if (id === '' || entry.primaryGenreName !== 'Games') return [];
    return [
      {
        id,
        name: entry.trackName.slice(0, 120),
        url: entry.trackViewUrl.split('?')[0] ?? '',
        games: [game],
        ratings: entry.userRatingCount ?? 0,
        average: Math.round((entry.averageUserRating ?? 0) * 10) / 10,
        source: 'app-store-search',
        firstSeen: seenAt,
        decision: 'undecided',
        reason: 'Found by a store search and not reviewed yet.',
      },
    ];
  });
}

export function mergeCandidates(
  known: readonly Candidate[],
  found: readonly Candidate[],
  minimumRatings: number
): Candidate[] {
  const merged = new Map(known.map((entry) => [entry.url, entry]));
  for (const entry of found) {
    const before = merged.get(entry.url);
    if (before === undefined) {
      if (entry.ratings >= minimumRatings) merged.set(entry.url, entry);
      continue;
    }
    const games = [...new Set([...before.games, ...entry.games])].sort();
    const grown = entry.ratings > before.ratings * 1.25;
    merged.set(entry.url, {
      ...before,
      games,
      ratings: grown ? entry.ratings : before.ratings,
      average: grown ? entry.average : before.average,
    });
  }
  return [...merged.values()].sort(
    (a, b) => byId(a, b) || compareText(a.url, b.url)
  );
}

export type GameLandscape = {
  readonly game: string;
  readonly studied: number;
  readonly registered: number;
  readonly undecided: readonly Candidate[];
};

export function landscape(knowledge: Knowledge): GameLandscape[] {
  return knowledge.taxonomy.games.map((game) => {
    const rivals = knowledge.competitors.filter((entry) =>
      entry.games.includes(game.id)
    );
    return {
      game: game.id,
      registered: rivals.length,
      studied: rivals.filter((entry) => entry.observations.length > 0).length,
      undecided: knowledge.candidates.candidates
        .filter(
          (entry) =>
            entry.decision === 'undecided' && entry.games.includes(game.id)
        )
        .sort((a, b) => b.ratings - a.ratings || byId(a, b)),
    };
  });
}
