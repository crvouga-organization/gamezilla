import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { PlayIcon } from '@pkgs/ui-root-client-ts/icons';
import { P } from '@pkgs/ui-root-client-ts/text';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { componentId } from '@pkgs/ui-root-shared-ts/component-id';
import { Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type GameReturnScope = 'application' | 'space' | 'matchmaking';
type Rival = {
  name: string;
  profile: JSX.Element;
  myTurn: boolean;
  game: string;
  clock:
    | { pace: 'daily'; lastMove: string | null; figures: string | null }
    | { pace: 'live'; timeControl: string };
};
type ReturnRequest = {
  scope: GameReturnScope;
  required: boolean;
  onReturn: () => void;
  testId?: string;
} & ({ kind: 'custom'; rival?: never } | { kind: 'matched'; rival?: Rival });

function useResumeMessage(props: ReturnRequest) {
  const { t } = useLingui();
  const title = () => {
    const rival = props.rival;
    if (rival)
      return rival.name ? t`${rival.game} with ${rival.name}` : rival.game;
    if (props.required)
      return props.kind === 'custom'
        ? t`Finish your game first`
        : t`Finish your matched game first`;
    return props.kind === 'custom'
      ? t`Your game is under way`
      : t`Your matched game is waiting for you`;
  };
  const turn = () => {
    const rival = props.rival;
    if (!rival) return '';
    if (rival.myTurn) return t`Your move`;
    return rival.name ? t`Waiting for ${rival.name}` : '';
  };
  const description = () => {
    const rival = props.rival;
    if (!rival) return '';
    const clock = rival.clock;
    return [
      clock.pace === 'daily' ? clock.figures : clock.timeControl,
      clock.pace === 'daily' &&
        clock.lastMove &&
        t`Last move: ${clock.lastMove}`,
      props.required && t`Finish your matched game first`,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return {
    title,
    turn,
    description,
    action: (compact = false) => {
      if (props.kind === 'custom') return t`Return to your game`;
      return compact && props.scope === 'matchmaking'
        ? t`Return to your match`
        : t`Return to your matched game`;
    },
  };
}

/** Resume the active game with the opponent, clock and available return action. */
export function ResumeGame(props: ReturnRequest): JSX.Element {
  const offer = () => resumeOffer(props);
  return (
    <Show when={props.scope === 'space'} fallback={offer()}>
      <Alerts scope="turn" lifetime="event">
        {offer()}
      </Alerts>
    </Show>
  );
}

function commandDataSet(
  testId: string | undefined
): ComponentDataSet | undefined {
  return testId === undefined ? undefined : { testid: `${testId}-go` };
}

function resumeOffer(props: ReturnRequest): JSX.Element {
  const words = useResumeMessage(props);
  const mode = useLayoutMode();
  const inline = (): boolean => props.scope !== 'application';
  const row = (): boolean => !inline() && mode() === 'wide';
  const command = (): JSX.Element => (
    <Button
      title={words.action(mode() === 'compact')}
      aria-label={words.action()}
      onClick={() => props.onReturn()}
      startIcon={<PlayIcon size="sm" />}
      intent="primary"
      variant="solid"
      size={row() ? 'sm' : inline() ? 'lg' : 'md'}
      fullWidth={!row()}
      dataSet={commandDataSet(props.testId)}
    />
  );
  return (
    <div
      class={[
        'box w-full self-stretch bg-surface border border-border gap-ui-md p-ui-md',
        {
          'flex-row items-center min-h-18': row(),
          'flex-col items-stretch': !row(),
          'rounded-card': inline() || mode() === 'wide',
          'rounded-none': !inline() && mode() !== 'wide',
        },
      ]}
      role="region"
      aria-label={words.title()}
      aria-live="polite"
      data-testid={props.testId}
      data-kind={props.kind}
      data-placement={inline() ? 'inline' : 'dock'}
      data-layout={mode()}
      data-component={componentId('ReturnToGame')}
    >
      <div class="box flex-row items-center gap-ui-md grow shrink min-w-0">
        {props.rival?.profile}
        <div class="box flex-col grow shrink min-w-0">
          <Show when={words.turn()}>
            {(turn) => <Badge size="sm" intent="neutral" label={turn()} />}
          </Show>
          <P variant="label" lines={2}>
            {words.title()}
          </P>
          <Show when={words.description()}>
            {(caption) => (
              <P variant="caption" tone="secondary">
                {caption()}
              </P>
            )}
          </Show>
        </div>
      </div>
      {command()}
    </div>
  );
}
