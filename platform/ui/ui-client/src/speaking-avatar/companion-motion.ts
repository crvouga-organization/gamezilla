import { createSteadyEffect } from '@platform/clock-client/steady';
import { duration } from '@platform/ui-shared/motion';
import { createSignal } from 'solid-js';
import { useOptionalReducedMotion } from '../theme-context/index';
import {
  type CompanionMood,
  crownLightKeyframes,
  headSpeechKeyframes,
  mouthKeyframes,
  reactionKeyframes,
} from './speech-choreography';

export type CompanionFaceProps = {
  readonly size: number;
  readonly mood: CompanionMood;
  readonly speaking: boolean;
  readonly caption: string | null;
  readonly durationMs: number | null;
  readonly envelope: readonly number[] | null;
  readonly saying: string;
  readonly hushed: boolean;
};

type ActiveMotion = {
  readonly stop: () => void;
  readonly timeMs: () => number | null;
};

function animatePart(
  element: HTMLElement,
  frames: Keyframe[],
  length: number,
  seekMs?: number
): ActiveMotion {
  const motion = element.animate(frames, length);
  if (seekMs !== undefined && seekMs > 0 && seekMs < length) {
    motion.currentTime = seekMs;
  }
  void motion.finished.catch(() => undefined);
  return {
    stop: () => motion.cancel(),
    timeMs: () =>
      typeof motion.currentTime === 'number' &&
      Number.isFinite(motion.currentTime)
        ? motion.currentTime
        : null,
  };
}

function startSpeechParts(args: {
  readonly faceEl: HTMLElement | undefined;
  readonly mouthEl: HTMLElement;
  readonly crownEl: HTMLElement | undefined;
  readonly line: string;
  readonly length: number;
  readonly mood: CompanionMood;
  readonly envelope: readonly number[] | null;
  readonly seekMs: number | undefined;
}): { readonly mouthMotion: ActiveMotion; readonly stopAll: () => void } {
  const mouthMotion = animatePart(
    args.mouthEl,
    mouthKeyframes(args.line, args.length, args.mood, args.envelope),
    args.length,
    args.seekMs
  );
  const motions: ActiveMotion[] = [mouthMotion];
  if (args.faceEl)
    motions.push(
      animatePart(
        args.faceEl,
        headSpeechKeyframes(args.line, args.length, args.mood, args.envelope),
        args.length,
        args.seekMs
      )
    );
  if (args.crownEl)
    motions.push(
      animatePart(
        args.crownEl,
        crownLightKeyframes(args.line, args.length, args.envelope),
        args.length,
        args.seekMs
      )
    );
  return {
    mouthMotion,
    stopAll: () => {
      for (const motion of motions) motion.stop();
    },
  };
}

function useIdleReaction(args: {
  readonly props: CompanionFaceProps;
  readonly face: () => HTMLElement | undefined;
  readonly reduced: (() => boolean) | undefined;
  readonly hasTimedSpeech: () => boolean;
  readonly onNod: () => void;
}) {
  createSteadyEffect(
    () => ({
      element: args.face(),
      words: args.props.saying,
      mood: args.props.mood,
      hushed: args.props.hushed,
      reduced: args.reduced?.(),
      timed: args.hasTimedSpeech(),
    }),
    ({ element, words, hushed, reduced, mood, timed }, before) => {
      if (!element || !words || hushed || words === before?.words)
        return undefined;
      if (before?.words) args.onNod();
      if (reduced || timed) return undefined;
      const length =
        mood === 'delighted' ? duration.celebrate : duration.wobble;
      return animatePart(element, reactionKeyframes(mood), length).stop;
    }
  );
}

function useSpeechChoreography(args: {
  readonly props: CompanionFaceProps;
  readonly face: () => HTMLElement | undefined;
  readonly mouth: () => HTMLElement | undefined;
  readonly crown: () => HTMLElement | undefined;
  readonly reduced: (() => boolean) | undefined;
  readonly setChoreographed: (value: boolean) => void;
}) {
  let resume: { key: string; atMs: number } | null = null;
  createSteadyEffect(
    () => ({
      faceEl: args.reduced?.() ? undefined : args.face(),
      mouthEl: args.reduced?.() ? undefined : args.mouth(),
      crownEl: args.reduced?.() ? undefined : args.crown(),
      line: args.props.caption,
      length: args.props.durationMs,
      mood: args.props.mood,
      envelope: args.props.envelope,
    }),
    ({ faceEl, mouthEl, crownEl, line, length, mood, envelope }) => {
      if (
        !mouthEl ||
        !line ||
        !length ||
        !Number.isFinite(length) ||
        length <= 0
      ) {
        resume = null;
        args.setChoreographed(false);
        return undefined;
      }
      const key = `${line}\u0000${length}`;
      const seekMs = resume?.key === key ? resume.atMs : undefined;
      resume = null;
      args.setChoreographed(true);
      const { mouthMotion, stopAll } = startSpeechParts({
        faceEl,
        mouthEl,
        crownEl,
        line,
        length,
        mood,
        envelope,
        seekMs,
      });
      return () => {
        const atMs = mouthMotion.timeMs();
        if (atMs !== null) resume = { key, atMs };
        args.setChoreographed(false);
        stopAll();
      };
    }
  );
}

export function useCompanionMotion(props: CompanionFaceProps) {
  const [nods, setNods] = createSignal(0);
  const [choreographed, setChoreographed] = createSignal(false);
  const reduced = useOptionalReducedMotion();
  const [face, setFace] = createSignal<HTMLElement>();
  const [mouth, setMouth] = createSignal<HTMLElement>();
  const [crown, setCrown] = createSignal<HTMLElement>();

  const hasTimedSpeech = () =>
    Boolean(
      !reduced?.() &&
        props.caption &&
        props.durationMs &&
        Number.isFinite(props.durationMs) &&
        props.durationMs > 0
    );

  useIdleReaction({
    props,
    face,
    reduced,
    hasTimedSpeech,
    onNod: () => setNods((count) => count + 1),
  });
  useSpeechChoreography({
    props,
    face,
    mouth,
    crown,
    reduced,
    setChoreographed,
  });

  return { nods, reduced, choreographed, setFace, setMouth, setCrown };
}
