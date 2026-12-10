import { useEffect, useMemo } from "react";

type Disposable = { dispose: () => void };

/**
 * useMemo for GPU resources. React Three Fiber disposes geometries and materials it creates from
 * JSX, but not objects built by hand and passed in as props or primitives. Those leaked on every
 * scene switch: 24 geometries and 2 textures per Pit → Forces → Mechanics cycle, which a phone's
 * WebGL context eventually cannot hold.
 */
export function useDisposable<T extends Disposable>(make: () => T, deps: unknown[] = []): T {
  const value = useMemo(make, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

/** Dispose a three.js line or mesh together with its geometry and material(s). */
export function disposeObject(o: { geometry?: Disposable; material?: Disposable | Disposable[] }) {
  o.geometry?.dispose();
  if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
  else o.material?.dispose();
}
