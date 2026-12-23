import { useEffect, useRef } from "react";

const LEVELS = [0.4, 0.52, 0.64];
const FRAME_MS = 50;

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  return lerp(
    lerp(hash(x0, y0), hash(x0 + 1, y0), fx),
    lerp(hash(x0, y0 + 1), hash(x0 + 1, y0 + 1), fx),
    fy,
  );
}

function field(x: number, y: number, t: number): number {
  const a = noise(x + t * 0.16, y - t * 0.05);
  const b = noise(x * 2.02 + 19.2 - t * 0.04, y * 2.02 + 7.4 + t * 0.03);
  return a * 0.72 + b * 0.28;
}

type Point = { x: number; y: number };

function pointKey(x: number, y: number): number {
  return (Math.round(x * 2) << 16) ^ Math.round(y * 2);
}

function stitch(segments: [Point, Point][]): Point[][] {
  const adj = new Map<number, { point: Point; next: number[] }>();
  const link = (a: Point, b: Point) => {
    const ak = pointKey(a.x, a.y);
    const bk = pointKey(b.x, b.y);
    let na = adj.get(ak);
    let nb = adj.get(bk);
    if (!na) {
      na = { point: a, next: [] };
      adj.set(ak, na);
    }
    if (!nb) {
      nb = { point: b, next: [] };
      adj.set(bk, nb);
    }
    na.next.push(bk);
    nb.next.push(ak);
  };
  for (const [a, b] of segments) link(a, b);

  const used = new Set<string>();
  const edgeId = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const lines: Point[][] = [];

  const walk = (start: number, first: number) => {
    const line = [adj.get(start)!.point];
    let prev = start;
    let cur = first;
    used.add(edgeId(start, first));
    while (true) {
      line.push(adj.get(cur)!.point);
      const node = adj.get(cur)!;
      let next = -1;
      for (const candidate of node.next) {
        if (candidate !== prev && !used.has(edgeId(cur, candidate))) {
          next = candidate;
          break;
        }
      }
      if (next < 0) break;
      used.add(edgeId(cur, next));
      prev = cur;
      cur = next;
      if (cur === start) {
        line.push(adj.get(start)!.point);
        break;
      }
    }
    return line;
  };

  for (const [key, node] of adj) {
    for (const next of node.next) {
      if (!used.has(edgeId(key, next))) lines.push(walk(key, next));
    }
  }
  return lines;
}

function smooth(line: Point[]): Point[] {
  if (line.length < 3) return line;
  const closed = pointKey(line[0].x, line[0].y) === pointKey(line[line.length - 1].x, line[line.length - 1].y);
  const src = closed ? line.slice(0, -1) : line;
  const out: Point[] = [];
  if (!closed) out.push(src[0]);
  const last = closed ? src.length : src.length - 1;
  for (let i = 0; i < last; i++) {
    const a = src[i];
    const b = src[(i + 1) % src.length];
    out.push(
      { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 },
      { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 },
    );
  }
  if (!closed) out.push(src[src.length - 1]);
  else out.push(out[0]);
  return out;
}

function isLightScheme(): boolean {
  return document.documentElement.getAttribute("data-mantine-color-scheme") === "light";
}

export function ContourBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let running = true;
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let cell = 20;
    let values = new Float32Array(0);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      cell = width < 700 ? 22 : 18;
      cols = Math.ceil(width / cell) + 1;
      rows = Math.ceil(height / cell) + 1;
      values = new Float32Array(cols * rows);
    };

    const sample = (t: number) => {
      const scale = cell / 340;
      for (let y = 0; y < rows; y++) {
        const ny = y * scale;
        for (let x = 0; x < cols; x++) {
          values[y * cols + x] = field(x * scale, ny, t);
        }
      }
    };

    const drawLevel = (level: number) => {
      const segments: [Point, Point][] = [];
      for (let y = 0; y < rows - 1; y++) {
        for (let x = 0; x < cols - 1; x++) {
          const i = y * cols + x;
          const v00 = values[i];
          const v10 = values[i + 1];
          const v01 = values[i + cols];
          const v11 = values[i + cols + 1];
          const code =
            (v00 >= level ? 1 : 0) |
            (v10 >= level ? 2 : 0) |
            (v11 >= level ? 4 : 0) |
            (v01 >= level ? 8 : 0);
          if (code === 0 || code === 15) continue;

          const x0 = x * cell;
          const y0 = y * cell;
          const x1 = x0 + cell;
          const y1 = y0 + cell;
          const top = { x: x0 + cell * ((level - v00) / (v10 - v00 || 1e-6)), y: y0 };
          const right = { x: x1, y: y0 + cell * ((level - v10) / (v11 - v10 || 1e-6)) };
          const bottom = { x: x0 + cell * ((level - v01) / (v11 - v01 || 1e-6)), y: y1 };
          const left = { x: x0, y: y0 + cell * ((level - v00) / (v01 - v00 || 1e-6)) };

          switch (code) {
            case 1:
            case 14:
              segments.push([left, top]);
              break;
            case 2:
            case 13:
              segments.push([top, right]);
              break;
            case 3:
            case 12:
              segments.push([left, right]);
              break;
            case 4:
            case 11:
              segments.push([right, bottom]);
              break;
            case 6:
            case 9:
              segments.push([top, bottom]);
              break;
            case 7:
            case 8:
              segments.push([left, bottom]);
              break;
            case 5:
              segments.push([left, top], [right, bottom]);
              break;
            case 10:
              segments.push([top, right], [left, bottom]);
              break;
          }
        }
      }

      for (const raw of stitch(segments)) {
        const line = smooth(raw);
        if (line.length < 2) continue;
        ctx.moveTo(line[0].x, line[0].y);
        for (let i = 1; i < line.length; i++) ctx.lineTo(line[i].x, line[i].y);
      }
    };

    const draw = (t: number) => {
      const light = isLightScheme();
      ctx.fillStyle = light ? "#cfc8ba" : "#1e1e1e";
      ctx.fillRect(0, 0, width, height);
      sample(t);

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.35;

      for (let li = 0; li < LEVELS.length; li++) {
        ctx.beginPath();
        ctx.strokeStyle = light
          ? li === 1
            ? "rgba(122, 90, 0, 0.26)"
            : "rgba(122, 90, 0, 0.16)"
          : li === 1
            ? "rgba(255, 221, 0, 0.22)"
            : "rgba(255, 221, 0, 0.13)";
        drawLevel(LEVELS[li]);
        ctx.stroke();
      }
    };

    const start = performance.now();
    let lastDraw = 0;
    const tick = (now: number) => {
      if (!running) return;
      if (!reduceMotion.matches && now - lastDraw < FRAME_MS) {
        frame = requestAnimationFrame(tick);
        return;
      }
      lastDraw = now;
      const t = reduceMotion.matches ? 0.8 : (now - start) * 0.000032;
      draw(t);
      if (!reduceMotion.matches && !document.hidden) {
        frame = requestAnimationFrame(tick);
      }
    };

    const redraw = () => {
      cancelAnimationFrame(frame);
      resize();
      lastDraw = 0;
      tick(performance.now());
    };

    const onVisibility = () => {
      if (!document.hidden && !reduceMotion.matches) redraw();
    };

    resize();
    tick(performance.now());
    window.addEventListener("resize", redraw);
    document.addEventListener("visibilitychange", onVisibility);
    reduceMotion.addEventListener("change", redraw);
    const schemeWatch = new MutationObserver(redraw);
    schemeWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-mantine-color-scheme"],
    });

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", redraw);
      document.removeEventListener("visibilitychange", onVisibility);
      reduceMotion.removeEventListener("change", redraw);
      schemeWatch.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="contour-bg" aria-hidden="true" />;
}
