import { failureRecording } from '../../../storybook/recording';

export function boardContext(width: number) {
  const size = { width, height: width < 768 ? 844 : 1024 };
  return {
    viewport: size,
    video: { mode: 'on' as const, size },
    trace: failureRecording,
    hasTouch: true,
  };
}
