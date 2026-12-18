import { BackIconButton } from '@pkgs/ui-root-client-ts/back-icon-button';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { Checkbox } from '@pkgs/ui-root-client-ts/checkbox';
import { CopyToClipboardField } from '@pkgs/ui-root-client-ts/copy-to-clipboard-field';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { NumberStepper } from '@pkgs/ui-root-client-ts/number-stepper';
import { PaginationControls } from '@pkgs/ui-root-client-ts/pagination-controls';
import { RangeControl } from '@pkgs/ui-root-client-ts/range-control';
import { SegmentedControl } from '@pkgs/ui-root-client-ts/segmented-control';
import { Select } from '@pkgs/ui-root-client-ts/select';
import { Switch } from '@pkgs/ui-root-client-ts/switch';
import { Tabs } from '@pkgs/ui-root-client-ts/tabs';
import { TextLink } from '@pkgs/ui-root-client-ts/text-link';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

const NOOP_COPY = (): Promise<void> => Promise.resolve();

function ButtonAndToggleRows(): JSX.Element {
  const [toggleOn, setToggleOn] = createSignal(false);
  const [checked, setChecked] = createSignal(false);
  return (
    <>
      <MenuRow
        title="Buttons across intent tiers"
        caption="Ghost & Neutral (tactile) < Primary & Danger (action) · Locked (amber warning)"
        trailing={
          <div class="flex flex-wrap gap-2">
            <Button
              size="sm"
              intent="neutral"
              variant="ghost"
              title="Ghost"
              onClick={() => undefined}
            />
            <Button
              size="sm"
              intent="neutral"
              title="Secondary"
              onClick={() => undefined}
            />
            <Button
              size="sm"
              intent="primary"
              title="Primary"
              onClick={() => undefined}
            />
            <Button
              size="sm"
              intent="danger"
              title="Delete"
              onClick={() => undefined}
            />
            <Button size="sm" locked title="Locked" onClick={() => undefined} />
          </div>
        }
      />
      <MenuRow
        title="Directional Switch & Checkbox"
        caption="Toggle On / Check On ascends crisply; Toggle Off / Check Off settles softly."
        trailing={
          <div class="flex items-center gap-4">
            <Switch
              value={toggleOn()}
              onValueChange={setToggleOn}
              aria-label="Demo switch"
            />
            <Checkbox
              checked={checked()}
              onToggle={setChecked}
              label="Demo checkbox"
            />
          </div>
        }
      />
    </>
  );
}

function SliderAndNavigationRows(): JSX.Element {
  const [sliderVal, setSliderVal] = createSignal(50);
  const [stepVal, setStepVal] = createSignal(3);
  const [pageIndex, setPageIndex] = createSignal(1);
  return (
    <>
      <MenuRow
        title="Slider & Stepper"
        caption="Slider ticks softly while scrubbing and settles gently on release. Stepper rises and falls."
        trailing={
          <div class="flex flex-wrap items-center gap-4">
            <div class="w-36">
              <RangeControl
                label="Demo slider"
                min={0}
                max={100}
                step={10}
                value={sliderVal()}
                valueText={`${String(sliderVal())}%`}
                onInput={setSliderVal}
              />
            </div>
            <NumberStepper
              label="Demo stepper"
              value={stepVal()}
              min={1}
              max={10}
              onChange={setStepVal}
            />
          </div>
        }
      />
      <MenuRow
        title="Symmetric Navigation & Pagination"
        caption="Back and Forward stay whisper-quiet and balanced in both directions."
        trailing={
          <div class="flex flex-wrap items-center gap-3">
            <BackIconButton onClick={() => undefined} />
            <TextLink href="#demo" onPress={() => undefined}>
              Open details
            </TextLink>
            <PaginationControls
              pageIndex={pageIndex()}
              pageCount={5}
              onPageChange={setPageIndex}
            />
          </div>
        }
      />
    </>
  );
}

function SelectionRow(): JSX.Element {
  const [segment, setSegment] = createSignal('daily');
  const [selectedTheme, setSelectedTheme] = createSignal('oak');
  return (
    <MenuRow
      title="Selections & Silent Tabs"
      caption="SegmentedControl and Select share the unified tactile pick voice; Tabs stay silent."
      trailing={
        <div class="flex flex-wrap items-center gap-3">
          <SegmentedControl
            aria-label="Demo mode"
            selected={segment()}
            onSelect={setSegment}
            segments={[
              { key: 'daily', label: 'Daily' },
              { key: 'rated', label: 'Rated' },
              { key: 'casual', label: 'Casual' },
            ]}
          />
          <Select
            label="Board material"
            value={selectedTheme()}
            onValueChange={setSelectedTheme}
            options={[
              { value: 'oak', label: 'Warm Oak' },
              { value: 'resin', label: 'Crisp Resin' },
              { value: 'felt', label: 'Tabletop Felt' },
            ]}
          />
          <Tabs
            aria-label="Demo silent tabs"
            items={[
              { value: 'board', label: 'Board' },
              { value: 'moves', label: 'Moves' },
            ]}
          >
            {() => null}
          </Tabs>
        </div>
      }
    />
  );
}

function OutcomeRow(): JSX.Element {
  const cue = useUiCue();
  return (
    <MenuRow
      title="Copy & Outcome Valence"
      caption="Consistent copy cue, positive success, grounded destructive close, warning, error, and connectivity."
      trailing={
        <div class="flex flex-wrap items-center gap-2">
          <CopyToClipboardField
            label="Invite link"
            value="https://gamezilla.example/space/abc"
            copy={NOOP_COPY}
          />
          <Button
            cue="none"
            size="sm"
            title="Success"
            onClick={() => cue('success')}
          />
          <Button
            cue="none"
            size="sm"
            title="Destructive Done"
            onClick={() => cue('delete')}
          />
          <Button
            cue="none"
            size="sm"
            title="Warning"
            onClick={() => cue('warning')}
          />
          <Button
            cue="none"
            size="sm"
            title="Error"
            onClick={() => cue('error')}
          />
          <Button
            cue="none"
            size="sm"
            title="Offline"
            onClick={() => cue('connection-lost')}
          />
          <Button
            cue="none"
            size="sm"
            title="Reconnected"
            onClick={() => cue('connection-restored')}
          />
        </div>
      }
    />
  );
}

export function LiveComponentsSection(): JSX.Element {
  return (
    <MenuSection
      title="Live Design System Components Playground"
      description="Real UI components wired directly to the Semantic Sound Engine — click, toggle, scrub, and step to verify balance."
    >
      <ButtonAndToggleRows />
      <SliderAndNavigationRows />
      <SelectionRow />
      <OutcomeRow />
    </MenuSection>
  );
}
