'use client';

// A panel that is a table you can play: the top of the landing page, and of the bot panel on the home page.
// Drag the cue ball back and let go: real collisions, six pockets, and the headline is a cushion.
// It draws only while something moves.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Rules } from '@/lib/games';
import { BALL_FLAT, Button, RACKS, SNOOKER_RED, cx } from '@/ui';
import styles from './landing.module.css';

const CUE = '#F5F5F6';
const INK = '#141416';
const STEP = 1 / 360;
const ROLL = 230; // px/s² lost to the cloth
const MAX_SPEED = 3600;
const MAX_PULL = 170;

interface Ball {
  /** 0 is the cue ball, null a snooker red. */
  n: number | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Turns the number as the ball rolls. */
  a: number;
  /** 1 on the table, shrinking to 0 as it drops. */
  life: number;
  down: boolean;
}
interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

class Table {
  w = 0;
  h = 0;
  r = 20;
  pocketR = 46;
  balls: Ball[] = [];
  walls: Box[] = [];
  home = { x: 0, y: 0 };
  pull: { x: number; y: number } | null = null;
  /** The balls run up the page instead of across it. */
  upright = false;

  constructor(
    public rules: Rules,
    private compact: boolean,
  ) {}

  layout(w: number, h: number, walls: Box[], upright: boolean) {
    this.w = w;
    this.h = h;
    this.walls = walls;
    this.upright = upright;
    // The pockets are drawn in CSS (--hole) and have to match.
    this.r = upright ? 13 : this.compact ? 15 : Math.min(27, Math.max(18, w * 0.0175));
    this.pocketR = this.r * 2.1;
    this.rack();
  }

  /** On a wide page the rack points at the headline; on a phone it points down. */
  rack() {
    const { w, h, r, upright } = this;
    const foot = upright ? { x: w / 2, y: h - 170 } : { x: w * 0.75, y: h * 0.5 };
    this.home = upright ? { x: w / 2, y: h - 62 } : { x: w * 0.57, y: h * 0.5 };
    const gap = r * 2 + 0.8;
    const balls: Ball[] = [];
    RACKS[this.rules].forEach((numbers, row) => {
      numbers.forEach((n, i) => {
        const along = row * gap * 0.866;
        const across = (i - (numbers.length - 1) / 2) * gap;
        balls.push({
          n,
          x: upright ? foot.x + across : foot.x + along,
          y: upright ? foot.y - along : foot.y + across,
          vx: 0,
          vy: 0,
          a: 0,
          life: 1,
          down: false,
        });
      });
    });
    this.balls = [{ n: 0, ...this.home, vx: 0, vy: 0, a: 0, life: 1, down: false }, ...balls];
  }

  get cue() {
    return this.balls[0];
  }

  /** The cue ball comes back to its spot, or as near as the other balls allow. */
  respot() {
    const c = this.cue;
    Object.assign(c, this.home, { vx: 0, vy: 0, a: 0, life: 1, down: false });
    for (let i = 0; i < 40 && this.balls.some((b) => b !== c && !b.down && Math.hypot(b.x - c.x, b.y - c.y) < this.r * 2); i++) {
      c.y = this.home.y + (i % 2 ? 1 : -1) * Math.ceil((i + 1) / 2) * this.r * 0.7;
      c.y = Math.min(this.h - this.r * 2, Math.max(this.r * 2, c.y));
    }
  }

  shoot(dx: number, dy: number) {
    const d = Math.hypot(dx, dy);
    if (d < 8) return false;
    const speed = (Math.min(d, MAX_PULL) / MAX_PULL) * MAX_SPEED;
    this.cue.vx = (dx / d) * speed;
    this.cue.vy = (dy / d) * speed;
    return true;
  }

  pockets() {
    const { w, h } = this;
    return [
      [8, 8],
      [w / 2, -6],
      [w - 8, 8],
      [8, h - 8],
      [w / 2, h + 6],
      [w - 8, h - 8],
    ];
  }

  /** One fixed step. Returns false once everything has stopped. */
  step(): boolean {
    const { r, w, h, balls } = this;
    let moving = false;
    const holes = this.pockets();
    for (const b of balls) {
      if (b.down) {
        if (b.life > 0) {
          b.life = Math.max(0, b.life - STEP * 5);
          moving = true;
        }
        continue;
      }
      const v = Math.hypot(b.vx, b.vy);
      if (v < 6) {
        b.vx = b.vy = 0;
        continue;
      }
      moving = true;
      const k = Math.max(0, v - ROLL * STEP - v * 0.35 * STEP) / v;
      b.vx *= k;
      b.vy *= k;
      b.x += b.vx * STEP;
      b.y += b.vy * STEP;
      b.a += ((b.vx + b.vy) * STEP) / (r * 2.4);
      const hole = holes.find(([x, y]) => Math.hypot(b.x - x, b.y - y) < this.pocketR);
      if (hole) {
        b.down = true;
        [b.x, b.y] = hole;
        b.vx = b.vy = 0;
        continue;
      }
      if (b.x < r) [b.x, b.vx] = [r, Math.abs(b.vx) * 0.8];
      if (b.x > w - r) [b.x, b.vx] = [w - r, -Math.abs(b.vx) * 0.8];
      if (b.y < r) [b.y, b.vy] = [r, Math.abs(b.vy) * 0.8];
      if (b.y > h - r) [b.y, b.vy] = [h - r, -Math.abs(b.vy) * 0.8];
      for (const o of this.walls) {
        const px = Math.min(o.r, Math.max(o.l, b.x));
        const py = Math.min(o.b, Math.max(o.t, b.y));
        const nx = b.x - px;
        const ny = b.y - py;
        const d = Math.hypot(nx, ny);
        if (d >= r || d === 0) continue;
        b.x = px + (nx / d) * r;
        b.y = py + (ny / d) * r;
        const into = (b.vx * nx + b.vy * ny) / d;
        if (into < 0) {
          b.vx -= (1.8 * into * nx) / d;
          b.vy -= (1.8 * into * ny) / d;
        }
      }
    }
    for (let i = 0; i < balls.length; i++) {
      const p = balls[i];
      if (p.down) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const q = balls[j];
        if (q.down) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d >= r * 2 || d === 0) continue;
        const nx = dx / d;
        const ny = dy / d;
        const push = (r * 2 - d) / 2;
        p.x -= nx * push;
        p.y -= ny * push;
        q.x += nx * push;
        q.y += ny * push;
        const rel = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
        if (rel <= 0) continue;
        const imp = rel * 0.97;
        p.vx -= imp * nx;
        p.vy -= imp * ny;
        q.vx += imp * nx;
        q.vy += imp * ny;
        moving = true;
      }
    }
    return moving;
  }

  /** `line` is the text color of the cloth, for what has to show on it. */
  draw(g: CanvasRenderingContext2D, font: string, line: string) {
    const { r, pull } = this;
    g.clearRect(0, 0, this.w, this.h);
    if (pull) this.drawCue(g, pull, line);
    for (const b of this.balls) {
      if (b.life <= 0) continue;
      g.save();
      g.translate(b.x, b.y);
      g.scale(b.life, b.life);
      g.rotate(b.a);
      const { n } = b;
      const stripe = n !== null && n > 8;
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.fillStyle = n === null ? SNOOKER_RED : n === 0 || stripe ? CUE : BALL_FLAT[n];
      g.fill();
      if (stripe) {
        const a = 0.51;
        g.beginPath();
        g.arc(0, 0, r, -a, a);
        g.arc(0, 0, r, Math.PI - a, Math.PI + a);
        g.closePath();
        g.fillStyle = BALL_FLAT[n - 8];
        g.fill();
      }
      if (n) {
        g.beginPath();
        g.arc(0, 0, r * 0.46, 0, Math.PI * 2);
        g.fillStyle = CUE;
        g.fill();
        g.fillStyle = INK;
        g.font = `${r * (n > 9 ? 0.44 : 0.54)}px ${font}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(n), 0, r * 0.04);
      }
      g.beginPath();
      g.arc(0, 0, r - 0.5, 0, Math.PI * 2);
      g.strokeStyle = line;
      g.globalAlpha = b.n === 0 ? 1 : 0.35;
      g.stroke();
      g.restore();
    }
  }

  private drawCue(g: CanvasRenderingContext2D, pull: { x: number; y: number }, line: string) {
    const c = this.cue;
    const d = Math.hypot(pull.x, pull.y);
    if (d < 8) return;
    const power = Math.min(d, MAX_PULL) / MAX_PULL;
    g.save();
    g.translate(c.x, c.y);
    g.rotate(Math.atan2(pull.y, pull.x));
    // Where it goes, longer with more power.
    g.strokeStyle = line;
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.setLineDash([1, 12]);
    g.beginPath();
    g.moveTo(this.r + 12, 0);
    g.lineTo(this.r + 60 + power * 300, 0);
    g.stroke();
    g.setLineDash([]);
    // The stick, drawn back.
    const tip = -(this.r + 6 + power * 90);
    const cueLine = (from: number, to: number, w0: number, w1: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(tip - from, -w0);
      g.lineTo(tip - to, -w1);
      g.lineTo(tip - to, w1);
      g.lineTo(tip - from, w0);
      g.fill();
    };
    cueLine(0, 8, 4, 4.2, '#2E6BD9');
    cueLine(8, 130, 4.2, 6, '#D9B77A');
    cueLine(130, 230, 6, 8, line);
    g.restore();
  }
}

/** left/top, not a transform: the ring inside is animated, and Chrome could paint it off the ball. */
function moveGrip(el: HTMLElement, at: { x: number; y: number }) {
  el.style.left = `${at.x}px`;
  el.style.top = `${at.y}px`;
}

interface HeroTableProps {
  children: ReactNode;
  /** Id of the heading inside. Leave it out inside a section that has it already. */
  labelledBy?: string;
  /** Whose rack is on the table. A new one sets the balls up again. */
  rules?: Rules;
  /** A low table at the top of a card, not the top of a page. */
  compact?: boolean;
}

/** Mark what the balls bounce off with `data-cushion`. */
export function HeroTable({ children, labelledBy, rules = 'eight_ball', compact = false }: HeroTableProps) {
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const table = useRef<Table | null>(null);
  const run = useRef<() => void>(() => {});
  const relayout = useRef<() => void>(() => {});
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [shots, setShots] = useState(0);
  const [down, setDown] = useState(0);
  const total = RACKS[rules].flat().length;

  useEffect(() => {
    const el = root.current;
    const cv = canvas.current;
    const g = cv?.getContext('2d');
    if (!el || !cv || !g) return;
    const t = new Table('eight_ball', compact);
    table.current = t;
    let frame = 0;
    let last = 0;
    let owed = 0;
    const font = getComputedStyle(cv).fontFamily;
    let line = getComputedStyle(cv).color;

    const placeGrip = () => {
      if (grip.current) moveGrip(grip.current, t.cue);
    };
    const measure = () => {
      const box = el.getBoundingClientRect();
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = w * dpr;
      cv.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const walls: Box[] = [];
      el.querySelectorAll('[data-cushion]').forEach((n) => {
        const range = document.createRange();
        range.selectNodeContents(n);
        const text = n.matches('h1, h2, p');
        const rects = text ? [...range.getClientRects()] : [n.getBoundingClientRect()];
        for (const r of rects) {
          // Line boxes are taller than the letters.
          const trim = text ? r.height * 0.14 : 0;
          walls.push({ l: r.left - box.left - 6, r: r.right - box.left + 6, t: r.top - box.top + trim - 4, b: r.bottom - box.top - trim + 4 });
        }
      });
      cancelAnimationFrame(frame);
      frame = 0;
      drag.current = null;
      t.pull = null;
      t.layout(w, h, walls, getComputedStyle(el).getPropertyValue('--upright').trim() === '1');
      t.draw(g, font, line);
      placeGrip();
      setBusy(false);
      setShots(0);
      setDown(0);
    };

    relayout.current = measure;

    const tick = (now: number) => {
      owed += Math.min(0.05, (now - last) / 1000);
      last = now;
      let moving = true;
      while (owed >= STEP && moving) {
        moving = t.step();
        owed -= STEP;
      }
      t.draw(g, font, line);
      if (moving) {
        frame = requestAnimationFrame(tick);
        return;
      }
      frame = 0;
      if (t.cue.down) t.respot();
      t.draw(g, font, line);
      placeGrip();
      setDown(t.balls.filter((b) => b !== t.cue && b.down).length);
      setBusy(false);
    };
    run.current = () => {
      if (drag.current || t.balls.every((b) => !b.vx && !b.vy)) {
        t.draw(g, font, line);
        return;
      }
      if (frame) return;
      last = performance.now();
      owed = 0;
      setBusy(true);
      frame = requestAnimationFrame(tick);
    };

    let size = '';
    const ro = new ResizeObserver(() => {
      // Phones resize the viewport while scrolling; only a new layout needs a new rack.
      const key = `${el.clientWidth}x${el.clientHeight}`;
      if (key !== size) {
        size = key;
        measure();
      }
    });
    ro.observe(el);
    const themed = new MutationObserver(() => {
      line = getComputedStyle(cv).color;
      t.draw(g, font, line);
    });
    themed.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    void document.fonts.ready.then(measure);
    return () => {
      ro.disconnect();
      themed.disconnect();
      cancelAnimationFrame(frame);
      table.current = null;
    };
  }, [compact]);

  // After the effect above, which makes the table. The text around it can change with the game, so the cushions do too.
  useEffect(() => {
    if (!table.current) return;
    table.current.rules = rules;
    relayout.current();
  }, [rules, compact]);

  const shoot = (dx: number, dy: number) => {
    const t = table.current;
    if (!t) return;
    t.pull = null;
    if (t.shoot(dx, dy)) setShots((n) => n + 1);
    run.current();
  };

  const onDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: PointerEvent) => {
    const t = table.current;
    if (!drag.current || !t) return;
    t.pull = { x: drag.current.x - e.clientX, y: drag.current.y - e.clientY };
    run.current();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag.current) return;
    const from = drag.current;
    drag.current = null;
    shoot(from.x - e.clientX, from.y - e.clientY);
  };
  const onCancel = () => {
    drag.current = null;
    if (table.current) table.current.pull = null;
    run.current();
  };
  /** From the keyboard: a full shot at the nearest ball. */
  const onKey = (e: KeyboardEvent) => {
    const t = table.current;
    if (!t || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    const c = t.cue;
    const near = t.balls
      .filter((b) => b !== c && !b.down)
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0];
    if (!near) return;
    const d = Math.hypot(near.x - c.x, near.y - c.y);
    shoot(((near.x - c.x) / d) * MAX_PULL, ((near.y - c.y) / d) * MAX_PULL);
  };
  const rackAgain = () => {
    table.current?.rack();
    const c = table.current?.cue;
    if (c && grip.current) moveGrip(grip.current, c);
    run.current();
    setShots(0);
    setDown(0);
  };

  return (
    <section ref={root} className={cx('on-feature', styles.hero, compact && styles.compact)} aria-labelledby={labelledBy}>
      <canvas ref={canvas} className={styles.cloth} aria-hidden="true" />
      {children}
      <button
        ref={grip}
        type="button"
        className={cx(styles.grip, shots === 0 && styles.gripIdle)}
        disabled={busy}
        aria-label="Cue ball. Drag back and let go, or press Enter, to shoot"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onKeyDown={onKey}
      />
      <div className={styles.tally} data-cushion>
        <p aria-live="polite">
          {shots === 0
            ? compact
              ? 'Drag the cue ball back to break.'
              : 'Go on, break. Drag the cue ball back and let go.'
            : down === total
              ? `Table cleared in ${shots} ${shots === 1 ? 'shot' : 'shots'}`
              : `${down} down, ${total - down} to go`}
        </p>
        {shots > 0 && !busy ? (
          <Button size="sm" onClick={rackAgain}>
            Rack again
          </Button>
        ) : null}
      </div>
    </section>
  );
}
