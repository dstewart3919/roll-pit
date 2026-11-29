import { Suspense, useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Canvas } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { ACESFilmicToneMapping } from "three";
import { addLook, bindInput, clearInput, installProbe, resetLook } from "./input";
import { Hud } from "./hud";
import { PitWorld } from "./world";

export function Rollpit() {
  const [locked, setLocked] = useState(false);
  const [debug, setDebug] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [dropSignal, setDropSignal] = useState(0);

  useEffect(() => bindInput(), []);
  useEffect(() => installProbe(), []);
  useEffect(() => {
    document.getElementById("boot")?.remove();
  }, []);
  useEffect(() => {
    const move = (event: MouseEvent) => {
      if (document.pointerLockElement) addLook(event.movementX, event.movementY, 0.0022);
    };
    const sync = () => setLocked(document.pointerLockElement != null);
    window.addEventListener("mousemove", move);
    document.addEventListener("pointerlockchange", sync);
    return () => {
      window.removeEventListener("mousemove", move);
      document.removeEventListener("pointerlockchange", sync);
    };
  }, []);

  function lock(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-ui]")) return;
    const canvas = event.currentTarget.querySelector("canvas");
    if (canvas && document.pointerLockElement !== canvas) canvas.requestPointerLock();
  }

  function reset() {
    clearInput();
    resetLook();
    setDropSignal(0);
    setEpoch((n) => n + 1);
  }

  return (
    <main className="pit" onPointerDown={lock} onContextMenu={(event) => event.preventDefault()}>
      <Canvas
        className="absolute inset-0"
        shadows
        dpr={[1, 1.5]}
        camera={{ fov: 58, near: 0.08, far: 90, position: [0, 3.6, 17] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.toneMapping = ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.08;
        }}
      >
        <color attach="background" args={["#0c0e12"]} />
        <fog attach="fog" args={["#0c0e12", 20, 48]} />
        <Suspense fallback={null}>
          <Physics
            key={epoch}
            gravity={[0, -18, 0]}
            colliders={false}
            debug={debug}
            timeStep={1 / 60}
            numSolverIterations={6}
          >
            <PitWorld key={epoch} dropSignal={dropSignal} />
          </Physics>
        </Suspense>
      </Canvas>
      <Hud
        locked={locked}
        debug={debug}
        onDrop={() => setDropSignal((n) => n + 1)}
        onToggleDebug={() => setDebug((v) => !v)}
        onReset={reset}
      />
    </main>
  );
}
