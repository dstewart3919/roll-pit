import { useEffect, useRef } from "react";
import { registerStation, type Station } from "./store";

/** Register a station card for as long as the component is mounted. The latest closures are always used. */
export function useStation(station: Station) {
  const ref = useRef(station);
  ref.current = station;
  useEffect(() => {
    const proxy: Station = {
      ...ref.current,
      get controls() {
        return ref.current.controls;
      },
      readout: () => ref.current.readout?.() ?? [],
    };
    return registerStation(proxy);
  }, [station.id]);
}

export const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—");
