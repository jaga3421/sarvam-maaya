"use client";

import { useEffect, useRef } from "react";
import { JOINTS, MOVES, RUN, SLUMP, blend, sample, solve } from "./poses";
import { FRAGMENT, VERTEX } from "./shader";

const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Where the figure stands in each fold: x and y as a share of the screen, then size.
const WIDE = [[0.64, 0.45, 0.88], [0.74, 0.68, 0.98], [0.74, 0.47, 0.8]];
const TALL = [[0.5, 0.62, 0.5], [0.55, 0.86, 0.6], [0.5, 0.7, 0.46]];
// A phone with little height, as with the bars of its browser: the words and buttons need the lower half.
const SHORT = [[0.5, 0.71, 0.4], ...TALL.slice(1)];

function compile(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  console.error("Figure shader failed", gl.getProgramInfoLog(program));
  return null;
}

export function Mover() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl2", { alpha: true, antialias: false, powerPreference: "high-performance" });
    if (!canvas || !gl) return;
    const program = compile(gl);
    if (!program) return;

    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    const u = Object.fromEntries(["size", "view", "time", "yaw", "edges", "j"].map((n) => [n, gl.getUniformLocation(program, n)]));

    const folds = [...document.querySelectorAll<HTMLElement>("[data-fold]")];
    const button = document.querySelector<HTMLElement>("[data-next-move]");
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const joints = new Float32Array(JOINTS * 3);

    let frame = 0, last = 0, time = 0, slow = 0, quality = 1;
    let pointer = 0, turn = 0, move = 0, previous = 0, change = 1;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = canvas;
      // Cap the pixel count: the shader costs the same per pixel on every screen.
      const scale = Math.min(devicePixelRatio, Math.sqrt(1_500_000 / (w * h))) * quality;
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const draw = (now: number) => {
      frame = 0;
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      if (!still.matches && last && now - last < 200) {
        slow = now - last > 24 ? slow + 1 : Math.max(0, slow - 0.5);
        if (slow > 24 && quality > 0.45) { quality *= 0.8; slow = 0; resize(); }
      }
      last = now;
      if (!still.matches) time += dt;

      const h = canvas.clientHeight, w = canvas.clientWidth;
      const tops = folds.map((f) => f.getBoundingClientRect().top);
      const toTwo = smooth((innerHeight * 0.85 - tops[1]) / (innerHeight * 0.75));
      const toThree = smooth((innerHeight * 0.85 - tops[2]) / (innerHeight * 0.75));

      change = Math.min(1, change + (still.matches ? 1 : dt * 2.2));
      const a = sample(RUN, time + 0.2), b = sample(SLUMP, time);
      const c0 = sample(MOVES[previous], time + 0.25), c1 = sample(MOVES[move], time + 0.25);
      const eased = smooth(change);
      const c = { pose: blend(c0.pose, c1.pose, eased), hop: mix(c0.hop, c1.hop, eased) };
      const pose = blend(blend(a.pose, b.pose, toTwo), c.pose, toThree);
      solve(pose, mix(mix(a.hop, b.hop, toTwo), c.hop, toThree), joints);

      const place = w >= 760 ? WIDE : h < 740 ? SHORT : TALL;
      const view = [0, 1, 2].map((i) => mix(mix(place[0][i], place[1][i], toTwo), place[2][i], toThree));
      turn += (pointer - turn) * Math.min(1, dt * 5);
      const base = mix(mix(0.85 + Math.sin(time * 0.35) * 0.3, 0.7, toTwo), Math.sin(time * 0.4) * 0.35, toThree);
      const yaw = base + turn + (1 - eased) * Math.PI * 2;

      const ratio = canvas.height / h;
      gl.uniform2f(u.size, canvas.width, canvas.height);
      gl.uniform3f(u.view, view[0], view[1], view[2]);
      gl.uniform1f(u.time, time);
      gl.uniform1f(u.yaw, yaw);
      gl.uniform2f(u.edges, tops[1] * ratio, tops[2] * ratio);
      gl.uniform3fv(u.j, joints);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!still.matches) schedule();
    };
    const schedule = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(draw); };

    const onResize = () => { resize(); schedule(); };
    const onPointer = (e: PointerEvent) => { pointer = (e.clientX / innerWidth - 0.5) * 0.9; };
    const onMove = () => { previous = move; move = (move + 1) % MOVES.length; change = 0; schedule(); };
    const onVisible = () => { last = 0; schedule(); };

    resize();
    schedule();
    addEventListener("resize", onResize);
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    still.addEventListener("change", schedule);
    button?.addEventListener("click", onMove);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("resize", onResize);
      removeEventListener("scroll", schedule);
      removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisible);
      still.removeEventListener("change", schedule);
      button?.removeEventListener("click", onMove);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
    };
  }, []);

  return <canvas ref={ref} className="mover" aria-hidden="true" />;
}
