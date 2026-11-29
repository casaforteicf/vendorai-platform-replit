import React from "react";
import { onboardingSteps } from "./launchData";
import { launchStatusClass, launchStatusLabel } from "./launchUtils";

export function OnboardingPlanPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Onboarding</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Implantação assistida do primeiro cliente</h2>

      <div className="mt-8 grid gap-4 xl:grid-cols-5">
        {onboardingSteps.map((step, index) => (
          <article key={step.id} className="rounded-[28px] border border-border bg-muted/40 p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-sm font-semibold text-white">
                {index + 1}
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${launchStatusClass(step.status)}`}>
                {launchStatusLabel(step.status)}
              </span>
            </div>

            <p className="mt-4 text-base font-semibold text-foreground">{step.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{step.owner} • {step.duration}</p>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">{step.output}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
