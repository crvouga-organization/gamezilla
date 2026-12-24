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
