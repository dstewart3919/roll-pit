import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Box, Plus, RotateCcw } from "lucide-react";
import { readout, touch, addLook } from "./input";
import { PILL_HEIGHT, PILL_WIDTH } from "./tune";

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

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    point(event);
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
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
      className="relative h-32 w-32 touch-none rounded-full border border-border bg-card/80"
      onPointerDown={down}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) point(event);
      }}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div
        className="absolute top-1/2 left-1/2 h-14 w-14 rounded-full bg-accent"
        style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
      />
    </div>
  );
}

function HoldButton({
  label,
  onHold,
}: {
  label: string;
  onHold: (down: boolean) => void;
}) {
  return (
    <button
      type="button"
      data-ui
      className="min-h-12 min-w-16 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground"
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

export function Hud({
  locked,
  debug,
  onDrop,
  onToggleDebug,
  onReset,
}: {
  locked: boolean;
  debug: boolean;
  onDrop: () => void;
  onToggleDebug: () => void;
  onReset: () => void;
}) {
  const statRef = useRef<HTMLParagraphElement>(null);
  const lookRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const id = window.setInterval(() => {
      const el = statRef.current;
      if (!el) return;
      const stance = readout.grounded ? "on the floor" : "in the air";
      el.textContent = `${readout.speed.toFixed(1)} m/s · ${stance} · spin ${readout.spin.toFixed(1)} · ${readout.balls} balls`;
    }, 120);
    return () => window.clearInterval(id);
  }, []);

  const width = PILL_WIDTH.toFixed(2);
  const height = PILL_HEIGHT.toFixed(2);

  return (
    <>
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 p-3">
        <div data-ui className="pointer-events-auto rounded-lg border border-border bg-card/90 px-3 py-2 backdrop-blur-sm md:max-w-xl md:p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-base leading-tight font-semibold tracking-wide md:text-lg">Roll Pit</h1>
            <div className="flex gap-2">
              <button
                type="button"
                data-ui
                aria-label="Drop balls"
                onClick={onDrop}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md bg-accent px-3 text-sm font-medium text-accent-foreground"
              >
                <Plus className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">Drop</span>
              </button>
              <button
                type="button"
                data-ui
                aria-label="Show colliders"
                aria-pressed={debug}
                onClick={onToggleDebug}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-foreground"
              >
                <Box className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">Colliders</span>
              </button>
              <button
                type="button"
                data-ui
                aria-label="Reset"
                onClick={onReset}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-sm text-foreground"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                <span className="hidden md:inline">Reset</span>
              </button>
            </div>
          </div>
          <p className="mt-1 hidden text-sm text-muted md:block">
            The gold ring is hollow and pinned. A hit spins it freely, then it eases back. Push the wall spring.
          </p>
          <p className="mt-1 font-mono text-xs text-faint">
            pill {width} × {height} m · hinge · mesh · cylinder · cone · sensor · ccd
          </p>
          <p ref={statRef} className="mt-1 font-mono text-xs text-muted">
            settling…
          </p>
          <p className="mt-2 hidden text-sm text-foreground md:block">
            {locked ? "Esc releases the mouse." : "Click the pit to look."} WASD moves, Space jumps, Shift runs.
            A strafes left, D strafes right.
          </p>
          <p className="mt-1 text-xs text-muted md:hidden">Drag the right side to look. Stick walks, jump and run sit on the right.</p>
        </div>
      </header>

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
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
      />

      <div className="safe-bottom pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-3 md:hidden">
        <div className="pointer-events-auto">
          <Stick />
        </div>
        <div className="pointer-events-auto flex flex-col gap-2">
          <HoldButton label="Run" onHold={(down) => (touch.sprint = down)} />
          <HoldButton label="Jump" onHold={(down) => (touch.jump = down)} />
        </div>
      </div>
    </>
  );
}
