import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { vec2, type Mode, type Solver } from "@rollpit/physics-core";
import {
  DEFAULT_SETTINGS,
  MODES,
  PRESET,
  STEP,
  applyShape,
  buildReadout,
  createSim,
  disarm,
  forecasts,
  hitsMover,
  launch,
  modeInfo,
  phaseOf,
  stepSim,
  type Readout,
  type Settings,
  type Sim,
  type Verdict,
} from "@rollpit/physics-core/sim2d";

const { fromAngle } = vec2;
import { drawStage, screenToWorld, viewOf } from "./draw-stage";

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

function shapeValue(mode: Mode, shape: number): string {
  const spec = modeInfo(mode).shape;
  if (spec.unit === "rad") return `${shape.toFixed(2)} rad`;
  return `${Math.round(shape)} px`;
}

function verdictLabel(v: Verdict): string {
  if (v === "tunnels") return "Tunnels";
  if (v === "hits") return "Hits";
  return "Misses";
}

function verdictClass(v: Verdict): string {
  if (v === "tunnels") return "text-danger";
  if (v === "hits") return "text-foreground";
  return "text-muted";
}

export function sentence(r: Readout): string {
  if (r.phase !== "idle") {
    if (r.liveTunneled) return "Tunneled. The sample landed past the surface without overlapping it.";
    if (r.n) return "Contact. The body was pushed out along the normal.";
    return "In flight. No contact on the last step.";
  }
  if (r.discrete === "tunnels" && r.continuous === "hits") {
    const t = r.t == null ? "" : ` at t = ${fmt(r.t)}`;
    return `Discrete steps over the surface. Continuous stops${t}.`;
  }
  if (r.discrete === "hits" && r.continuous === "hits") {
    return "Both solvers hit. This step is shorter than the contact span.";
  }
  if (r.discrete === "misses" && r.continuous === "misses") return "This aim misses the primitive.";
  if (r.discrete === "tunnels") return "Discrete tunnels. Continuous finds no contact either.";
  return "The solvers disagree. Step through it, or widen the obstacle.";
}

function publish(sim: Sim, settings: Settings, view: Readout) {
  const w = window as unknown as { __contact?: unknown };
  w.__contact = {
    mode: sim.mode,
    solver: settings.solver,
    phase: view.phase,
    discrete: view.discrete,
    continuous: view.continuous,
    tunneled: view.liveTunneled || (view.phase === "idle" && view.discrete === "tunnels"),
    sentence: sentence(view),
  };
}

export function Workbench({ onBack }: { onBack: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim>(createSim("radius"));
  const [mode, setMode] = useState<Mode>("radius");
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [readout, setReadout] = useState<Readout>(() => buildReadout(createSim("radius"), DEFAULT_SETTINGS));
  const drag = useRef<"mover" | "aim" | null>(null);
  const fireRef = useRef<() => void>(() => {});
  const resetRef = useRef<() => void>(() => {});

  function push(sim: Sim, next: Settings = settingsRef.current) {
    const view = buildReadout(sim, next);
    setReadout(view);
    publish(sim, next, view);
  }

  useEffect(() => {
    applyShape(simRef.current, settings.shape);
  }, [settings.shape, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let alive = true;
    let raf = 0;
    let acc = 0;
    let last = performance.now();
    let pushed = 0;
    let lastPhase = phaseOf(simRef.current);

    const loop = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const sim = simRef.current;
      const current = settingsRef.current;
      if (sim.running) {
        acc += dt * current.playback;
        let guard = 0;
        while (acc >= STEP && guard < 5) {
          stepSim(sim, STEP, current);
          acc -= STEP;
          guard += 1;
        }
      }
      drawStage(canvas, sim, sim.launched ? null : forecasts(sim, current));
      const phase = phaseOf(sim);
      if (now - pushed > 80 || phase !== lastPhase) {
        lastPhase = phase;
        pushed = now;
        const view = buildReadout(sim, current);
        setReadout(view);
        publish(sim, current, view);
      }
      raf = requestAnimationFrame(loop);
    };

    loop(performance.now());

    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      if (e.code === "Space") {
        e.preventDefault();
        fireRef.current();
      } else if (e.key === "r" || e.key === "R") {
        resetRef.current();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  function worldAt(e: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return screenToWorld(e.clientX - rect.left, e.clientY - rect.top, viewOf(rect.width, rect.height));
  }

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const sim = simRef.current;
    const p = worldAt(e);
    disarm(sim);
    if (hitsMover(sim, p)) drag.current = "mover";
    else {
      drag.current = "aim";
      const dx = p.x - sim.mover.p.x;
      const dy = p.y - sim.mover.p.y;
      if (dx * dx + dy * dy > 9) sim.mover.aim = Math.atan2(dy, dx);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    push(sim);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return;
    const sim = simRef.current;
    const p = worldAt(e);
    if (drag.current === "mover") {
      sim.mover.p = { x: Math.min(360, Math.max(20, p.x)), y: Math.min(200, Math.max(28, p.y)) };
      sim.trail = [{ p: { ...sim.mover.p }, gap: false }];
    } else {
      const dx = p.x - sim.mover.p.x;
      const dy = p.y - sim.mover.p.y;
      if (dx * dx + dy * dy > 9) sim.mover.aim = Math.atan2(dy, dx);
    }
  }

  function onPointerUp() {
    drag.current = null;
    push(simRef.current);
  }

  function chooseMode(next: Mode) {
    const preset = PRESET[next];
    const settingsNext = { ...settingsRef.current, speed: preset.speed, shape: preset.shape };
    settingsRef.current = settingsNext;
    setSettings(settingsNext);
    setMode(next);
    simRef.current = createSim(next);
    push(simRef.current, settingsNext);
  }

  function patch(partial: Partial<Settings>) {
    const settingsNext = { ...settingsRef.current, ...partial };
    settingsRef.current = settingsNext;
    setSettings(settingsNext);
    if (partial.shape != null) applyShape(simRef.current, partial.shape);
    if (!simRef.current.launched) push(simRef.current, settingsNext);
  }

  function onPrimary() {
    const sim = simRef.current;
    if (!sim.launched) launch(sim, settingsRef.current);
    else sim.running = !sim.running;
    push(sim);
  }

  function onStep() {
    const sim = simRef.current;
    const current = settingsRef.current;
    if (!sim.launched) {
      sim.mover.v = fromAngle(sim.mover.aim, current.speed);
      sim.launched = true;
      sim.tunneled = false;
      sim.time = 0;
      sim.trail = [{ p: { ...sim.mover.p }, gap: false }];
      sim.first = null;
      sim.last = null;
      sim.dots = [];
    }
    sim.running = true;
    stepSim(sim, STEP, current);
    sim.running = false;
    push(sim);
  }

  function onReset() {
    const preset = PRESET[modeRef.current];
    const settingsNext = { ...settingsRef.current, speed: preset.speed, shape: preset.shape };
    settingsRef.current = settingsNext;
    setSettings(settingsNext);
    simRef.current = createSim(modeRef.current);
    push(simRef.current, settingsNext);
  }

  fireRef.current = onPrimary;
  resetRef.current = onReset;

  const info = modeInfo(mode);
  const primary = readout.phase === "idle" ? "Fire" : readout.phase === "running" ? "Pause" : "Resume";

  return (
    <div className="h-dvh overflow-y-auto bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-6xl flex-col lg:min-h-dvh lg:flex-row">
        <section className="flex min-w-0 flex-1 flex-col gap-4 px-4 pt-4 pb-4 lg:px-6 lg:pt-6">
          <header className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-faint">Narrowphase · physics-core collision2d</p>
                <h1 className="text-xl font-semibold tracking-tight">Contact</h1>
              </div>
              <button type="button" onClick={onBack} className="h-10 rounded-sm border border-border bg-card px-3 text-sm text-foreground">
                3D Lab
              </button>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex min-w-0 flex-1 flex-col gap-2">
                <span className="text-xs font-medium text-muted">Mode</span>
                <select
                  className="h-11 w-full rounded-sm border border-border bg-card px-3 text-sm text-foreground"
                  value={mode}
                  onChange={(e) => chooseMode(e.target.value as Mode)}
                >
                  {MODES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-col gap-2 sm:w-64">
                <span className="text-xs font-medium text-muted" id="solver-label">
                  Solver
                </span>
                <div role="radiogroup" aria-labelledby="solver-label" className="flex rounded-md bg-card p-1">
                  {(["discrete", "continuous"] as Solver[]).map((id) => {
                    const on = settings.solver === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={
                          "h-11 flex-1 rounded-sm text-sm font-medium transition-colors duration-150 motion-reduce:transition-none " +
                          (on ? "bg-accent text-accent-foreground" : "text-muted")
                        }
                        onClick={() => patch({ solver: id })}
                      >
                        {id === "discrete" ? "Discrete" : "Continuous"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <p className="text-sm leading-normal text-muted" data-result="true">
              {sentence(readout)}
            </p>
            {readout.phase === "idle" ? (
              <ul className="flex flex-col gap-1">
                <li className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted">Discrete</span>
                  <span className={verdictClass(readout.discrete)}>{verdictLabel(readout.discrete)}</span>
                </li>
                <li className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted">Continuous</span>
                  <span className={verdictClass(readout.continuous)}>{verdictLabel(readout.continuous)}</span>
                </li>
              </ul>
            ) : null}
          </header>

          <div className="overflow-hidden rounded-lg border border-border bg-background">
            <div className="aspect-video w-full">
              <canvas
                ref={canvasRef}
                className="block h-full w-full touch-none"
                role="img"
                aria-label="Collision preview"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
            </div>
          </div>
          <p className="text-xs text-faint">
            Dots are discrete samples. The steel line is the continuous path. Drag the body to move it, or the
            empty field to aim.
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="h-11 rounded-sm bg-accent px-4 text-sm font-medium text-accent-foreground"
              onClick={onPrimary}
            >
              {primary}
            </button>
            <button
              type="button"
              className="h-11 rounded-sm border border-border bg-card px-4 text-sm font-medium text-foreground"
              onClick={onStep}
            >
              Step
            </button>
            <button
              type="button"
              className="h-11 rounded-sm border border-border bg-card px-4 text-sm font-medium text-foreground"
              onClick={onReset}
            >
              Reset
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Slider
              label="Launch speed"
              value={settings.speed}
              min={400}
              max={10000}
              step={50}
              display={`${Math.round(settings.speed)} px/s`}
              onChange={(speed) => patch({ speed })}
            />
            <Slider
              label={info.shape.label}
              value={settings.shape}
              min={info.shape.min}
              max={info.shape.max}
              step={info.shape.step}
              display={shapeValue(mode, settings.shape)}
              onChange={(shape) => patch({ shape })}
            />
            <Slider
              label="Substeps"
              value={settings.substeps}
              min={1}
              max={8}
              step={1}
              display={`${Math.round(settings.substeps)} · ${fmt(readout.sample)} px`}
              onChange={(substeps) => patch({ substeps })}
            />
            <Slider
              label="Playback"
              value={settings.playback}
              min={0.05}
              max={1}
              step={0.01}
              display={`${settings.playback.toFixed(2)}×`}
              onChange={(playback) => patch({ playback })}
            />
            <Slider
              label="Restitution"
              value={settings.restitution}
              min={0}
              max={1}
              step={0.05}
              display={settings.restitution.toFixed(2)}
              onChange={(restitution) => patch({ restitution })}
            />
            <Slider
              label="Gravity"
              value={settings.gravity}
              min={0}
              max={2400}
              step={20}
              display={`${Math.round(settings.gravity)}`}
              onChange={(gravity) => patch({ gravity })}
            />
          </div>
        </section>

        <aside className="flex w-full flex-col gap-5 border-t border-border px-4 py-5 lg:w-80 lg:border-t-0 lg:border-l lg:px-5 lg:py-6">
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">This step</h2>
            <p className="text-sm leading-normal text-muted">{info.blurb}</p>
          </div>
          <div className="flex flex-col gap-1 font-mono text-xs leading-normal text-faint">
            {info.formula.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <Row k="Feature" v={readout.feature || "—"} />
            <Row k="Normal" v={readout.n ? `${fmt(readout.n.x)}, ${fmt(readout.n.y)}` : "—"} />
            {readout.dots.slice(0, 8).map((d, i) => (
              <Row key={`${d.k}-${i}`} k={d.k} v={fmt(d.v)} />
            ))}
          </div>
          <p className="text-xs leading-normal text-faint">
            Fixed 60 Hz step. Substeps are the expensive way to stop a tunnel. Continuous solves the time of
            impact and does not need them.
          </p>
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <p className="flex items-baseline justify-between gap-4 text-sm">
      <span className="text-muted">{k}</span>
      <span className="font-mono text-xs tabular-nums text-foreground">{v}</span>
    </p>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex flex-col gap-2">
      <span className="flex items-baseline justify-between gap-3 text-xs font-medium text-muted">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-foreground">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}
