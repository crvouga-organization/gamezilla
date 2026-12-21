import type { JSX } from '@solidjs/web';

export type CellGridTone = 'open' | 'occupied' | 'quiet' | 'alert' | 'critical';
export type CellGridEmphasis =
  | 'none'
  | 'recent'
  | 'pending'
  | 'preview'
  | 'refused';
export type CellGridEdge = 'top' | 'right' | 'bottom' | 'left';
export type CellGridGoalDirection =
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'center';

export type CellGridCell = {
  readonly id: string;
  readonly arrivingShot?: boolean | undefined;
  readonly powerDrop?: boolean | undefined;
  readonly goal?: boolean | undefined;
  readonly goalDirection?: CellGridGoalDirection | undefined;
  readonly art?: () => JSX.Element;
  readonly glyph: string;
  readonly label: string;
  readonly tone: CellGridTone;
  readonly emphasis?: CellGridEmphasis | undefined;
  readonly outlined?: boolean | undefined;
  readonly enabled: boolean;
  readonly edges?: readonly CellGridEdge[] | undefined;
  readonly previewEdges?: readonly CellGridEdge[] | undefined;
  readonly wall?: 'h' | 'v' | undefined;
  readonly previewWall?: 'h' | 'v' | undefined;
  readonly identity?: 'one' | 'two' | 'three' | 'four' | undefined;
};
