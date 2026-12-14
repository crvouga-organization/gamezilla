import type { JSX } from '@solidjs/web';

type ParticipantColorRingProps = {
  color: string;
  children: JSX.Element;
  size: number;
};

/** Associate a participant portrait with their assigned game color. */
export function ParticipantColorRing(props: ParticipantColorRingProps) {
  return (
    <div
      class="box items-center justify-center overflow-hidden"
      style={{
        width: `${props.size}px`,
        height: `${props.size}px`,
        'border-radius': `${props.size / 2}px`,

        'border-color': props.color,
        'border-width': '2px',
      }}
      data-component="ParticipantColorRing"
    >
      {props.children}
    </div>
  );
}
