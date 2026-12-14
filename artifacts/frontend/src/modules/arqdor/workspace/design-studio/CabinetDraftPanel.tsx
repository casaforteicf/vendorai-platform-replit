import React, { useMemo, useState } from "react";
import type { InteriorEnvironment } from "./interior-environment";
import { generateCabinetDraft } from "../../shared/parametric-cabinet-core";
/** Local proof-of-concept only. No server save, stock reservation or manufacture approval. */
import type { Cabinet } from "./StudioDrawing";
export function CabinetDraftPanel({
  environment,
  value,
  change,
}: {
  environment: InteriorEnvironment;
  value: Cabinet;
  change: (v: Cabinet) => void;
}) {
  const {
    widthMm,
    heightMm,
    depthMm,
    shelfCount,
    doorCount,
    materialId,
    backMaterialId,
  } = value;
  const field =
    <K extends keyof Cabinet>(key: K) =>
    (n: Cabinet[K]) =>
      change({ ...value, [key]: n });
  const setWidth = field("widthMm"),
    setHeight = field("heightMm"),
    setDepth = field("depthMm"),
    setShelves = field("shelfCount"),
    setDoors = field("doorCount"),
    setMaterial = field("materialId"),
    setBackMaterial = field("backMaterialId");
  const [enabled, setEnabled] = useState(false);
  const result = useMemo(() => {
    if (!enabled) return null;
    if (Math.max(shelfCount, doorCount) > 100)
      return { draft: null, error: "Limite de 100 peças por campo." };
    try {
      return {
        draft: generateCabinetDraft({
          tenantId: "local-preview",
          projectId: environment.projectId || "unsaved-project",
          roomId: environment.roomId,
          furnitureId: "cabinet-preview",
          widthMm,
          heightMm,
          depthMm,
          panelThicknessMm: 18,
          shelfCount,
          doorCount,
          materialId,
          backThicknessMm: 6,
          backMaterialId,
        }),
        error: null,
      };
    } catch (e) {
      return {
        draft: null,
        error: e instanceof Error ? e.message : "Dados inválidos",
      };
    }
  }, [
    environment.projectId,
    environment.roomId,
    widthMm,
    heightMm,
    depthMm,
    shelfCount,
    doorCount,
    materialId,
    backMaterialId,
    enabled,
  ]);
  const numeric = (
    label: string,
    value: number,
    onChange: (n: number) => void,
    min: number,
    step = 1,
  ) => (
    <label className="block text-xs text-foreground">
      {label}
      <input
        className="mt-1 w-full rounded-lg border border-border bg-card p-2 text-sm"
        type="number"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
  return (
    <section
      className="rounded-2xl border border-violet-200 bg-card p-4"
      aria-label="Modelar armário paramétrico"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-semibold text-foreground">Armário paramétrico</h3>
        <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-800 dark:text-amber-300">
          Parâmetros incluídos no arquivo
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {numeric("Largura (mm)", widthMm, setWidth, 100)}
        {numeric("Altura (mm)", heightMm, setHeight, 100)}
        {numeric("Profundidade (mm)", depthMm, setDepth, 100)}
        {numeric("Prateleiras", shelfCount, setShelves, 0)}
        {numeric("Portas", doorCount, setDoors, 0)}
        <label className="block text-xs text-foreground">
          Material principal
          <input
            className="mt-1 w-full rounded-lg border p-2 text-sm"
            value={materialId}
            onChange={(e) => setMaterial(e.target.value)}
          />
        </label>
        <label className="block text-xs text-foreground">
          Material do fundo
          <input
            className="mt-1 w-full rounded-lg border p-2 text-sm"
            value={backMaterialId}
            onChange={(e) => setBackMaterial(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        onClick={() => setEnabled(true)}
        className="mt-3 rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white"
      >
        Gerar prévia das peças
      </button>
      {result?.error && (
        <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
          {result.error}
        </p>
      )}
      {result?.draft && (
        <div className="mt-3 space-y-2">
          <svg
            viewBox="0 0 360 230"
            role="img"
            aria-label="Elevação frontal esquemática do armário"
            className="h-48 w-full rounded-xl bg-muted/40"
          >
            <rect
              x="90"
              y="12"
              width="180"
              height="205"
              fill="#ede9fe"
              stroke="#6d28d9"
              strokeWidth="3"
            />
            {Array.from({ length: shelfCount }, (_, i) => (
              <line
                key={i}
                x1="95"
                x2="265"
                y1={16 + ((i + 1) * 195) / (shelfCount + 1)}
                y2={16 + ((i + 1) * 195) / (shelfCount + 1)}
                stroke="#a78bfa"
                strokeWidth="2"
              />
            ))}
            {Array.from({ length: Math.max(0, doorCount - 1) }, (_, i) => (
              <line
                key={i}
                x1={90 + ((i + 1) * 180) / doorCount}
                x2={90 + ((i + 1) * 180) / doorCount}
                y1="12"
                y2="217"
                stroke="#6d28d9"
              />
            ))}
          </svg>
          <p className="text-xs text-muted-foreground">
            Elevação esquemática sem ferragens, instalação, juntas ou
            tolerâncias.
          </p>
          <div className="max-h-48 overflow-y-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-muted/40">
                  <th className="p-2">Peça</th>
                  <th className="p-2">Qtd.</th>
                  <th className="p-2">Medidas (mm)</th>
                </tr>
              </thead>
              <tbody>
                {result.draft.parts.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="p-2">{p.name}</td>
                    <td className="p-2">{p.quantity}</td>
                    <td className="p-2">
                      {p.widthMm} × {p.lengthMm}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
