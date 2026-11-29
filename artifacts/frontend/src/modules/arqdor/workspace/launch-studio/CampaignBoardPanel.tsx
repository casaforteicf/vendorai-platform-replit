import React from "react";
import { campaigns } from "./launchData";
import { launchStatusClass, launchStatusLabel } from "./launchUtils";

export function CampaignBoardPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Campanhas</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Plano de captação e pilotos</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {campaigns.map((campaign) => (
          <article key={campaign.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{campaign.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{campaign.channel}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${launchStatusClass(campaign.status)}`}>
                {launchStatusLabel(campaign.status)}
              </span>
            </div>

            <div className="mt-5 rounded-3xl bg-muted/40 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Público</p>
              <p className="mt-1 text-sm leading-6 text-foreground">{campaign.audience}</p>
            </div>

            <div className="mt-3 rounded-3xl bg-violet-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Mensagem</p>
              <p className="mt-1 text-sm leading-6 text-violet-900">{campaign.message}</p>
            </div>

            <p className="mt-4 text-sm font-semibold text-foreground">KPI: {campaign.kpi}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
