import { useTimers } from '@pkgs/clock-client-ts/solid';
import {
  type CompanionMood,
  SpeakingAvatar,
} from '@pkgs/ui-root-client-ts/speaking-avatar';
import type { JSX } from '@solidjs/web';
import { createSignal, For, onCleanup } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';

const ROTATING_LINES = [
  { mood: 'thinking', message: 'Where will the ball land after the bounce?' },
  { mood: 'curious', message: 'Can you join the blue pair along the edge?' },
  { mood: 'concerned', message: 'That wall will slow you down, too.' },
  { mood: 'delighted', message: 'Four in a row! You saw the diagonal.' },
] as const;

const MOODS = [
  'calm',
  'pleased',
  'delighted',
  'kind',
  'curious',
  'thinking',
  'surprised',
  'concerned',
  'alarmed',
] as const satisfies readonly CompanionMood[];

const MOOD_LINES: Readonly<Record<CompanionMood, string>> = {
  calm: 'Your move.',
  pleased: 'That crate is home.',
  delighted: 'You finished the whole pack!',
  kind: 'Give that path a little more room.',
  curious: 'Which card is winning this trick?',
  thinking: 'Which route costs the fewest turns?',
  surprised: 'Two words with one tile!',
  concerned: 'Watch the trail behind you.',
  alarmed: 'They are threatening checkmate.',
};

const ROTATE_INTERVAL_MS = 4500;

function RotatingMessage(): JSX.Element {
  const timers = useTimers();
  const [index, setIndex] = createSignal(0);
  const line = () => ROTATING_LINES[index()] ?? ROTATING_LINES[0];
  const id = timers.setInterval(() => {
    setIndex((i) => (i + 1) % ROTATING_LINES.length);
  }, ROTATE_INTERVAL_MS);
  onCleanup(() => timers.clearInterval(id));
  return (
    <SpeakingAvatar message={line().message} mood={line().mood} speak={false} />
  );
}

const DEMO_ENVELOPE = [
  0.15, 0.55, 0.82, 0.6, 0.25, 0.05, 0.72, 0.94, 0.45, 0.12, 0.66, 0.8, 0.2,
] as const;

function LiveSpeakingPreview(): JSX.Element {
  return (
    <SpeakingAvatar
      message="Strong move. You spotted the tactical pin."
      mood="pleased"
      speaker={() => ({
        isLoading: () => false,
        isSpeaking: () => true,
        durationMs: () => 2400,
        envelope: () => DEMO_ENVELOPE,
      })}
    />
  );
}

export default function SpeakingAvatarExample(): JSX.Element {
  return (
    <ExampleRoot gap="xl">
      <p class="text textCaption">{'Static message'}</p>
      <SpeakingAvatar
        message="Good to see you. Take your time with this one."
        speak={false}
      />

      <p class="text textCaption">{'Live speaking sync preview'}</p>
      <LiveSpeakingPreview />

      <p class="text textCaption">{'Companion reactions across games'}</p>
      <RotatingMessage />

      <p class="text textCaption">
        {'One fixed line (over a board): cut words open over what is below'}
      </p>
      <div class="box w-80">
        <SpeakingAvatar
          message="That move would leave your pawn on h5 hanging: it can be captured without a recapture."
          numberOfLines={1}
          fixedHeight
          speak={false}
        />
      </div>

      <p class="text textCaption">{'Every face'}</p>
      <For each={MOODS}>
        {(mood) => (
          <SpeakingAvatar
            message={MOOD_LINES[mood]}
            mood={mood}
            numberOfLines={1}
            speak={false}
          />
        )}
      </For>
      <SpeakingAvatar message="" bubbleResolving speak={false} />

      <p class="text textCaption">
        {'A standing remark: shown, not announced'}
      </p>
      <SpeakingAvatar
        message="Knights and bishops first."
        hushed
        speak={false}
      />

      <p class="text textCaption">{'Larger avatar'}</p>
      <SpeakingAvatar
        message="A larger portrait."
        avatarSize={96}
        speak={false}
      />
    </ExampleRoot>
  );
}
