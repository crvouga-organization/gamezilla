import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { screenCapture } from '@platform/ui-semantic-client/testing/examples';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type {
  BugReportAnnotation,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import {
  ElementPickerOverlay,
  ScreenshotAnnotator,
} from '@product/ui-shell-client/evidence-draft';
import { createSignal, Show } from 'solid-js';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { autoScreenshot, sampleAnnotations } from './bug-report-form.example';
import { BugReportSurfaceView } from './bug-report-surface';
import type { BugReportState } from './controller';

function AppBackdrop() {
  return (
    <Region purpose="recovery" dataSet={{ screen: 'chess-lobby' }}>
      <Empty
        scope="page"
        title="Blitz chess"
        body="Three minutes per player. No increment."
      />
      <Section purpose="connection" testId="demo-lobby-controls">
        <Narrative purpose="body" testId="demo-lobby-title">
          Choose how to play
        </Narrative>
        <Action
          purpose="primary"
          scope="step"
          label="Start 3:00 match"
          run={() => undefined}
          dataSet={{ testid: 'demo-start-match' }}
        />
        <Action
          scope="item"
          purpose="alternative"
          label="Invite friend"
          run={() => undefined}
          dataSet={{ testid: 'demo-invite-friend' }}
        />
      </Section>
    </Region>
  );
}

export const withAppBehind = createJSXDecorator((Story) => (
  <>
    <AppBackdrop />
    <Story />
  </>
));

function fileToDataUrl(file: ScreenshotFile): string {
  const binary = Array.from(file.bytes, (byte) =>
    String.fromCharCode(byte)
  ).join('');
  return `data:${file.contentType};base64,${btoa(binary)}`;
}

function pinNotesText(pins: readonly BugReportAnnotation[]): string {
  return pins
    .flatMap((pin) => (pin.note ? [`#${pin.index}: ${pin.note}`] : []))
    .join('\n');
}

function useStudioState(props: {
  readonly initialPicking?: boolean;
  readonly initialAnnotating?: boolean;
  readonly initialPinned?: boolean;
}) {
  const [open, setOpen] = createSignal(true);
  const [picking, setPicking] = createSignal(props.initialPicking ?? false);
  const [annotatingId, setAnnotatingId] = createSignal<string | null>(
    props.initialAnnotating ? 'auto' : null
  );
  const [category, setCategory] = createSignal<FeedbackCategory | null>(
    props.initialPinned ? 'ui' : null
  );
  const [description, setDescription] = createSignal(
    props.initialPinned
      ? '#1: Clipped behind safe-area bar on iPhone\n#2: Label wraps awkwardly at narrow widths'
      : ''
  );
  const [annotations, setAnnotations] = createSignal<
    readonly BugReportAnnotation[]
  >(props.initialPinned ? sampleAnnotations : []);
  const [screenshots, setScreenshots] =
    createSignal<BugReportState['screenshots']>(autoScreenshot);
  const [phase, setPhase] = createSignal<BugReportState['phase']>('draft');
  return {
    open,
    setOpen,
    picking,
    setPicking,
    annotatingId,
    setAnnotatingId,
    category,
    setCategory,
    description,
    setDescription,
    annotations,
    setAnnotations,
    screenshots,
    setScreenshots,
    phase,
    setPhase,
  };
}

function StudioOverlays(props: {
  readonly studio: ReturnType<typeof useStudioState>;
}) {
  const annotatingShot = () => {
    const id = props.studio.annotatingId();
    if (!id) return null;
    const found = props.studio.screenshots().find((shot) => shot.id === id);
    return found?.url ? { id: found.id, url: found.url } : null;
  };
  return (
    <>
      <Show when={props.studio.picking()}>
        <ElementPickerOverlay
          initialAnnotations={props.studio.annotations()}
          onConfirm={(pins) => {
            props.studio.setAnnotations(pins);
            const notes = pinNotesText(pins);
            if (props.studio.description().trim() === '' && notes) {
              props.studio.setDescription(notes);
            }
            props.studio.setPicking(false);
          }}
          onCancel={() => props.studio.setPicking(false)}
        />
      </Show>
      <Show when={annotatingShot()}>
        {(shot) => (
          <ScreenshotAnnotator
            imageUrl={shot().url}
            onSave={(file) => {
              const url = fileToDataUrl(file);
              props.studio.setScreenshots((prev) =>
                prev.map((item) =>
                  item.id === shot().id
                    ? { ...item, url, annotated: true }
                    : item
                )
              );
              props.studio.setAnnotatingId(null);
            }}
            onCancel={() => props.studio.setAnnotatingId(null)}
          />
        )}
      </Show>
    </>
  );
}

const CAPTURE_NAMES = ['Board', 'Lobby', 'Settings', 'Profile'] as const;

function appendCapture(
  prev: BugReportState['screenshots']
): BugReportState['screenshots'] {
  const name = CAPTURE_NAMES[prev.length];
  if (!name) return prev;
  return [
    ...prev,
    {
      id: `snap-${prev.length + 1}`,
      url: screenCapture(name),
    },
  ];
}

export function InteractiveFeedbackStudio(props: {
  readonly initialPicking?: boolean;
  readonly initialAnnotating?: boolean;
  readonly initialPinned?: boolean;
}) {
  const studio = useStudioState(props);
  return (
    <>
      <BugReportSurfaceView
        visible={
          studio.open() && !studio.picking() && studio.annotatingId() === null
        }
        description={studio.description()}
        category={studio.category()}
        annotations={studio.annotations()}
        screenshots={studio.screenshots()}
        attachments={[]}
        adding={0}
        phase={studio.phase()}
        notice={studio.phase() === 'done' ? 'sent' : null}
        waiting={0}
        onDescribe={studio.setDescription}
        onSelectCategory={studio.setCategory}
        onPickElements={() => studio.setPicking(true)}
        onRemoveAnnotation={(index) =>
          studio.setAnnotations((prev) =>
            prev
              .filter((pin) => pin.index !== index)
              .map((pin, idx) => ({ ...pin, index: idx + 1 }))
          )
        }
        onCaptureScreen={() => studio.setScreenshots(appendCapture)}
        onAnnotateScreenshot={(id) => studio.setAnnotatingId(id)}
        onAddFiles={() => undefined}
        onRemoveScreenshot={(id) =>
          studio.setScreenshots((prev) => prev.filter((shot) => shot.id !== id))
        }
        onRemoveAttachment={() => undefined}
        onSend={() => studio.setPhase('done')}
        onDiscard={() => {
          studio.setDescription('');
          studio.setCategory(null);
          studio.setAnnotations([]);
          studio.setOpen(false);
        }}
        onClose={() => studio.setOpen(false)}
      />
      <StudioOverlays studio={studio} />
    </>
  );
}
