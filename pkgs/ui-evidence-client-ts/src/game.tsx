import type { JSX } from '@solidjs/web';

/** Exercise a practice position with the requested companion and control rights. */
export function PracticeSession(props: {
  readonly position: string;
  readonly readOnly: boolean;
  readonly guided: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div
      data-testid="mock-board"
      data-position={props.position}
      data-readonly={String(props.readOnly)}
      data-guide={String(props.guided)}
    >
      {props.children}
    </div>
  );
}

/** Exercise a counting turn and report when the result should be recorded. */
export function CountingMatch(props: {
  readonly record: () => void;
}): JSX.Element {
  return (
    <div
      data-testid="multiplayer-game"
      data-game-id="friday-counting"
      data-fen="count:0"
      data-shown-position="count:0"
      data-outcome="ongoing"
      data-can-move="true"
    >
      <div data-testid="multiplayer-seat-near" data-side="black">
        <span data-testid="multiplayer-colour">Second side</span>
      </div>
      <div data-testid="multiplayer-board">
        <input
          aria-label="Count"
          class="min-h-11"
          type="range"
          min="0"
          max="1"
          step="0.1"
          data-testid="multiplayer-board-black-control"
          onInput={() => props.record()}
        />
      </div>
    </div>
  );
}
