import React from "react";
import { materials } from "./specificationData";

export function MaterialLibrary() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Materiais</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Biblioteca técnica</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Material</th>
              <th className="px-4 py-3">Fabricante</th>
              <th className="px-4 py-3">Coleção</th>
              <th className="px-4 py-3">Acabamento</th>
              <th className="px-4 py-3">Preço</th>
              <th className="px-4 py-3">Prazo</th>
              <th className="px-4 py-3">Estoque</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {materials.map((material) => (
              <tr key={material.id}>
                <td className="px-4 py-4 font-medium text-foreground">{material.name}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.manufacturer}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.collection}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.finish}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.price}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.leadTime}</td>
                <td className="px-4 py-4 text-muted-foreground">{material.stock}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
