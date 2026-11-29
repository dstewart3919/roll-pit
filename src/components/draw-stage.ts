import { oobbCorners } from "../lib/collision/oobb";
import { planeFromAngle } from "../lib/collision/plane";
import { add, mul, perp, type V } from "../lib/collision/vec";
import { WORLD_H, WORLD_W } from "../lib/sim/constants";
import type { Forecast } from "../lib/sim/engine";
import type { ContactEvent, Sim } from "../lib/sim/scenes";

export type View = { scale: number; ox: number; oy: number; cssW: number; cssH: number };

export function viewOf(cssW: number, cssH: number): View {
  const scale = Math.min(cssW / WORLD_W, cssH / WORLD_H) || 1;
  return {
    scale,
    ox: (cssW - WORLD_W * scale) / 2,
    oy: (cssH - WORLD_H * scale) / 2,
    cssW,
    cssH,
  };
}

export function screenToWorld(sx: number, sy: number, view: View): V {
  return {
    x: (sx - view.ox) / view.scale,
    y: WORLD_H - (sy - view.oy) / view.scale,
  };
}

type Ink = { fg: string; muted: string; faint: string; accent: string; danger: string; bg: string };

function ink(): Ink {
  const s = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    fg: pick("--color-foreground", "#f4f4f5"),
    muted: pick("--color-muted", "#a1a1aa"),
    faint: pick("--color-faint", "#71717a"),
    accent: pick("--color-accent", "#d5dbe3"),
    danger: pick("--color-danger", "#b55248"),
    bg: pick("--color-background", "#0a0a0b"),
  };
}

function worldTransform(ctx: CanvasRenderingContext2D, view: View, dpr: number) {
  ctx.setTransform(
    dpr * view.scale,
    0,
    0,
    -dpr * view.scale,
    dpr * view.ox,
    dpr * (view.oy + WORLD_H * view.scale),
  );
}

function poly(ctx: CanvasRenderingContext2D, pts: V[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function circle(ctx: CanvasRenderingContext2D, p: V, r: number) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
}

function drawMover(ctx: CanvasRenderingContext2D, sim: Sim, p: V) {
  if (sim.mode === "aabb" || sim.mode === "oobb") {
    poly(ctx, oobbCorners({ p, hx: sim.mover.hx, hy: sim.mover.hy, rot: sim.mover.rot }));
  } else {
    circle(ctx, p, sim.mover.r);
  }
}

function strokeShape(ctx: CanvasRenderingContext2D, sim: Sim, p: V, color: string, alpha: number, width: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  drawMover(ctx, sim, p);
  ctx.stroke();
  ctx.restore();
}

function drawTrail(
  ctx: CanvasRenderingContext2D,
  sim: Sim,
  trail: { p: V; gap: boolean }[],
  color: string,
  danger: string,
  width: number,
  ghosts: boolean,
) {
  if (trail.length < 2) return;
  ctx.save();
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.moveTo(trail[0].p.x, trail[0].p.y);
  for (let i = 1; i < trail.length; i++) {
    if (trail[i].gap) {
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = danger;
      ctx.moveTo(trail[i - 1].p.x, trail[i - 1].p.y);
      ctx.lineTo(trail[i].p.x, trail[i].p.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.moveTo(trail[i].p.x, trail[i].p.y);
    } else {
      ctx.lineTo(trail[i].p.x, trail[i].p.y);
    }
  }
  ctx.stroke();
  ctx.restore();
  if (!ghosts) return;
  for (let i = 1; i < trail.length; i++) {
    strokeShape(ctx, sim, trail[i].p, trail[i].gap ? danger : color, trail[i].gap ? 0.9 : 0.45, width);
  }
}

function drawStatic(ctx: CanvasRenderingContext2D, sim: Sim, colors: Ink, width: number, hot: string) {
  ctx.save();
  ctx.lineWidth = width;
  ctx.strokeStyle = colors.fg;
  ctx.fillStyle = "rgba(244,244,245,0.07)";
  if (sim.mode === "radius") {
    for (const c of sim.circles) {
      circle(ctx, c.p, c.r);
      ctx.fill();
      ctx.stroke();
    }
  } else if (sim.mode === "aabb" || sim.mode === "oobb") {
    for (const b of sim.boxes) {
      poly(ctx, oobbCorners(b));
      ctx.fill();
      ctx.stroke();
    }
  } else if (sim.mode === "plane") {
    const plane = planeFromAngle(sim.planeP, sim.planeAng);
    const t = perp(plane.n);
    const a = add(sim.planeP, mul(t, -420));
    const b = add(sim.planeP, mul(t, 420));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    const tip = add(sim.planeP, mul(plane.n, 28));
    ctx.beginPath();
    ctx.moveTo(sim.planeP.x, sim.planeP.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
  } else {
    for (const tri of sim.tris) {
      poly(ctx, [tri.a, tri.b, tri.c]);
      ctx.fill();
    }
    for (const e of sim.edges) {
      ctx.strokeStyle = hot && e.id === hot ? colors.accent : colors.fg;
      ctx.globalAlpha = hot && e.id === hot ? 1 : 0.8;
      ctx.beginPath();
      ctx.moveTo(e.a.x, e.a.y);
      ctx.lineTo(e.b.x, e.b.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawNormal(ctx: CanvasRenderingContext2D, ev: ContactEvent, color: string, width: number) {
  const tip = add(ev.point, mul(ev.n, 26));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(ev.point.x, ev.point.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ev.point.x, ev.point.y, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawStage(
  canvas: HTMLCanvasElement,
  sim: Sim,
  preview: { discrete: Forecast; continuous: Forecast } | null,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(1, rect.width);
  const cssH = Math.max(1, rect.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.floor(cssW * dpr);
  const bh = Math.floor(cssH * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const view = viewOf(cssW, cssH);
  const colors = ink();
  const width = 2 / view.scale;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, cssW, cssH);

  worldTransform(ctx, view, dpr);
  ctx.strokeStyle = "rgba(244,244,245,0.14)";
  ctx.lineWidth = 1 / view.scale;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 25) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD_H);
  }
  for (let y = 0; y <= WORLD_H; y += 25) {
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD_W, y);
  }
  ctx.stroke();

  const hot = sim.first?.feature || sim.last?.feature || preview?.continuous.first?.feature || "";
  drawStatic(ctx, sim, colors, width, hot);

  if (!sim.launched && preview) {
    drawTrail(ctx, sim, preview.continuous.trail, colors.accent, colors.danger, width, false);
    drawTrail(ctx, sim, preview.discrete.trail, colors.muted, colors.danger, width, true);
    if (preview.continuous.first?.kind === "hit") drawNormal(ctx, preview.continuous.first, colors.accent, width);
    const aim = add(sim.mover.p, { x: Math.cos(sim.mover.aim) * 34, y: Math.sin(sim.mover.aim) * 34 });
    ctx.save();
    ctx.strokeStyle = colors.fg;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(sim.mover.p.x, sim.mover.p.y);
    ctx.lineTo(aim.x, aim.y);
    ctx.stroke();
    ctx.restore();
  } else {
    drawTrail(ctx, sim, sim.trail, colors.muted, colors.danger, width, false);
    if (sim.last && sim.last.kind === "hit") drawNormal(ctx, sim.last, colors.accent, width);
  }

  ctx.save();
  ctx.fillStyle = "rgba(213,219,227,0.22)";
  ctx.strokeStyle = colors.fg;
  ctx.lineWidth = width * 1.3;
  drawMover(ctx, sim, sim.mover.p);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const showTunnel = sim.tunneled || (!sim.launched && preview?.discrete.tunneled);
  if (showTunnel) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = colors.danger;
    ctx.font = '12px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillText(sim.launched ? "Tunneled" : "Discrete tunnel", view.ox + 12, view.oy + 20);
  }
}
