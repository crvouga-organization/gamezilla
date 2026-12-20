import { createScrollTarget } from '@pkgs/ui-root-client-ts/scroll';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { onSettled, Show } from 'solid-js';

/** One turn keeps the playing surface, alternate input and live instructions in order. */
export function QuoridorTurn(props: {
  readonly mode: 'classic' | 'four' | 'hill';
  readonly training: JSX.Element;
  readonly board: JSX.Element;
  readonly commands: JSX.Element;
  readonly guidance: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical gap="xs" dataSet={{ 'quoridor-mode': props.mode }}>
      <StackVertical dataSet={{ 'quoridor-routes': '' }}>
        {props.training}
      </StackVertical>
      {props.board}
      {props.commands}
      <StackVertical dataSet={{ 'quoridor-notes': '', 'board-guidance': '' }}>
        {props.guidance}
      </StackVertical>
    </StackVertical>
  );
}

type Interaction = { readonly children: JSX.Element } & (
  | { readonly task: 'access' }
  | { readonly task: 'turn' }
  | { readonly task: 'notice'; readonly edge: 'top' | 'bottom' }
  | { readonly task: 'target' }
  | { readonly task: 'choices'; readonly testId: string }
  | { readonly task: 'wall'; readonly input: 'coordinate' | 'board' }
);

/** The selected input determines when the pending wall decision must be revealed. */
export function QuoridorInteraction(props: Interaction): JSX.Element {
  return (
    <Show
      when={props.task === 'wall' && props}
      fallback={
        <StackHorizontal
          dataSet={availability(props)}
          align={props.task === 'access' ? undefined : 'center'}
          justify={
            props.task === 'turn' || props.task === 'notice'
              ? 'center'
              : undefined
          }
          gap={props.task === 'access' ? undefined : 'xs'}
          wrap={props.task === 'choices'}
          testId={props.task === 'choices' ? props.testId : undefined}
        >
          {props.children}
        </StackHorizontal>
      }
    >
      {(wall) => <WallDecision wall={wall()}>{props.children}</WallDecision>}
    </Show>
  );
}

function availability(props: Interaction): Record<string, string> | undefined {
  if (props.task === 'access') return { 'quoridor-access': '' };
  if (props.task === 'turn') return { 'quoridor-turn': '' };
  if (props.task === 'notice')
    return { 'quoridor-notice': '', 'quoridor-edge': props.edge };
  if (props.task === 'target')
    return { 'quoridor-coordinates': 'true', 'board-input': '' };
  if (props.task === 'choices') return { 'quoridor-tools': 'true' };
  return undefined;
}

function WallDecision(props: {
  readonly wall: Extract<Interaction, { task: 'wall' }>;
  readonly children: JSX.Element;
}) {
  const reveal = createScrollTarget();
  onSettled(() => {
    if (props.wall.input === 'coordinate')
      reveal.scrollIntoView({
        behavior: 'instant',
        block: 'nearest',
        scope: 'scroller',
      });
  });
  return (
    <StackHorizontal
      align="center"
      justify="end"
      gap="xs"
      scrollTarget={reveal.target}
      dataSet={{
        component: 'QuoridorWallConfirmation',
        'quoridor-confirmation': 'true',
      }}
    >
      {props.children}
    </StackHorizontal>
  );
}
