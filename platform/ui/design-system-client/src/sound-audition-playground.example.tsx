import { BackIconButton } from '@platform/ui-client/back-icon-button';
import { Button } from '@platform/ui-client/button';
import { Checkbox } from '@platform/ui-client/checkbox';
import { CopyToClipboardField } from '@platform/ui-client/copy-to-clipboard-field';
import { MenuSection } from '@platform/ui-client/menu-section';
import { NumberStepper } from '@platform/ui-client/number-stepper';
import { PaginationControls } from '@platform/ui-client/pagination-controls';
import { RangeControl } from '@platform/ui-client/range-control';
import { SegmentedControl } from '@platform/ui-client/segmented-control';
import { Select } from '@platform/ui-client/select';
import { Switch } from '@platform/ui-client/switch';
import { Tabs } from '@platform/ui-client/tabs';
import { TextLink } from '@platform/ui-client/text-link';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { AuditionBlock } from './sound-audition-sections.example';

const NOOP_COPY = (): Promise<void> => Promise.resolve();

const SEGMENT_OPTIONS = [
  { key: 'tabletop', label: 'Tabletop' },
  { key: 'cards', label: 'Cards' },
  { key: 'naval', label: 'Naval' },
] as const;

const SELECT_OPTIONS = [
  { label: 'Classic Oak', value: 'oak' },
  { label: 'Crisp Resin', value: 'resin' },
  { label: 'Warm Felt', value: 'felt' },
] as const;

const TAB_ITEMS = [
  { value: 'overview', label: 'Overview' },
  { value: 'rules', label: 'Rules' },
  { value: 'history', label: 'History' },
] as const;

function ButtonsAndTogglesRows(): JSX.Element {
  const [switched, setSwitched] = createSignal(false);
  const [checked, setChecked] = createSignal(false);
  return (
    <>
      <AuditionBlock
        title="Buttons (Routine -> Primary -> Destructive)"
        caption="Audition real Button press hierarchy directly through the UI cue policy."
      >
        <Button
          size="sm"
          variant="ghost"
          title="Ghost"
          onClick={() => undefined}
        />
        <Button
          size="sm"
          variant="outline"
          title="Secondary"
          onClick={() => undefined}
        />
        <Button
          size="sm"
          variant="solid"
          intent="primary"
          title="Primary"
          onClick={() => undefined}
        />
        <Button
          size="sm"
          variant="solid"
          intent="danger"
          title="Delete"
          onClick={() => undefined}
        />
      </AuditionBlock>
      <AuditionBlock
        title="Directional Switch & Checkbox"
        caption="Toggle on/off and check on/off emit distinct rising vs settling tactile clicks."
      >
        <Switch
          value={switched()}
          onValueChange={setSwitched}
          aria-label="Live switch preview"
        />
        <Checkbox
          checked={checked()}
          onToggle={setChecked}
          label="Allow rematches"
        />
      </AuditionBlock>
    </>
  );
}

function SliderAndStepperRows(): JSX.Element {
  const [sliderValue, setSliderValue] = createSignal(50);
  const [stepperValue, setStepperValue] = createSignal(4);
  return (
    <>
      <AuditionBlock
        title="RangeControl slider"
        caption="Whisper ticks while scrubbing; gentle tactile settle click on release (never destructive)."
        badge={`${String(sliderValue())}%`}
      >
        <div class="box w-full">
          <RangeControl
            label="Preview slider"
            min={0}
            max={100}
            step={5}
            value={sliderValue()}
            onInput={setSliderValue}
          />
        </div>
      </AuditionBlock>
      <AuditionBlock
        title="NumberStepper"
        caption="Rising micro-detent on +, falling micro-detent on -."
      >
        <NumberStepper
          label="Board size"
          min={2}
          max={12}
          value={stepperValue()}
          onChange={setStepperValue}
        />
      </AuditionBlock>
    </>
  );
}

function TabsAndCopyRows(): JSX.Element {
  const [tab, setTab] = createSignal('overview');
  return (
    <>
      <AuditionBlock
        title="Tabs (Intentional Silence)"
        caption="Top-level and section tabs stay calm and silent without audio chatter."
      >
        <div class="box w-full">
          <Tabs
            aria-label="Preview tabs"
            items={TAB_ITEMS}
            value={tab()}
            onValueChange={setTab}
          />
        </div>
      </AuditionBlock>
      <AuditionBlock
        title="CopyToClipboardField"
        caption="Emits consistent ui.copy outcome confirmation whenever copied."
      >
        <div class="box w-full">
          <CopyToClipboardField
            value="https://example.invalid/space/demo"
            copy={NOOP_COPY}
            label="Invite link"
          />
        </div>
      </AuditionBlock>
    </>
  );
}

function NavigationAndSelectionRows(): JSX.Element {
  const [page, setPage] = createSignal(1);
  const [segment, setSegment] = createSignal<'tabletop' | 'cards' | 'naval'>(
    'tabletop'
  );
  const [material, setMaterial] = createSignal('oak');
  return (
    <>
      <AuditionBlock
        title="Symmetric Navigation (Back, Link & Pagination)"
        caption="Back and page-back match forward and page-forward at whisper volume."
      >
        <div class="box flex-row flex-wrap items-center gap-3 w-full">
          <BackIconButton onClick={() => undefined} label="Go back" />
          <TextLink href="#forward-preview" onPress={() => undefined}>
            Open details
          </TextLink>
        </div>
        <PaginationControls
          pageIndex={page()}
          pageCount={3}
          siblingCount={0}
          onPageChange={setPage}
        />
      </AuditionBlock>
      <AuditionBlock
        title="SegmentedControl & Select"
        caption="Consistent tactile selection clicks across segments and picker options; silent picker open."
      >
        <div class="box w-full gap-3">
          <SegmentedControl
            aria-label="Category preview"
            segments={SEGMENT_OPTIONS}
            selected={segment()}
            onSelect={setSegment}
          />
          <Select
            label="Board material"
            options={SELECT_OPTIONS}
            value={material()}
            onValueChange={setMaterial}
          />
        </div>
      </AuditionBlock>
      <TabsAndCopyRows />
    </>
  );
}

export function LiveComponentsSection(): JSX.Element {
  return (
    <MenuSection
      title="Live component playground"
      footer="Interact with real design-system components wired straight to the live semantic sound engine."
    >
      <ButtonsAndTogglesRows />
      <SliderAndStepperRows />
      <NavigationAndSelectionRows />
    </MenuSection>
  );
}
