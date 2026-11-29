import React from "react";
import type { PurchaseRequest } from "./procurementTypes";
import { currency, formatDate, priorityClass, statusClass } from "./procurementUtils";

export function PurchaseRequestInspector({ request }: { request: PurchaseRequest }) {
  return (
    <aside className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Solicitação selecionada</p>
      <h3 className="mt-1 text-lg font-semibold text-foreground">{request.code}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{request.itemName}</p>

      <div className="mt-5 flex flex-wrap gap-2">
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(request.status)}`}>{request.status}</span>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${priorityClass(request.priority)}`}>{request.priority}</span>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <Info label="Ambiente" value={request.environment} />
        <Info label="Disciplina" value={request.discipline} />
        <Info label="Fornecedor" value={request.supplierSuggestion} />
        <Info label="Origem" value={request.requestedBy} />
        <Info label="Qtd." value={`${request.quantity} ${request.unit}`} />
        <Info label="Valor" value={currency(request.estimatedValue)} />
        <Info label="Prazo alvo" value={formatDate(request.targetDate)} />
        <Info label="Projeto" value={request.project} />
      </div>

      <div className="mt-5 rounded-3xl bg-violet-50 p-4">
        <p className="text-sm font-semibold text-violet-950">Leitura IA</p>
        <p className="mt-1 text-xs leading-5 text-violet-700">{request.aiNote}</p>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        {["Cotar", "Aprovar", "Gerar pedido", "Receber"].map((action, index) => (
          <button
            key={action}
            type="button"
            className={[
              "rounded-2xl px-3 py-3 text-xs font-semibold transition",
              index === 2 ? "bg-muted text-white hover:bg-violet-700" : "bg-muted/40 text-foreground hover:bg-violet-50 hover:text-violet-700",
            ].join(" ")}
          >
            {action}
          </button>
        ))}
      </div>
    </aside>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted/40 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-semibold text-foreground">{value}</p>
    </div>
  );
}
