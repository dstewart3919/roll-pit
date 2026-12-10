import { Suspense, useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Canvas } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { ACESFilmicToneMapping } from "three";
import { addLook, bindInput, clearInput, installProbe, resetLook } from "./input";
import { Hud } from "./hud";
import { Arena, PitScene, SpinMeter, TINTS, disposeTex, stripeTexture } from "./world";
import { PillPlayer } from "./player";
import { ForcesScene } from "./stations/forces";
import { toggleDrive } from "./stations/vehicle";
import { MechanicsScene } from "./stations/mechanics";
import { BASE_DT, GRAVITY_PRESETS, SOLVER_ITERATIONS } from "../lab/config";
import { lab, setLab, useLab, type SceneId } from "../lab/store";
import { BlastTool, GrabTool, GravityWaker, Spawner, TimeDriver, clearToolCommands, sendTool } from "../lab/tools";
import { CrashGuard, QualityGovernor, SceneBoundary, WorldGuard } from "../lab/guard";
import { clearBodyCache } from "../lab/bodies";

const SCENE_KEYS: Record<string, SceneId> = { Digit1: "pit", Digit2: "forces", Digit3: "mechanics" };

export function Rollpit({ onContact }: { onContact: () => void }) {
  const [locked, setLocked] = useState(false);
  const [dropSignal, setDropSignal] = useState(0);
  const scene = useLab((s) => s.scene);
  const epoch = useLab((s) => s.epoch);
  const gravity = useLab((s) => s.gravity);
  const paused = useLab((s) => s.paused);
  const timeScale = useLab((s) => s.timeScale);
  const colliders = useLab((s) => s.colliders);
  const quality = useLab((s) => s.quality);
  const stripes = useMemo(() => TINTS.map(stripeTexture), []);

  useEffect(() => () => disposeTex(stripes), [stripes]);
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
    const wheel = (event: WheelEvent) => {
      if (!lab.grabbing) return;
      sendTool(event.deltaY < 0 ? "farther" : "nearer");
    };
    const keys = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const sc = SCENE_KEYS[event.code];
      if (sc) setLab({ scene: sc, epoch: lab.epoch + 1 });
      else if (event.code === "KeyE") sendTool("grab");
      else if (event.code === "KeyF") sendTool("throw");
      else if (event.code === "KeyQ") sendTool("spawn");
      else if (event.code === "KeyB") sendTool("blast");
      else if (event.code === "KeyP") setLab({ paused: !lab.paused });
      else if (event.code === "Period") setLab({ paused: true, stepNonce: lab.stepNonce + 1 });
      else if (event.code === "KeyC") setLab({ colliders: !lab.colliders });
      else if (event.code === "KeyR") reset();
      else if (event.code === "KeyV" && lab.scene === "mechanics") toggleDrive();
      else if (event.code === "KeyG") {
        const i = GRAVITY_PRESETS.findIndex((p) => p.g === lab.gravity);
        setLab({ gravity: GRAVITY_PRESETS[(i + 1) % GRAVITY_PRESETS.length]!.g });
      }
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("wheel", wheel, { passive: true });
    window.addEventListener("keydown", keys);
    document.addEventListener("pointerlockchange", sync);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", keys);
      document.removeEventListener("pointerlockchange", sync);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    clearBodyCache();
    clearToolCommands();
  }, [scene, epoch]);

  function onPointer(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-ui]")) return;
    const canvas = event.currentTarget.querySelector("canvas");
    if (canvas && document.pointerLockElement !== canvas) {
      canvas.requestPointerLock();
      return;
    }
    // Pointer locked: left click grabs, or throws what is held. Right click drops.
    if (event.button === 0) sendTool(lab.grabbing ? "throw" : "grab");
    else if (event.button === 2) sendTool("drop");
  }

  function reset() {
    clearInput();
    resetLook();
    setDropSignal(0);
    setLab({ epoch: lab.epoch + 1, grabbing: false });
  }

  // At 1× the Physics component steps itself and interpolates. Paused or in slow motion, TimeDriver owns the clock.
  const selfStepping = !paused && timeScale === 1;

  return (
    <main className="pit" onPointerDown={onPointer} onContextMenu={(event) => event.preventDefault()}>
      <SceneBoundary>
        {(canvasKey) => (
      <Canvas
        key={canvasKey}
        className="absolute inset-0"
        shadows
        dpr={quality === "low" ? 1 : [1, 1.5]}
        camera={{ fov: 58, near: 0.08, far: 90, position: [0, 3.6, 17] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.toneMapping = ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.08;
          // Renderer stats for diagnostics and the perf tests: draw calls, live geometries and textures.
          (window as unknown as { __labDebug?: unknown }).__labDebug = { info: () => ({ ...gl.info.render, ...gl.info.memory, programs: gl.info.programs?.length ?? 0 }) };
        }}
      >
        <color attach="background" args={["#0c0e12"]} />
        <QualityGovernor />
        <fog attach="fog" args={["#0c0e12", 22, 52]} />
        <Suspense fallback={null}>
          <Physics
            key={`${scene}-${epoch}`}
            gravity={[0, -gravity, 0]}
            colliders={false}
            debug={colliders}
            timeStep={BASE_DT * timeScale}
            paused={!selfStepping}
            numSolverIterations={SOLVER_ITERATIONS}
          >
            <WorldGuard />
            <TimeDriver />
            <GravityWaker g={gravity} />
            <Arena />
            {scene === "pit" ? <PitScene dropSignal={dropSignal} stripes={stripes} /> : null}
            {scene === "forces" ? <ForcesScene /> : null}
            {scene === "mechanics" ? <MechanicsScene /> : null}
            <Spawner />
            <GrabTool />
            <BlastTool />
            <PillPlayer />
            <SpinMeter />
          </Physics>
        </Suspense>
      </Canvas>
        )}
      </SceneBoundary>
      <CrashGuard />
      <Hud locked={locked} onDrop={() => setDropSignal((n) => n + 1)} onReset={reset} onContact={onContact} />
    </main>
  );
}
