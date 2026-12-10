import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  Bomb,
  Box,
  ChevronDown,
  Eye,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { readout, teleport, touch, addLook } from "./input";
import { GRAVITY_PRESETS } from "../lab/config";
import { lab, setLab, stations, useLab, type SceneId, type Station, type StationControl } from "../lab/store";
import { sendTool } from "../lab/tools";

export const SCENES: { id: SceneId; label: string; blurb: string }[] = [
  { id: "pit", label: "Pit", blurb: "Shapes, joints, materials, filters, tunneling." },
  { id: "forces", label: "Forces", blurb: "Drag, buoyancy, gravity wells, conveyors, ballistics." },
  { id: "mechanics", label: "Mechanics", blurb: "Friction, rolling, pendulums, momentum, motors." },
];

const SPEEDS = [0.25, 0.5, 1];

function Stick() {
  const baseRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  function point(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = baseRef.current?.getBoundingClientRect();
    if (!rect) return;
    const max = rect.width * 0.34;
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const mag = Math.hypot(dx, dy);
    if (mag > max && mag > 0) {
      dx = (dx / mag) * max;
      dy = (dy / mag) * max;
    }
    touch.moveX = max > 0 ? dx / max : 0;
    touch.moveY = max > 0 ? -dy / max : 0;
    setKnob({ x: dx, y: dy });
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    touch.moveX = 0;
    touch.moveY = 0;
    setKnob({ x: 0, y: 0 });
  }

  return (
    <div
      ref={baseRef}
      data-ui
      role="application"
      aria-label="Move"
      className="relative h-28 w-28 touch-none rounded-full border border-border bg-card/80"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        point(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event);
      }}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div
        className="absolute top-1/2 left-1/2 h-12 w-12 rounded-full bg-accent"
        style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
      />
    </div>
  );
}

function HoldButton({ label, onHold }: { label: string; onHold: (down: boolean) => void }) {
  return (
    <button
      type="button"
      data-ui
      className="min-h-12 min-w-16 rounded-md border border-border bg-card/90 px-3 text-sm font-medium text-foreground"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
    >
      {label}
    </button>
  );
}

function TapButton({ label, onTap, active }: { label: string; onTap: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      data-ui
      onClick={onTap}
      className={
        "min-h-12 min-w-16 rounded-md border px-3 text-sm font-medium " +
        (active ? "border-accent bg-accent text-accent-foreground" : "border-border bg-card/90 text-foreground")
      }
    >
      {label}
    </button>
  );
}

function Chip({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button
      type="button"
      data-ui
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={
        "inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors " +
        (on ? "bg-accent text-accent-foreground" : "bg-background/70 text-muted hover:text-foreground")
      }
    >
      {children}
    </button>
  );
}

function IconButton({ label, onClick, children, pressed }: { label: string; onClick: () => void; children: ReactNode; pressed?: boolean }) {
  return (
    <button
      type="button"
      data-ui
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={
        "inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium " +
        (pressed ? "border-accent bg-accent text-accent-foreground" : "border-border bg-background/70 text-foreground")
      }
    >
      {children}
    </button>
  );
}

/** Jump chips for every station in the scene: stand a few metres back, facing it. */
function StationJumps({ onJump }: { onJump: () => void }) {
  const scene = useLab((s) => s.scene);
  const epoch = useLab((s) => s.epoch);
  const [list, setList] = useState<Station[]>([]);
  useEffect(() => {
    // Stations register when their scene mounts, so read the registry a moment later.
    const id = window.setTimeout(() => setList([...stations.values()].filter((s) => s.scene === scene)), 300);
    return () => window.clearTimeout(id);
  }, [scene, epoch]);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-faint">Go to</span>
      {list.map((st) => (
        <Chip
          key={st.id}
          on={false}
          onClick={() => {
            // Stand 3.5 m from the station on the side nearest the arena centre, facing it.
            const [x, , z] = st.where;
            const dx = -x;
            const dz = 6 - z;
            const d = Math.hypot(dx, dz) || 1;
            const px = x + (dx / d) * 3.5;
            const pz = z + (dz / d) * 3.5;
            teleport.to = { x: px, y: 1.3, z: pz, yaw: Math.atan2(px - x, pz - z) };
            onJump();
          }}
        >
          {st.title}
        </Chip>
      ))}
    </div>
  );
}

function LabControls({ onDrop, onReset, onJump }: { onDrop: () => void; onReset: () => void; onJump: () => void }) {
  const paused = useLab((s) => s.paused);
  const timeScale = useLab((s) => s.timeScale);
  const gravity = useLab((s) => s.gravity);
  const colliders = useLab((s) => s.colliders);
  const gizmos = useLab((s) => s.gizmos);
  const scene = useLab((s) => s.scene);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <IconButton label={paused ? "Play (P)" : "Pause (P)"} onClick={() => setLab({ paused: !lab.paused })} pressed={paused}>
          {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
        </IconButton>
        <IconButton label="Step one tick (.)" onClick={() => setLab({ paused: true, stepNonce: lab.stepNonce + 1 })}>
          <SkipForward className="size-4" aria-hidden />
        </IconButton>
        <div className="flex rounded-md bg-card p-0.5" role="group" aria-label="Time scale">
          {SPEEDS.map((s) => (
            <Chip key={s} on={timeScale === s} onClick={() => setLab({ timeScale: s })}>
              {s === 1 ? "1×" : s === 0.5 ? "½×" : "¼×"}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-faint">g</span>
        <div className="flex rounded-md bg-card p-0.5" role="group" aria-label="Gravity">
          {GRAVITY_PRESETS.map((p) => (
            <Chip key={p.id} on={gravity === p.g} onClick={() => setLab({ gravity: p.g })} label={`${p.label} gravity ${p.g} m/s²`}>
              {p.label}
            </Chip>
          ))}
        </div>
        <span className="font-mono text-xs tabular-nums text-muted">{gravity.toFixed(2)} m/s²</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <IconButton label="Spawn a body (Q)" onClick={() => sendTool("spawn")}>
          <Sparkles className="size-4" aria-hidden />
          <span>Spawn</span>
        </IconButton>
        <IconButton label="Blast at the crosshair (B)" onClick={() => sendTool("blast")}>
          <Bomb className="size-4" aria-hidden />
          <span>Blast</span>
        </IconButton>
        {scene === "pit" ? (
          <IconButton label="Drop balls" onClick={onDrop}>
            <Plus className="size-4" aria-hidden />
            <span>Drop</span>
          </IconButton>
        ) : null}
        <IconButton label="Show colliders (C)" onClick={() => setLab({ colliders: !lab.colliders })} pressed={colliders}>
          <Box className="size-4" aria-hidden />
        </IconButton>
        <IconButton label="Show force fields and predictions" onClick={() => setLab({ gizmos: !lab.gizmos })} pressed={gizmos}>
          <Eye className="size-4" aria-hidden />
        </IconButton>
        <IconButton label="Reset scene (R)" onClick={onReset}>
          <RotateCcw className="size-4" aria-hidden />
        </IconButton>
      </div>
      <StationJumps onJump={onJump} />
    </div>
  );
}

function ControlView({ c }: { c: StationControl }) {
  const [, tick] = useState(0);
  if (c.kind === "button") {
    return (
      <button type="button" data-ui onClick={() => { c.run(); tick((n) => n + 1); }} className="min-h-10 rounded-md bg-accent px-3 text-xs font-semibold text-accent-foreground">
        {c.label}
      </button>
    );
  }
  if (c.kind === "toggle") {
    const on = c.get();
    return (
      <button type="button" data-ui aria-pressed={on} onClick={() => { c.set(!on); tick((n) => n + 1); }} className={"min-h-10 rounded-md border px-3 text-xs font-medium " + (on ? "border-accent text-accent" : "border-border text-muted")}>
        {c.label}: {on ? "on" : "off"}
      </button>
    );
  }
  const v = c.get();
  return (
    <label data-ui className="flex min-w-40 flex-1 flex-col gap-0.5">
      <span className="flex justify-between text-xs text-muted">
        <span>{c.label}</span>
        <span className="font-mono tabular-nums text-foreground">
          {Number.isInteger(c.step) ? v.toFixed(0) : v.toFixed(1)} {c.unit}
        </span>
      </span>
      <input type="range" min={c.min} max={c.max} step={c.step} value={v} aria-label={c.label} onChange={(e) => { c.set(Number(e.target.value)); tick((n) => n + 1); }} />
    </label>
  );
}

/** Shows the station nearest the pill: what it demonstrates, the formulas, live numbers, and its controls. */
function StationCard() {
  const scene = useLab((s) => s.scene);
  const [st, setSt] = useState<Station | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 768);
  useEffect(() => {
    const id = window.setInterval(() => {
      let best: Station | null = null;
      let bestD = Infinity;
      if (lab.driving) {
        best = stations.get("buggy") ?? null;
        bestD = 0;
      }
      for (const s of stations.values()) {
        if (lab.driving) break;
        if (s.scene !== scene) continue;
        const d = Math.hypot(s.where[0] - readout.x, s.where[2] - readout.z);
        if (d < s.reach && d < bestD) {
          best = s;
          bestD = d;
        }
      }
      setSt((prev) => (prev?.id === best?.id ? prev : best));
      setLines(best?.readout?.() ?? []);
    }, 150);
    return () => window.clearInterval(id);
  }, [scene]);

  if (!st) return null;
  return (
    <section data-ui aria-label={st.title} className="pointer-events-auto max-h-[42vh] w-full overflow-y-auto rounded-lg border border-border bg-card/92 p-3 backdrop-blur-sm md:max-h-[60vh] md:w-96">
      <button type="button" data-ui className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>
          <span className="block text-xs font-medium text-accent">Station</span>
          <span className="block text-sm font-semibold">{st.title}</span>
        </span>
        <ChevronDown className={"size-4 text-muted transition-transform " + (open ? "rotate-180" : "")} aria-hidden />
      </button>
      {open ? (
        <>
          <p className="mt-2 text-xs leading-relaxed text-muted">{st.blurb}</p>
          {st.formula ? (
            <div className="mt-2 flex flex-col gap-0.5 font-mono text-[11px] leading-snug text-faint">
              {st.formula.map((f) => (
                <p key={f}>{f}</p>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {lines.length ? (
        <div className="mt-2 flex flex-col gap-0.5 font-mono text-[11px] leading-snug text-foreground tabular-nums">
          {(open ? lines : lines.slice(0, 2)).filter(Boolean).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
      ) : null}
      {st.controls?.length ? (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {st.controls.map((c, i) => (
            <ControlView key={`${st.id}-${i}`} c={c} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function Hud({ locked, onDrop, onReset, onContact }: { locked: boolean; onDrop: () => void; onReset: () => void; onContact: () => void }) {
  const statRef = useRef<HTMLParagraphElement>(null);
  const lookRef = useRef({ x: 0, y: 0 });
  const scene = useLab((s) => s.scene);
  const grabbing = useLab((s) => s.grabbing);
  const driving = useLab((s) => s.driving);
  const [panel, setPanel] = useState(() => typeof window !== "undefined" && window.innerWidth >= 768);

  useEffect(() => {
    const id = window.setInterval(() => {
      const el = statRef.current;
      if (!el) return;
      const stance = readout.grounded ? "grounded" : "airborne";
      const t = lab.paused ? "paused" : lab.timeScale === 1 ? "" : ` · ${lab.timeScale}×`;
      el.textContent = `${readout.speed.toFixed(1)} m/s · ${stance} · max spin ${readout.spin.toFixed(1)} rad/s${t}`;
    }, 120);
    return () => window.clearInterval(id);
  }, []);

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-col gap-2 p-3 md:flex-row md:items-start md:justify-between">
        <div data-ui className="pointer-events-auto rounded-lg border border-border bg-card/90 px-3 py-2 backdrop-blur-sm md:max-w-md md:p-3">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-base leading-tight font-semibold tracking-wide md:text-lg">Physics Lab</h1>
            <div className="flex items-center gap-1.5">
              <button type="button" data-ui onClick={onContact} className="min-h-9 rounded-sm border border-border px-2.5 text-xs text-muted hover:text-foreground">
                2D Contact
              </button>
              <button
                type="button"
                data-ui
                aria-label="Lab controls"
                aria-expanded={panel}
                onClick={() => setPanel((p) => !p)}
                className={"inline-flex min-h-9 min-w-9 items-center justify-center rounded-sm border " + (panel ? "border-accent text-accent" : "border-border text-muted")}
              >
                <SlidersHorizontal className="size-4" aria-hidden />
              </button>
            </div>
          </div>
          <div className="mt-2 flex rounded-md bg-background/60 p-0.5" role="tablist" aria-label="Scene">
            {SCENES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                data-ui
                aria-selected={scene === s.id}
                title={`${s.blurb} (${i + 1})`}
                onClick={() => setLab({ scene: s.id, epoch: lab.epoch + 1 })}
                className={"min-h-9 flex-1 rounded-sm px-2 text-xs font-medium " + (scene === s.id ? "bg-accent text-accent-foreground" : "text-muted")}
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 hidden text-xs text-muted md:block">{SCENES.find((s) => s.id === scene)?.blurb}</p>
          <p ref={statRef} className="mt-1 font-mono text-[11px] text-faint">
            settling…
          </p>
          <p className="mt-1.5 hidden text-xs leading-relaxed text-muted md:block">
            {locked ? "Esc frees the mouse." : "Click the scene to look."} WASD move · Space jump · Shift run · Click or E grab · click again to throw · right-click drops · wheel sets reach · Q spawn · B blast · V drive the buggy · P pause · 1–3 scenes
          </p>
        </div>
        {panel ? (
          <div data-ui className="pointer-events-auto rounded-lg border border-border bg-card/90 p-2.5 backdrop-blur-sm">
            {/* On a phone the panel covers the scene, so a station jump closes it. */}
            <LabControls onDrop={onDrop} onReset={onReset} onJump={() => window.innerWidth < 768 && setPanel(false)} />
          </div>
        ) : null}
      </header>

      <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <div className={"h-1.5 w-1.5 rounded-full " + (grabbing ? "bg-accent" : "bg-foreground/70")} />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden p-3 md:block">
        <StationCard />
      </div>

      <div
        className="absolute inset-0 z-0 touch-none md:hidden"
        aria-label="Look"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          lookRef.current.x = event.clientX;
          lookRef.current.y = event.clientY;
        }}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const dx = event.clientX - lookRef.current.x;
          const dy = event.clientY - lookRef.current.y;
          lookRef.current.x = event.clientX;
          lookRef.current.y = event.clientY;
          addLook(dx, dy, 0.0048);
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      />

      <div className="safe-bottom pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 md:hidden">
        <StationCard />
        <div className="flex items-end justify-between gap-3">
          <div className="pointer-events-auto">
            <Stick />
          </div>
          <div className="pointer-events-auto grid grid-cols-2 gap-2">
            <TapButton label={grabbing ? "Drop" : "Grab"} active={grabbing} onTap={() => sendTool("grab")} />
            <TapButton label="Throw" onTap={() => sendTool("throw")} />
            <HoldButton label="Run" onHold={(down) => (touch.sprint = down)} />
            <HoldButton label={driving ? "Brake" : "Jump"} onHold={(down) => (touch.jump = down)} />
          </div>
        </div>
      </div>
    </>
  );
}
