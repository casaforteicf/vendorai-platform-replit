import React, { useState } from "react";
import type { InteriorEnvironment } from "./interior-environment";
import { validateFurniturePlacement } from "../../shared/furniture-placement-2d";

import type { Block } from "./StudioDrawing";
export function FurniturePlacementPanel({
  environment,
  items,
  change,
}: {
  environment: InteriorEnvironment;
  items: Block[];
  change: (items: Block[]) => void;
}) {
  const [height, setHeight] = useState(900);
  const [message, setMessage] = useState("");
  const xs = environment.walls.flatMap((w) => [w.x1, w.x2]);
  const ys = environment.walls.flatMap((w) => [w.y1, w.y2]);
  const width = Math.round((Math.max(...xs) - Math.min(...xs)) * 1000);
  const depth = Math.round((Math.max(...ys) - Math.min(...ys)) * 1000);
  const ready =
    Number.isFinite(width) && Number.isFinite(depth) && width > 0 && depth > 0;
  const [x, setX] = useState(100),
    [y, setY] = useState(100);
  const [w, setW] = useState(1200),
    [d, setD] = useState(600);
  const roomItems = items.filter((i) => i.roomId === environment.roomId);
  function add() {
    if (!ready) {
      setMessage("Ambiente sem medidas.");
      return;
    }
    if (!Number.isFinite(height) || height <= 0) {
      setMessage("Altura inválida");
      return;
    }
    const item: Block = {
      id: crypto.randomUUID(),
      heightMm: height,
      roomId: environment.roomId,
      xMm: x,
      yMm: y,
      widthMm: w,
      depthMm: d,
      rotationDeg: 0,
    };
    try {
      const v = validateFurniturePlacement(
        { id: environment.roomId, widthMm: width, depthMm: depth },
        item,
        roomItems,
        20,
      );
      if (!v.valid) {
        setMessage(
          v.reason === "collision"
            ? "Interferência entre móveis"
            : "Fora dos limites",
        );
        return;
      }
      change([...items, item]);
      setMessage("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Erro de geometria");
    }
  }
  return (
    <section className="rounded-xl border bg-card p-4">
      <h3 className="font-semibold">Móveis na planta</h3>
      <p className="text-xs text-amber-700 dark:text-amber-300">
        Volumes incluídos no arquivo. Colisões 2D retangulares.
      </p>
      {ready ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["Altura (mm)", height, setHeight],
                ["X (mm)", x, setX],
                ["Y (mm)", y, setY],
                ["Largura (mm)", w, setW],
                ["Profundidade (mm)", d, setD],
              ] as const
            ).map(([label, value, change]) => (
              <label key={label} className="text-xs">
                {label}
                <input
                  type="number"
                  className="w-full rounded border p-2"
                  value={value}
                  onChange={(e) => change(Number(e.target.value))}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={add}
            className="mt-2 rounded bg-violet-700 px-3 py-2 text-sm text-white"
          >
            Inserir na planta
          </button>
          {items.map((i, j) => (
            <button
              key={i.id}
              className="m-2 underline"
              type="button"
              onClick={() => change(items.filter((b) => b !== i))}
            >
              Remover móvel {j + 1}
            </button>
          ))}
          <svg
            viewBox={"0 0 " + width + " " + depth}
            className="mt-3 w-full border"
            role="img"
            aria-label="Planta esquemática de móveis"
          >
            <rect
              width={width}
              height={depth}
              fill="#f8fafc"
              stroke="#334155"
              strokeWidth="12"
            />
            {roomItems.map((i) => (
              <rect
                key={i.id}
                x={i.xMm}
                y={i.yMm}
                width={i.widthMm}
                height={i.depthMm}
                fill="#ddd6fe"
                stroke="#6d28d9"
                strokeWidth="10"
              />
            ))}
          </svg>
        </>
      ) : (
        <p className="text-sm">Geometria do ambiente ainda indisponível.</p>
      )}
      {message && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {message}
        </p>
      )}
    </section>
  );
}
