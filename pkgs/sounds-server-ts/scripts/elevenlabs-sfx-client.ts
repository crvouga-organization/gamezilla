// @io-wall-ok network
const ENDPOINT = 'https://api.elevenlabs.io/v1/sound-generation';

export type ElevenLabsPrompt = {
  readonly prompt: string;
  readonly durationSeconds: number;
  readonly promptInfluence?: number;
};

export const ELEVENLABS_SFX_PROMPTS: Readonly<
  Record<string, ElevenLabsPrompt>
> = {
  'chess.checkmate': {
    prompt:
      'Heavy wooden chess piece placed decisively on solid oak board followed by a warm royal brass and bell chord in D major, crisp studio foley',
    durationSeconds: 1.2,
  },
  'chess.stalemate': {
    prompt:
      'Wooden chess piece tap followed by a gentle hollow open-fifth bell tone hanging softly in D major, subtle acoustic room',
    durationSeconds: 1.0,
  },
  'gameplay.sunk': {
    prompt:
      'Naval warship hit with deep muffled cannon detonation, creaking steel hull sinking underwater with rising bubbles and one solemn ship bell toll',
    durationSeconds: 1.4,
  },
  'gameplay.fleetReady': {
    prompt:
      'Crisp brass ship bell double ring followed by a bright uplifting naval chime chord in D major, clean game UI sound',
    durationSeconds: 0.75,
  },
  'gameplay.packCompleted': {
    prompt:
      'Triumphant warm marimba, celesta chimes, and soft brass celebration fanfare ascending in D major, joyful and refined puzzle pack complete stinger',
    durationSeconds: 2.2,
  },
  'gameplay.queenOfSpades': {
    prompt:
      'Crisp playing card slapped onto felt table followed by a playful ominous low brass and dark bell sting, studio card game sound',
    durationSeconds: 0.85,
  },
  'gameplay.clockTick': {
    prompt:
      'Single crisp mechanical analog chess clock tick, clean dry studio close-mic foley',
    durationSeconds: 0.5,
  },
  'gameplay.timerExpired': {
    prompt:
      'Mechanical chess clock flag drop with a resonant brass gong and soft descending tone, clear unmistakable game timer expired sound',
    durationSeconds: 1.1,
  },
};

export async function requestElevenLabsSfx(
  apiKey: string,
  spec: ElevenLabsPrompt
): Promise<Uint8Array> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: spec.prompt,
      duration_seconds: spec.durationSeconds,
      prompt_influence: spec.promptInfluence ?? 0.45,
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `ElevenLabs SFX returned ${String(response.status)}: ${detail.slice(0, 200)}`
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}
