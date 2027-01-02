'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, IconMic, SegmentedControl, Select, Slider, Toggle } from '@/ui';
import { mic } from '@/game/systems/mic';
import { MIC_PROBLEM, useVoice } from '@/game/systems/voiceStore';
import { canPickOutput } from '@/game/systems/audio';
import { useKeyLabel } from '@/lib/keys';
import { useFingersOnly } from '@/lib/device';
import { useSettings } from '@/lib/settings';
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

type Devices = { inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] };

/** Microphones and outputs. Browsers only name them once the microphone is allowed. */
function useDevices(): Devices {
  const [devices, setDevices] = useState<Devices>({ inputs: [], outputs: [] });
  const live = useVoice((s) => s.mic === 'live');
  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.enumerateDevices) return;
    let alive = true;
    const load = () =>
      void md
        .enumerateDevices()
        .then((all) => {
          // "default" repeats one of the others; ours is the empty choice.
          const of = (kind: MediaDeviceKind) => all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.label);
          if (alive) setDevices({ inputs: of('audioinput'), outputs: of('audiooutput') });
        })
        .catch(() => {});
    load();
    md.addEventListener?.('devicechange', load);
    return () => {
      alive = false;
      md.removeEventListener?.('devicechange', load);
    };
  }, [live]);
  return devices;
}

/** The browser's own answer, where it gives one. */
function usePermission(): PermissionState | null {
  const [state, setState] = useState<PermissionState | null>(null);
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let alive = true;
    const update = () => alive && status && setState(status.state);
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        status = s;
        s.addEventListener('change', update);
        update();
      })
      .catch(() => {});
    return () => {
      alive = false;
      status?.removeEventListener('change', update);
    };
  }, []);
  return state;
}

function LevelMeter() {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const draw = () => {
      // Speech sits around 0.02 to 0.2; the root makes that fill most of the bar.
      shown = Math.max(Math.min(1, Math.sqrt(mic.level() * 3)), shown * 0.9);
      if (bar.current) bar.current.style.transform = `scaleX(${shown})`;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <span className={styles.level} aria-hidden>
      <span ref={bar} />
    </span>
  );
}

function options(devices: MediaDeviceInfo[], chosen: string) {
  const list = [{ value: '', label: 'System default' }, ...devices.map((d) => ({ value: d.deviceId, label: d.label }))];
  // Still the choice, and used again as soon as it's back.
  if (chosen && !devices.some((d) => d.deviceId === chosen)) list.push({ value: chosen, label: 'Your chosen device (not connected)' });
  return list;
}

const TEST_LABEL = { idle: 'Test microphone', recording: 'Say something…', playing: 'Playing it back…' };

export function VoiceTab() {
  const s = useSettings();
  const state = useVoice((v) => v.mic);
  const permission = usePermission();
  const { inputs, outputs } = useDevices();
  const [phase, setPhase] = useState<keyof typeof TEST_LABEL>('idle');
  const label = useKeyLabel();
  const fingersOnly = useFingersOnly();
  const key = label(s.keys.talk[0] ?? s.keys.talk[1]);
  const problem = MIC_PROBLEM[state] ?? (permission === 'denied' ? MIC_PROBLEM.denied : undefined);

  return (
    <div className={styles.tab}>
      <Group title="Voice chat">
        <Toggle
          label="Voice chat"
          description="Talk with everyone in a private room, whether you play or not. Voices get quieter with distance."
          checked={s.voice === 'on'}
          onChange={(on) => s.update({ voice: on ? 'on' : 'off' })}
          alignEnd
        />
        <SegmentedControl<'open' | 'ptt'>
          aria-label="When your microphone is on"
          options={[
            { value: 'open', label: 'Always on' },
            { value: 'ptt', label: 'Push to talk' },
          ]}
          value={s.voiceMode}
          onChange={(voiceMode) => s.update({ voiceMode })}
          fullWidth
        />
        <p className={styles.note}>
          {fingersOnly ? (
            s.voiceMode === 'ptt' ? 'Hold the microphone button during a game while you speak.' : 'Tap the microphone button during a game to mute or unmute yourself.'
          ) : (
            <>
              {s.voiceMode === 'ptt' ? `Hold ${key} while you speak.` : `Press ${key} to mute or unmute yourself.`} Change the key in the <strong>Keys</strong>{' '}
              section.
            </>
          )}
        </p>
      </Group>
      <Group title="Microphone">
        <p className={styles.note} role="status">
          {problem ??
            (permission === 'granted' || state === 'live'
              ? 'Your browser allows the microphone.'
              : 'Your browser will ask for the microphone when you turn on voice chat or test it.')}
        </p>
        <Select label="Microphone" options={options(inputs, s.micId)} value={s.micId} onChange={(micId) => s.update({ micId })} />
        <Slider
          label="Microphone volume"
          min={0}
          max={2}
          step={0.05}
          value={s.micVolume}
          onChange={(micVolume) => s.update({ micVolume })}
          showValue
          formatValue={pct}
        />
        <div className={styles.micTest}>
          <Button
            variant="secondary"
            size="sm"
            icon={<IconMic />}
            disabled={phase !== 'idle'}
            onClick={() => void mic.test(setPhase).catch((e: unknown) => console.warn('[mic test]', e))}
          >
            {TEST_LABEL[phase]}
          </Button>
          <LevelMeter />
        </div>
        <Toggle
          label="Echo cancellation"
          description="Keeps the game and the other players out of your microphone. Leave it on without headphones."
          checked={s.echoCancellation}
          onChange={(echoCancellation) => s.update({ echoCancellation })}
          alignEnd
        />
        <Toggle
          label="Noise suppression"
          description="Filters out fans, typing and hum."
          checked={s.noiseSuppression}
          onChange={(noiseSuppression) => s.update({ noiseSuppression })}
          alignEnd
        />
        <Toggle
          label="Automatic volume"
          description="Evens out quiet and loud speech."
          checked={s.autoGain}
          onChange={(autoGain) => s.update({ autoGain })}
          alignEnd
        />
      </Group>
      <Group title="Listening">
        <Slider
          label="Voice volume"
          hint="How loud others are when they stand next to you."
          min={0}
          max={1}
          step={0.05}
          value={s.voiceVolume}
          onChange={(voiceVolume) => s.update({ voiceVolume })}
          showValue
          formatValue={pct}
          disabled={s.muted}
        />
        {canPickOutput() && (
          <Select
            label="Output device"
            hint="For all game sound."
            options={options(outputs, s.outputId)}
            value={s.outputId}
            onChange={(outputId) => s.update({ outputId })}
          />
        )}
      </Group>
      <Group title="Privacy">
        <Toggle
          label="Hide my IP address"
          description="Voice normally goes straight to the other players, whose computers can then see your IP address. This sends it through a relay instead."
          checked={s.hideIp}
          onChange={(hideIp) => s.update({ hideIp })}
          alignEnd
        />
        <p className={styles.note}>Voice is encrypted and never recorded.</p>
      </Group>
      <div className={styles.footer}>
        <Button variant="ghost" size="sm" onClick={() => s.resetSection('voice')}>
          Reset voice settings
        </Button>
      </div>
    </div>
  );
}
