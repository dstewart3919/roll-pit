import { Component, useEffect, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import { lab, setLab, useLab } from "./store";
import { POISON } from "./safe";
import { clearToolCommands } from "./tools";

/**
 * Crash containment. Prevention lives in safe.ts (never touch a dead body). These are the
 * backstops for anything that still slips through:
 *
 * - WorldGuard, inside <Physics>: freeing a poisoned world throws, which would otherwise surface
 *   as a React error while the scene unmounts. The guard makes free() tolerate that.
 * - CrashGuard, outside the canvas: listens for Rapier's poison errors and rebuilds the scene
 *   with a fresh world. After three in 20 seconds it stops retrying and shows the error.
 * - SceneBoundary: a React error boundary around the canvas. It remounts once and reports.
 */

export function WorldGuard() {
  const { world } = useRapier();
  useEffect(() => {
    const w = world as unknown as { free: () => void; __guarded?: boolean };
    if (w.__guarded) return;
    const free = w.free.bind(w);
    w.free = () => {
      try {
        free();
      } catch (e) {
        console.warn("[lab] freeing a poisoned physics world:", String(e).slice(0, 120));
      }
    };
    w.__guarded = true;
  }, [world]);
  return null;
}

const recent: number[] = [];
let lastRecover = 0;

/** Rebuild the current scene with a fresh physics world. Returns false once retries are exhausted. */
export function recoverScene(reason: string): boolean {
  const now = performance.now();
  if (now - lastRecover < 600) return true; // already recovering, errors repeat every frame until the remount
  while (recent.length && now - recent[0]! > 20000) recent.shift();
  if (recent.length >= 3) {
    setLab({ fatal: reason, paused: true });
    return false;
  }
  recent.push(now);
  lastRecover = now;
  clearToolCommands();
  setLab({ epoch: lab.epoch + 1, grabbing: false, notice: "Physics restarted after an engine error. The scene was rebuilt." });
  console.warn("[lab] physics recovered from:", reason);
  return true;
}

export function CrashGuard() {
  const notice = useLab((s) => s.notice);
  const fatal = useLab((s) => s.fatal);

  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      const msg = String(e.error ?? e.message ?? "");
      if (POISON.test(msg)) {
        e.preventDefault();
        recoverScene(msg);
      }
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const msg = String(e.reason ?? "");
      if (POISON.test(msg)) recoverScene(msg);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setLab({ notice: null }), 4500);
    return () => window.clearTimeout(id);
  }, [notice]);

  return (
    <>
      {notice ? (
        <div role="status" className="pointer-events-none absolute top-24 left-1/2 z-40 -translate-x-1/2 rounded-md border border-border bg-card/95 px-3 py-2 text-xs text-foreground shadow-lg md:top-4">
          {notice}
        </div>
      ) : null}
      {fatal ? <FatalPanel message={fatal} /> : null}
    </>
  );
}

function FatalPanel({ message }: { message: string }) {
  return (
    <div role="alertdialog" aria-label="Physics error" className="absolute inset-0 z-50 flex items-center justify-center bg-background/80 p-6" data-ui>
      <div className="max-w-md rounded-lg border border-border bg-card p-5">
        <h2 className="text-base font-semibold">The physics engine stopped</h2>
        <p className="mt-2 text-sm text-muted">It hit the same error several times in a row, so the lab stopped retrying. Reloading starts clean.</p>
        <pre className="mt-3 max-h-32 overflow-auto rounded-sm bg-background p-2 font-mono text-[11px] text-faint whitespace-pre-wrap">{message.slice(0, 600)}</pre>
        <button type="button" data-ui className="mt-4 min-h-11 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    </div>
  );
}

type BoundaryState = { error: Error | null; key: number; retries: number };

/** Error boundary around the 3D canvas. One automatic remount, then a manual retry. */
export class SceneBoundary extends Component<{ children: (key: number) => ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null, key: 0, retries: 0 };

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("[lab] scene error:", error);
    if (this.state.retries < 1) {
      window.setTimeout(() => this.retry(true), 250);
    }
  }

  retry(auto = false) {
    clearToolCommands();
    setLab({ epoch: lab.epoch + 1, grabbing: false, notice: auto ? "The scene hit an error and was rebuilt." : null });
    this.setState((s) => ({ error: null, key: s.key + 1, retries: auto ? s.retries + 1 : 0 }));
  }

  render() {
    if (this.state.error) {
      if (this.state.retries < 1) return null;
      return (
        <div role="alertdialog" aria-label="Scene error" className="absolute inset-0 z-50 flex items-center justify-center bg-background p-6" data-ui>
          <div className="max-w-md rounded-lg border border-border bg-card p-5">
            <h2 className="text-base font-semibold">The scene stopped</h2>
            <pre className="mt-3 max-h-32 overflow-auto rounded-sm bg-background p-2 font-mono text-[11px] text-faint whitespace-pre-wrap">{String(this.state.error.message).slice(0, 600)}</pre>
            <div className="mt-4 flex gap-2">
              <button type="button" data-ui className="min-h-11 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground" onClick={() => this.retry(false)}>
                Rebuild scene
              </button>
              <button type="button" data-ui className="min-h-11 rounded-md border border-border px-4 text-sm" onClick={() => window.location.reload()}>
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children(this.state.key);
  }
}

/**
 * Adaptive quality: if frames average slower than 40 fps over two seconds, render at device
 * pixel ratio 1. On a phone that is the cheapest large saving, because fill rate dominates.
 * The first few seconds are ignored, while shaders compile.
 */
export function QualityGovernor() {
  const acc = useRef({ t: 0, n: 0, windows: 0 });
  useFrame((_, d) => {
    const a = acc.current;
    a.t += Math.min(d, 0.25);
    a.n += 1;
    if (a.t < 2) return;
    a.windows += 1;
    const avg = a.t / a.n;
    a.t = 0;
    a.n = 0;
    if (a.windows > 2 && avg > 1 / 40 && lab.quality === "high") {
      setLab({ quality: "low", notice: "Rendering at lower resolution to keep the frame rate up." });
    }
  });
  return null;
}
