import type { Manifest, StagedCapture } from '../src/exploration-manifest';
import type {
  Competitor,
  Decision,
  Evidence,
  Feature,
  Knowledge,
  Observation,
} from '../src/knowledge-model';

const SENTENCE = 'A sentence that is long enough to be valid.';

export function staged(over: Partial<StagedCapture> = {}): StagedCapture {
  return {
    id: 'rival.play.board',
    step: 'play.board',
    title: 'Board',
    screen: 'live-game',
    describes: 'The board fills the page with a clock on each side.',
    limitations: [],
    url: 'https://rival.example/play',
    capturedAt: '2026-01-10T10:00:00Z',
    actor: 'player',
    game: 'gomoku',
    platform: 'web-desktop',
    viewport: { width: 1280, height: 800 },
    landmarks: ['heading Play', 'button Resign', 'button Draw'],
    sha256: 'a'.repeat(64),
    dhash: '00000000000000ff',
    file: '/staged/board.webp',
    ...over,
  };
}

export function evidence(over: Partial<Evidence> = {}): Evidence {
  return {
    id: 'rival.play.board',
    title: 'Board',
    description: SENTENCE,
    url: 'https://rival.example/play',
    capturedAt: '2026-01-10',
    platform: 'web-desktop',
    viewport: null,
    auth: 'anonymous',
    role: 'player',
    screen: 'live-game',
    game: 'gomoku',
    method: 'browser-automation',
    manifestStep: 'play.board',
    landmarks: [],
    image: {
      path: 'docs/competitive-intelligence/images/rival-aaaaaaaaaaaaaaaa.webp',
      sha256: 'a'.repeat(64),
      dhash: '00000000000000ff',
    },
    limitations: [],
    ...over,
  };
}

export function observation(over: Partial<Observation> = {}): Observation {
  return {
    id: 'rival.hints.gomoku',
    feature: 'hints',
    game: 'gomoku',
    kind: 'fact',
    availability: 'available',
    statement: SENTENCE,
    quality: { rating: 4, reason: SENTENCE },
    verification: 'verified',
    evidence: ['rival.play.board'],
    observedAt: '2026-01-10',
    limitations: [],
    history: [],
    ...over,
  };
}

export function competitor(over: Partial<Competitor> = {}): Competitor {
  return {
    id: 'rival',
    name: 'Rival',
    url: 'https://rival.example/',
    summary: SENTENCE,
    category: 'game-platform',
    games: ['gomoku'],
    platforms: ['web'],
    priority: {
      relevance: 3,
      quality: 3,
      popularity: 3,
      innovation: 3,
      reason: SENTENCE,
    },
    audience: {
      storeRatings: 5000,
      androidDownloads: null,
      siteRank: null,
      exception: null,
      measuredAt: '2026-01-10',
    },
    access: {
      automation: 'allowed',
      note: SENTENCE,
    },
    strengths: [],
    weaknesses: [],
    evidence: [evidence()],
    observations: [observation()],
    flows: [],
    gaps: [],
    ...over,
  };
}

export function feature(over: Partial<Feature> = {}): Feature {
  return {
    id: 'hints',
    family: 'help',
    name: 'Hints',
    level: 'capability',
    definition: SENTENCE,
    games: 'all',
    volatility: 'medium',
    weight: 4,
    ...over,
  };
}

const POLICY: Knowledge['policy'] = {
  freshnessDays: { low: 180, medium: 90, high: 45 },
  priorityMultiplier: { leading: 0.5, standard: 1, minor: 2 },
  minimumStoreRatings: 1000,
  reviewStoreRatings: 50_000,
  audience: {
    minimumStoreRatings: 1000,
    minimumAndroidDownloads: 1000,
    maximumSiteRank: 1000,
  },
  minimumCompetitorsPerGame: 1,
  minimumCompetitorsPerJourney: 1,
  capture: {
    concurrentCompetitors: 2,
    attempts: 2,
    pauseMs: 250,
    stepTimeoutMs: 1000,
    maxVisualDistance: 10,
    minLandmarkOverlap: 0.6,
  },
  repository: {
    maxImageBytes: 100,
    maxKnowledgeBytes: 1000,
    maxImagesBytes: 1000,
  },
  issues: {
    minimumImpact: 4,
    minimumConfidence: 4,
    minimumEvidence: 1,
    maximumOpen: 2,
  },
};

const PROCEDURE: Knowledge['procedure'] = {
  purpose: SENTENCE,
  rules: [SENTENCE],
  steps: [SENTENCE],
  ratings: [1, 2, 3, 4, 5].map((rating) => ({ rating, meaning: SENTENCE })),
  kinds: {},
  verification: {
    verified: SENTENCE,
    documented: SENTENCE,
    reported: SENTENCE,
    conflicting: SENTENCE,
    inaccessible: SENTENCE,
  },
  availability: {
    available: SENTENCE,
    partial: SENTENCE,
    paid: SENTENCE,
    'account-required': SENTENCE,
    'not-offered': SENTENCE,
    'not-observed': SENTENCE,
  },
};

export function decision(over: Partial<Decision> = {}): Decision {
  return {
    feature: 'hints',
    game: 'gomoku',
    choice: 'fix',
    reason: SENTENCE,
    revisit: null,
    pullRequests: [],
    decidedAt: '2026-01-10',
    ...over,
  };
}

export function knowledge(over: Partial<Knowledge> = {}): Knowledge {
  return {
    taxonomy: {
      families: [{ id: 'help', name: 'Help', question: SENTENCE }],
      journeys: [{ id: 'first-game', name: 'First', objective: SENTENCE }],
      screens: [{ id: 'live-game', name: 'Live game' }],
      games: [
        {
          id: 'gomoku',
          name: 'Gomoku',
          catalogIds: ['gomoku'],
          searches: ['gomoku'],
        },
      ],
      features: [feature()],
    },
    policy: POLICY,
    procedure: PROCEDURE,
    competitors: [competitor()],
    ours: {
      auditedAt: '2026-01-10',
      revision: 'b'.repeat(40),
      capabilities: [
        {
          feature: 'hints',
          game: 'gomoku',
          status: 'absent',
          statement: SENTENCE,
          quality: null,
          proof: [],
          limitations: [],
        },
      ],
      evidence: [],
      flows: [],
    },
    opportunities: { opportunities: [] },
    decisions: { decisions: [decision()] },
    candidates: { candidates: [] },
    changes: { changes: [] },
    runs: [],
    ...over,
  };
}

export function manifest(id: string, journeys: readonly string[]): Manifest {
  return {
    competitor: id,
    mask: [],
    journeys: journeys.map((journey) => ({
      id: journey,
      title: 'A journey',
      game: 'gomoku',
      features: ['hints'],
      viewport: 'desktop',
      actors: ['player'],
      steps: [
        { do: 'goto', url: `https://${id}.example/` },
        {
          do: 'capture',
          id: 'board',
          title: 'Board',
          screen: 'live-game',
          describes: 'The board fills the page with a clock.',
        },
      ],
    })),
  };
}

export function opportunity(
  over: Partial<Knowledge['opportunities']['opportunities'][number]> = {}
): Knowledge['opportunities']['opportunities'][number] {
  return {
    id: 'add-hints',
    title: 'Add hints',
    kind: 'close-gap',
    problem: SENTENCE,
    principle: SENTENCE,
    recommendation: SENTENCE,
    avoid: SENTENCE,
    features: ['hints'],
    games: 'all',
    evidence: ['rival.hints.gomoku'],
    impact: 5,
    confidence: 4,
    effort: 2,
    status: 'proposed',
    assumptions: [],
    ...over,
  };
}
