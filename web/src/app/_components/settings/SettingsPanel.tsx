'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { canFullscreen, canVibrate, useFingersOnly, useFullscreen, useTouchScreen } from '@/lib/device';
import { Button, cx, IconCamera, IconCue, IconMic, IconSun, IconVolume, Kbd, SegmentedControl, Select, Slider, Toggle } from '@/ui';
import { KeyBindings } from './KeyBindings';
import { VoiceTab } from './VoiceTab';
import {
  useSettings,
  type AimGuide,
  type Quality,
  type SettingsSection,
  type ShadowQuality,
  type TextSize,
} from '@/lib/settings';
import type { Theme } from '@/lib/theme';
import styles from './settings.module.css';

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

function ResetRow({ section, label }: { section: SettingsSection; label: string }) {
  const resetSection = useSettings((s) => s.resetSection);
  return (
    <div className={styles.footer}>
      <Button variant="ghost" size="sm" onClick={() => resetSection(section)}>
        {label}
      </Button>
    </div>
  );
}

function SoundTab() {
  const s = useSettings();
  const off = s.muted;
  return (
    <div className={styles.tab}>
      <Group title="Volume">
        <Toggle label="Mute all sound" checked={s.muted} onChange={(muted) => s.update({ muted })} alignEnd />
        <Slider
          label="Master volume"
          min={0}
          max={1}
          step={0.05}
          value={s.volume}
          onChange={(volume) => s.update({ volume })}
          showValue
          formatValue={pct}
          disabled={off}
        />
        <Slider
          label="Ball clicks"
          hint="Balls striking each other."
          min={0}
          max={1}
          step={0.05}
          value={s.ballVolume}
          onChange={(ballVolume) => s.update({ ballVolume })}
          showValue
          formatValue={pct}
          disabled={off}
        />
        <Slider
          label="Table sounds"
          hint="Cue strikes, cushions, pockets and things you throw."
          min={0}
          max={1}
          step={0.05}
          value={s.tableVolume}
          onChange={(tableVolume) => s.update({ tableVolume })}
          showValue
          formatValue={pct}
          disabled={off}
        />
        <Slider
          label="Music"
          hint="The jukebox in the corner."
          min={0}
          max={1}
          step={0.05}
          value={s.musicVolume}
          onChange={(musicVolume) => s.update({ musicVolume })}
          showValue
          formatValue={pct}
          disabled={off}
        />
      </Group>
      <Group title="Behavior">
        <Toggle
          label="Mute when in the background"
          description="Silence the game while you're in another tab or window."
          checked={s.muteInBackground}
          onChange={(muteInBackground) => s.update({ muteInBackground })}
          alignEnd
        />
      </Group>
      <ResetRow section="sound" label="Reset sound settings" />
    </div>
  );
}

const AIM_GUIDE: { value: AimGuide; label: string; description: string }[] = [
  { value: 'full', label: 'Full', description: 'Aim line, ghost ball, and where both balls go next.' },
  { value: 'ghost', label: 'Ghost ball only', description: 'Shows where the cue ball makes contact.' },
  { value: 'off', label: 'Off', description: 'No guide at all. For purists.' },
];

/** Only where there are thumbs: where the controls are and how big. */
function TouchGroup() {
  const s = useSettings();
  return (
    <Group title="Thumb controls">
      <Slider
        label="Button size"
        hint="The stick, the power bar and the buttons."
        min={0.85}
        max={1.3}
        step={0.05}
        value={s.touchScale}
        onChange={(touchScale) => s.update({ touchScale })}
        showValue
        formatValue={pct}
      />
      <Toggle
        label="Left-handed"
        description="Shoot with your left thumb and walk with your right."
        checked={s.leftHanded}
        onChange={(leftHanded) => s.update({ leftHanded })}
        alignEnd
      />
      {canVibrate() && (
        <Toggle
          label="Vibration"
          description="A buzz when you strike the ball and when it's your turn."
          checked={s.vibration}
          onChange={(vibration) => s.update({ vibration })}
          alignEnd
        />
      )}
    </Group>
  );
}

function ControlsTab() {
  const s = useSettings();
  const touch = useTouchScreen();
  const fingersOnly = useFingersOnly();
  return (
    <div className={styles.tab}>
      {touch && <TouchGroup />}
      <Group title="Camera">
        <Slider
          label="Look sensitivity"
          hint="How fast you look around, and up and down over a shot."
          min={0.2}
          max={3}
          step={0.1}
          value={s.cameraSensitivity}
          onChange={(cameraSensitivity) => s.update({ cameraSensitivity })}
          showValue
          formatValue={(v) => `${v.toFixed(1)}×`}
        />
        <Toggle
          label="Invert vertical look"
          description={touch ? 'Dragging up looks down.' : 'Moving the mouse up looks down.'}
          checked={s.invertY}
          onChange={(invertY) => s.update({ invertY })}
          alignEnd
        />
      </Group>
      <Group title="Shooting">
        <Slider
          label="Aim sensitivity"
          hint={touch ? 'How far the cue turns when you drag.' : 'How far the cue turns per mouse movement.'}
          min={0.2}
          max={3}
          step={0.1}
          value={s.aimSensitivity}
          onChange={(aimSensitivity) => s.update({ aimSensitivity })}
          showValue
          formatValue={(v) => `${v.toFixed(1)}×`}
        />
        <Slider
          label="Fine aim speed"
          hint={touch ? 'How fast the Fine aim wheel turns the cue.' : 'Aim speed while holding the right mouse button.'}
          min={0.05}
          max={0.5}
          step={0.05}
          value={s.fineAimFactor}
          onChange={(fineAimFactor) => s.update({ fineAimFactor })}
          showValue
          formatValue={pct}
        />
        {!fingersOnly && (
          <Slider
            label="Stroke length"
            hint="How far you draw the mouse back for a full-power shot."
            min={120}
            max={500}
            step={10}
            value={s.strokeLength}
            onChange={(strokeLength) => s.update({ strokeLength })}
            showValue
            formatValue={(v) => (v < 200 ? 'Short' : v > 360 ? 'Long' : 'Medium')}
          />
        )}
        <Select<AimGuide>
          label="Aim guide"
          options={AIM_GUIDE}
          value={s.aimGuide}
          onChange={(aimGuide) => s.update({ aimGuide })}
        />
      </Group>
      <Group title="Interface">
        <Toggle
          label="Show game instructions"
          description="The rules before the break, which ball to hit on your turn, and a warning when you aim at the wrong one."
          checked={s.showTips}
          onChange={(showTips) => s.update({ showTips })}
          alignEnd
        />
        {!fingersOnly && (
          <Toggle
            label="Show control hints"
            description="The key reminders in the bottom left corner."
            checked={s.showHints}
            onChange={(showHints) => s.update({ showHints })}
            alignEnd
          />
        )}
        <Toggle
          label="Show the other players' gestures"
          description="Middle fingers, slow claps and cigarettes. Drinking always shows."
          checked={s.showGestures}
          onChange={(showGestures) => s.update({ showGestures })}
          alignEnd
        />
      </Group>
      {!fingersOnly && (
        <p className={styles.note}>
          Change which keys do what in the <strong>Keys</strong> section.
        </p>
      )}
      <ResetRow section="controls" label="Reset controls" />
    </div>
  );
}

const PRESETS: { value: Exclude<Quality, 'custom'>; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
];

const SHADOWS: { value: ShadowQuality; label: string; description: string }[] = [
  { value: 'off', label: 'Off', description: 'Fastest. Balls and players cast no shadows.' },
  { value: 'low', label: 'Low', description: 'Soft, blurry shadows.' },
  { value: 'medium', label: 'Medium', description: 'Clear shadows under the balls.' },
  { value: 'high', label: 'High', description: 'Sharp shadows. Needs a strong graphics card.' },
];

function GraphicsTab() {
  const s = useSettings();
  return (
    <div className={styles.tab}>
      <Group title="Preset">
        <SegmentedControl<Exclude<Quality, 'custom'>>
          aria-label="Graphics preset"
          options={PRESETS}
          value={s.quality === 'custom' ? undefined : s.quality}
          onChange={s.applyPreset}
          fullWidth
        />
        <p className={styles.note}>
          {s.quality === 'custom' ? 'Custom: you changed a setting below. Pick a preset to start over.' : 'Change any setting below to make your own.'}
        </p>
      </Group>
      <Group title="Detail">
        <Slider
          label="Render resolution"
          hint="Lower is faster but blurrier."
          min={0.5}
          max={1}
          step={0.05}
          value={s.resolutionScale}
          onChange={(resolutionScale) => s.update({ resolutionScale })}
          showValue
          formatValue={pct}
        />
        <Select<ShadowQuality> label="Shadows" options={SHADOWS} value={s.shadows} onChange={(shadows) => s.update({ shadows })} />
        <Toggle
          label="Anti-aliasing"
          description="Smooths jagged edges on the table and cue."
          checked={s.antialias}
          onChange={(antialias) => s.update({ antialias })}
          alignEnd
        />
        <Toggle
          label="Room details"
          description="The bar, cue rack, stools and wall lights."
          checked={s.roomDetail}
          onChange={(roomDetail) => s.update({ roomDetail })}
          alignEnd
        />
      </Group>
      <Group title="View">
        <Slider
          label="Field of view"
          min={40}
          max={80}
          step={1}
          value={s.fov}
          onChange={(fov) => s.update({ fov })}
          showValue
          formatValue={(v) => `${Math.round(v)}°`}
        />
      </Group>
      <Group title="Frame rate">
        <Toggle
          label="Adaptive resolution"
          description="Lowers the resolution automatically when the game starts to stutter."
          checked={s.adaptiveResolution}
          onChange={(adaptiveResolution) => s.update({ adaptiveResolution })}
          alignEnd
        />
        <Toggle
          label="Show frame rate"
          description="Frames per second in the top corner during a game."
          checked={s.showFps}
          onChange={(showFps) => s.update({ showFps })}
          alignEnd
        />
      </Group>
      <ResetRow section="graphics" label="Reset graphics" />
    </div>
  );
}

const TEXT_SIZES: { value: TextSize; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
  { value: 'largest', label: 'Largest' },
];

function ScreenGroup() {
  const s = useSettings();
  const [full, setFull] = useFullscreen();
  return (
    <Group title="Screen">
      {canFullscreen() && (
        <Toggle label="Full screen" description="Hides the browser's bars until you leave the site." checked={full} onChange={setFull} alignEnd />
      )}
      <Toggle
        label="Keep the screen on"
        description="Your phone won't dim or lock during a game."
        checked={s.keepAwake}
        onChange={(keepAwake) => s.update({ keepAwake })}
        alignEnd
      />
    </Group>
  );
}

function LookTab() {
  const s = useSettings();
  const touch = useTouchScreen();
  return (
    <div className={styles.tab}>
      <Group title="Theme">
        <SegmentedControl<Theme>
          aria-label="Theme"
          options={[
            { value: 'system', label: 'Device' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={s.theme}
          onChange={(theme) => s.update({ theme })}
        />
        <p className={styles.note}>Device follows your computer or phone. The pool hall itself stays dark.</p>
      </Group>
      <Group title="Text size">
        <SegmentedControl<TextSize> aria-label="Text size" options={TEXT_SIZES} value={s.textSize} onChange={(textSize) => s.update({ textSize })} />
        <p className={styles.note}>For the whole site, and the words on screen during a game.</p>
      </Group>
      {touch && <ScreenGroup />}
    </div>
  );
}

type Section = SettingsSection | 'keys' | 'look';

const ALL_SECTIONS: { value: Section; label: string; icon: ReactNode; render: () => ReactNode }[] = [
  { value: 'look', label: 'Display', icon: <IconSun size={18} />, render: () => <LookTab /> },
  { value: 'sound', label: 'Sound', icon: <IconVolume size={18} />, render: () => <SoundTab /> },
  { value: 'voice', label: 'Voice', icon: <IconMic size={18} />, render: () => <VoiceTab /> },
  { value: 'controls', label: 'Controls', icon: <IconCue size={18} />, render: () => <ControlsTab /> },
  {
    value: 'keys',
    label: 'Keys',
    icon: <Kbd className={styles.navKbd}>K</Kbd>,
    render: () => (
      <div className={styles.tab}>
        <Group title="Key bindings">
          <KeyBindings />
        </Group>
      </div>
    ),
  },
  { value: 'graphics', label: 'Graphics', icon: <IconCamera size={18} />, render: () => <GraphicsTab /> },
];

/**
 * Settings with a section list on the side (a row of tabs on narrow screens).
 * Only the content column scrolls, so headers, frames and the nav stay put.
 */
export function SettingsPanel({ className, fill, initial = 'sound' }: { className?: string; fill?: boolean; initial?: Section }) {
  const id = useId();
  const fingersOnly = useFingersOnly();
  const SECTIONS = fingersOnly ? ALL_SECTIONS.filter((s) => s.value !== 'keys') : ALL_SECTIONS;
  const [section, setSection] = useState<Section>(initial);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  // A mouse that is unplugged takes the keys with it.
  const index = Math.max(0, SECTIONS.findIndex((s) => s.value === section));

  const go = (i: number) => {
    const next = SECTIONS[(i + SECTIONS.length) % SECTIONS.length];
    setSection(next.value);
    const tab = refs.current[(i + SECTIONS.length) % SECTIONS.length];
    tab?.focus({ preventScroll: true });
    // On a phone the sections are a row that scrolls sideways.
    tab?.scrollIntoView({ block: 'nearest', inline: 'center' });
    scroller.current?.scrollTo({ top: 0 });
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, number> = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: SECTIONS.length - 1 };
    if (e.key in map) {
      e.preventDefault();
      go(map[e.key]);
    }
  };

  return (
    <div className={cx(styles.panel, fill && styles.panelFill, className)}>
      <div className={styles.nav} role="tablist" aria-label="Settings sections" aria-orientation="vertical" onKeyDown={onKey}>
        {SECTIONS.map((s, i) => (
          <button
            key={s.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${s.value}`}
            aria-controls={`${id}-panel`}
            aria-selected={s.value === section}
            tabIndex={s.value === section ? 0 : -1}
            className={cx(styles.navItem, s.value === section && styles.navItemActive)}
            onClick={() => go(i)}
          >
            <span className={styles.navIcon} aria-hidden>
              {s.icon}
            </span>
            {s.label}
          </button>
        ))}
      </div>
      <div
        ref={scroller}
        className={styles.content}
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${section}`}
        tabIndex={0}
      >
        {SECTIONS[index].render()}
      </div>
    </div>
  );
}
