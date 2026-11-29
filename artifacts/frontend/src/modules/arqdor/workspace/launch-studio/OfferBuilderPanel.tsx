import React from "react";
import { offerPackages } from "./launchData";
import { launchStatusClass, launchStatusLabel } from "./launchUtils";

export function OfferBuilderPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Oferta</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Pacotes comerciais do ARQDOR.ai</h2>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {offerPackages.map((offer) => (
          <article key={offer.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold text-foreground">{offer.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{offer.target}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${launchStatusClass(offer.status)}`}>
                {launchStatusLabel(offer.status)}
              </span>
            </div>

            <div className="mt-5 rounded-3xl bg-muted p-5 text-white">
              <p className="text-sm text-muted-foreground">Mensalidade</p>
              <p className="mt-1 text-3xl font-semibold">{offer.price}</p>
              <p className="mt-3 text-sm text-muted-foreground">Implantação: {offer.setup}</p>
            </div>

            <p className="mt-5 text-sm leading-6 text-muted-foreground">{offer.promise}</p>

            <div className="mt-5 space-y-2">
              {offer.included.map((item) => (
                <div key={item} className="rounded-2xl bg-muted/40 px-4 py-3 text-sm font-medium text-foreground">
                  {item}
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
