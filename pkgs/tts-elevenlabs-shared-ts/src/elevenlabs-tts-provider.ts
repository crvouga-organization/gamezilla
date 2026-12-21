import { Assert } from '@pkgs/assert-root-shared-ts/assert';
import type {
  TtsProvider,
  TtsSynthesizeInput,
  TtsSynthesizeOutput,
} from '@pkgs/tts-root-shared-ts/tts-provider';
import { TtsProviderError } from '@pkgs/tts-root-shared-ts/tts-provider';

const ELEVEN_LABS_BASE_URL = 'https://api.elevenlabs.io/v1';

const assert: Assert = Assert.validation();

type FetchFn = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type ElevenLabsTtsProviderOptions = {
  readonly apiKey: string;
  readonly fetch: FetchFn;
  readonly baseUrl?: string;
};

const OUTPUT_FORMATS = {
  mp3High: 'mp3_44100_192',
  mp3Standard: 'mp3_44100_128',
  wav: 'pcm_44100',
} as const;

function outputFormatsFor(
  format: TtsSynthesizeInput['format']
): readonly string[] {
  if (format === 'mp3')
    return [OUTPUT_FORMATS.mp3High, OUTPUT_FORMATS.mp3Standard];
  return [OUTPUT_FORMATS.wav];
}

function shouldFallbackFormat(status: number): boolean {
  return status === 400 || status === 403;
}

function contentTypeFor(format: TtsSynthesizeInput['format']): string {
  if (format === 'mp3') return 'audio/mpeg';
  return 'audio/wav';
}

export class ElevenLabsTtsProvider implements TtsProvider {
  readonly id = 'elevenlabs';
  private readonly apiKey: string;
  private readonly fetchFn: FetchFn;
  private readonly baseUrl: string;

  constructor(options: ElevenLabsTtsProviderOptions) {
    assert.nonEmptyString(
      options.apiKey.trim(),
      'ElevenLabsTtsProvider: apiKey must be non-empty'
    );
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetch;
    this.baseUrl = options.baseUrl ?? ELEVEN_LABS_BASE_URL;
  }

  private requestSynthesis(
    input: TtsSynthesizeInput,
    outputFormat: string
  ): Promise<Response> {
    const url = new URL(
      `${this.baseUrl}/text-to-speech/${encodeURIComponent(input.voice.voiceId)}`
    );
    url.searchParams.set('output_format', outputFormat);

    return this.fetchFn(url.toString(), {
      method: 'POST',
      headers: {
        'xi-api-key': this.apiKey,
        'Content-Type': 'application/json',
        Accept: contentTypeFor(input.format),
      },
      body: JSON.stringify({
        text: input.text,
        model_id: input.voice.model,
        voice_settings: {
          stability: input.voice.settings.stability,
          similarity_boost: input.voice.settings.similarityBoost,
          style: input.voice.settings.style,
          speed: input.voice.settings.speed,
          use_speaker_boost: input.voice.settings.speakerBoost,
        },
      }),
    });
  }

  private async requestWithFallback(
    input: TtsSynthesizeInput
  ): Promise<Response> {
    const formats = outputFormatsFor(input.format);
    let response: Response | undefined;
    for (let i = 0; i < formats.length; i++) {
      const outputFormat = formats[i];
      if (!outputFormat) continue;
      response = await this.requestSynthesis(input, outputFormat);
      if (response.ok) return response;
      const canRetry =
        i + 1 < formats.length && shouldFallbackFormat(response.status);
      if (!canRetry) break;
    }
    const status = response?.status ?? 500;
    const detail = response ? await response.text().catch(() => '') : '';
    throw new TtsProviderError(
      `ElevenLabs returned ${status}: ${detail.slice(0, 256)}`,
      this.id,
      status
    );
  }

  async synthesize(input: TtsSynthesizeInput): Promise<TtsSynthesizeOutput> {
    assert.equals(
      input.voice.provider,
      'eleven-labs',
      'ElevenLabsTtsProvider only handles eleven-labs voices',
      { received: input.voice.provider, voiceName: input.voice.name }
    );

    const response = await this.requestWithFallback(input);
    const buffer = await response.arrayBuffer();
    if (
      buffer.byteLength === 0 ||
      !response.headers.get('content-type')?.startsWith('audio/')
    )
      throw new TtsProviderError('Invalid audio response', this.id);
    assert.positiveInteger(
      buffer.byteLength,
      'ElevenLabs audio response byteLength must be a positive integer'
    );
    return {
      bytes: new Uint8Array(buffer, 0, buffer.byteLength),
      contentType: contentTypeFor(input.format),
    };
  }
}
