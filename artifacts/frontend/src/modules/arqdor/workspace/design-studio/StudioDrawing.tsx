import React, { useState } from "react";
import type { InteriorEnvironment } from "./interior-environment";
import type { StudioDxfLayer } from "./DxfReferenceCanvas";
import type { FurnitureBounds } from "../../shared/furniture-placement-2d";
export const defaults = {
  widthMm: 1200,
  heightMm: 2200,
  depthMm: 600,
  shelfCount: 3,
  doorCount: 2,
  materialId: "MDF-18",
  backMaterialId: "MDF-6",
};
export type Cabinet = typeof defaults;
export type Block = FurnitureBounds & { heightMm: number };
export type Drawing = {
  version: 1;
  projectId: string;
  interior: InteriorEnvironment | null;
  items: Block[];
  cabinet: Cabinet;
  layers: StudioDxfLayer[];
};
export const empty = (projectId: string): Drawing => ({
  version: 1,
  projectId,
  interior: null,
  items: [],
  cabinet: defaults,
  layers: [],
});
export const maxBytes = 16000000;
export function readDrawing(raw: string, id: string): Drawing {
  const d: Drawing = JSON.parse(raw);
  const check = (ok: unknown) => {
    if (!ok) throw Error("Arquivo inválido ou incompatível.");
  };
  const num = (...values: number[]) =>
    values.every((x) => Number.isFinite(x) && Math.abs(x) < 1e10);
  const str = (v: unknown) => typeof v === "string";
  check(d?.version === 1);
  if (d.projectId !== id)
    throw Error("Abra o projeto de origem antes de importar este arquivo.");
  const r = d.interior,
    c = d.cabinet;
  check(
    Array.isArray(d.items) &&
      d.items.length <= 2000 &&
      Array.isArray(d.layers) &&
      d.layers.length <= 100,
  );
  if (r !== null) {
    check(
      (r.projectId ?? "") === id &&
        str(r.name) &&
        str(r.roomId) &&
        Array.isArray(r.walls) &&
        r.walls.length <= 500,
    );
    for (const w of r.walls)
      check(
        str(w.id) &&
          num(w.x1, w.y1, w.x2, w.y2, w.heightM, w.thicknessM) &&
          w.heightM > 0,
      );
  }
  for (const i of d.items)
    check(
      r &&
        i.roomId === r.roomId &&
        str(i.id) &&
        num(i.xMm, i.yMm, i.widthMm, i.depthMm, i.heightMm) &&
        Math.min(i.widthMm, i.depthMm, i.heightMm) > 0 &&
        i.rotationDeg === 0,
    );
  check(
    str(c.materialId) &&
      str(c.backMaterialId) &&
      num(c.widthMm, c.heightMm, c.depthMm, c.doorCount, c.shelfCount) &&
      Math.max(c.shelfCount, c.doorCount) <= 100,
  );
  let count = 0;
  for (const l of d.layers) {
    check(
      str(l.fileName) &&
        str(l.id) &&
        typeof l.visible === "boolean" &&
        l.reference.source === "DXF" &&
        l.reference.readyForManufacturing === false &&
        Array.isArray(l.reference.entities),
    );
    for (const e of l.reference.entities) {
      if (e.kind === "line") {
        check(num(e.x1, e.y1, e.x2, e.y2));
        count += 2;
      } else if (e.kind === "polyline") {
        check(Array.isArray(e.points) && e.points.every((p) => num(p.x, p.y)));
        count += e.points.length;
      } else {
        check(
          (e.kind === "circle" ||
            (e.kind === "arc" && num(e.startDeg, e.endDeg))) &&
            num(e.cx, e.cy, e.radius),
        );
        count += 65;
      }
      check(count <= 90000);
    }
  }
  return d;
}
export function RoomView({
  room,
  items,
}: {
  room: InteriorEnvironment;
  items: Block[];
}) {
  const [angle, turn] = useState(35),
    [plan, setPlan] = useState(false);
  const a = (angle * Math.PI) / 180,
    s = Math.sin(a),
    c = Math.cos(a);
  const point = (x: number, y: number, z: number) =>
    plan ? [x, y] : [x * c - y * s, (x * s + y * c) * 0.46 - z * 0.89];
  const faces: { pts: number[][]; color: string; order: number }[] = [];
  const rect = room.source === "new-room" && room.walls.length === 4 &&
    room.walls.every((wall,i) => {
      const next = room.walls[(i+1)%4];
      return wall.x2===next.x1 && wall.y2===next.y1 &&
        (i%2===0 ? wall.y1===wall.y2 : wall.x1===wall.x2);
    });
  if (rect) faces.push({pts:room.walls.map(w=>point(w.x1,w.y1,0)),color:"#e8dfcf",order:-2e10});
  for (const w of room.walls) {
    const { x1: x, y1: y, x2: u, y2: v, heightM: h } = w;
    if (rect && !plan && ((v-y)*s-(u-x)*c)>0) continue;
    faces.push({
      pts: plan
        ? [point(x, y, 0), point(u, v, 0)]
        : [point(x, y, 0), point(u, v, 0), point(u, v, h), point(x, y, h)],
      color: plan ? "none" : rect ? (x===u ? "#bccdc7" : "#edf3f0") : "#b6d9d2",
      order: -1e10,
    });
  }
  for (const i of items) {
    const x = i.xMm / 1000,
      y = i.yMm / 1000,
      u = x + i.widthMm / 1000,
      v = y + i.depthMm / 1000,
      h = i.heightMm / 1000;
    const corners = [
      [x, y],
      [u, y],
      [u, v],
      [x, v],
    ];
    const top = corners.map(([p, q]) => point(p, q, h));
    const order = ((x + u) * s) / 2 + ((y + v) * c) / 2;
    if (!plan)
      corners.forEach(([p, q], j) => {
        const k = (j + 1) % 4,
          [b, t] = corners[k];
        if ((p + b - x - u) * s + (q + t - y - v) * c > 0)
          faces.push({
            pts: [top[j], top[k], point(b, t, 0), point(p, q, 0)],
            color: j % 2 ? "#418c78" : "#286556",
            order,
          });
      });
    faces.push({ pts: top, color: "#93d6b9", order });
  }
  const pts = faces.flatMap((f) => f.pts),
    xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  if (!pts.length) return <p>Ambiente sem geometria.</p>;
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  return (
    <section className="aq-view rounded-xl border p-3">
      <button
        type="button"
        className="rounded bg-emerald-800 px-4 py-2 text-white"
        onClick={() => setPlan(!plan)}
      >
        {plan ? "Ver em 3D" : "Ver planta 2D"}
      </button>
      {!plan && (
        <label className="ml-4">
          Girar{" "}
          <input
            type="range"
            min="0"
            max="360"
            value={angle}
            onChange={(e) => turn(+e.target.value)}
          />{" "}
          {angle}°
        </label>
      )}
      <svg
        aria-label={plan ? "Planta" : "Vista volumétrica"}
        className="w-full h-80"
        viewBox={[x - 0.25, y - 0.25, w + 0.5, h + 0.5].join(" ")}
      >
        {faces
          .sort((a, b) => a.order - b.order)
          .map((f, j) => (
            <polygon
              key={j}
              points={f.pts.map((p) => p.join(",")).join(" ")}
              fill={f.color}
              fillOpacity={!rect && f.order < -1e9 ? 0.32 : 1}
              stroke="#184f43"
              vectorEffect="non-scaling-stroke"
              strokeWidth={plan && f.order===-1e10 ? 5 : 1}
            />
          ))}
      </svg>
      {items.length>0 && <small>
        Volumes esquemáticos dos móveis inseridos. O armário é dimensionado
        separadamente.
      </small>}
    </section>
  );
}
