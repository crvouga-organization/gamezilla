import { Trans } from '@platform/lingui-solid-client/macro';
import type { MoveGrade } from '@platform/turn-game-shared/game-companion';
import {
  SpeakingAvatar,
  type SpeakingAvatarProps,
} from '@platform/ui-client/speaking-avatar';
import { P } from '@platform/ui-client/text';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { useCompanionTurn } from '@product/game-ui-client/game-session-layout';
import {
  MoveGradeMark,
  useMoveGradeLabel,
} from '@product/game-ui-client/move-strip';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './companion-line.module.css';

export type CompanionLineMove = {
  readonly label: string;
  readonly grade: MoveGrade;
  readonly score?: string | undefined;
};

export type CompanionLineProps = Pick<
  SpeakingAvatarProps,
  | 'prompt'
  | 'message'
  | 'contextKey'
  | 'speaker'
  | 'speak'
  | 'mood'
  | 'hushed'
  | 'numberOfLines'
  | 'fixedHeight'
> & {
  /** The move it talks about; its line keeps its room while there is none. */
  readonly move?: CompanionLineMove | null | undefined;
  /** The companion is still thinking. */
  readonly thinking?: boolean | undefined;
  /**
   * What it talks about: one move (default), whose line it holds, or the
   * whole game, which holds no move line and shows every word.
   */
  readonly about?: 'move' | 'game' | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

const PORTRAIT = 60;

const GRADE_MOODS: Readonly<Record<MoveGrade, SpeakingAvatarProps['mood']>> = {
  brilliant: 'delighted',
  great: 'delighted',
  best: 'pleased',
  excellent: 'pleased',
  good: 'calm',
  book: 'calm',
  forced: 'calm',
  inaccuracy: 'curious',
  mistake: 'concerned',
  miss: 'concerned',
  blunder: 'alarmed',
};

function CompanionLineHeader(props: {
  readonly move: CompanionLineMove;
}): JSX.Element {
  const label = useMoveGradeLabel();
  return (
    <>
      <MoveGradeMark grade={props.move.grade} />
      <P variant="label">
        <Trans>
          {props.move.label} · {label(props.move.grade)}
        </Trans>
      </P>
      <Show when={props.move.score}>
        {(score) => <span class={styles['score']}>{score()}</span>}
      </Show>
    </>
  );
}

/**
 * The companion beside a board: its portrait, what it says, and over that the
 * move it is talking about with how good it was. It keeps its height as its
 * words and move change (`fixedHeight`, the move's line always held), so the
 * board under it never moves.
 *
 * @example
 * ```tsx
 * <CompanionLine message="That wins the knight for free." move={{ label: 'Nxe5', grade: 'best', score: 'White winning' }} />
 * ```
 */
export function CompanionLine(props: CompanionLineProps): JSX.Element {
  const turn = useCompanionTurn();
  return (
    <div
      class={styles['line']}
      data-component="CompanionLine"
      data-companion-line
      aria-busy={turn() ? undefined : 'true'}
    >
      <Show when={turn()}>
        <SpeakingAvatar
          prompt={props.prompt}
          message={props.message}
          contextKey={props.contextKey}
          speaker={props.speaker}
          speak={props.speak}
          bubbleResolving={props.thinking}
          avatarSize={PORTRAIT}
          mood={
            props.mood ??
            (props.move ? GRADE_MOODS[props.move.grade] : undefined)
          }
          hushed={props.hushed}
          numberOfLines={props.numberOfLines ?? 3}
          fixedHeight={props.fixedHeight ?? props.about !== 'game'}
          dataSet={{ testid: 'companion-line', ...props.dataSet }}
          header={
            props.about === 'game' ? undefined : props.move ? (
              <div class={styles['header']}>
                <CompanionLineHeader move={props.move} />
              </div>
            ) : props.fixedHeight === false ? undefined : null
          }
        />
      </Show>
    </div>
  );
}
