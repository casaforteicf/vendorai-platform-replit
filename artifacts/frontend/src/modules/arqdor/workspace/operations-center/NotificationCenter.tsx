import React from "react";
import { notifications } from "./operationsData";
import { formatDate, notificationClass } from "./operationsUtils";

export function NotificationCenter() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Notification Center</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Alertas do sistema</h2>

      <div className="mt-5 space-y-3">
        {notifications.map((notification) => (
          <article key={notification.id} className="rounded-3xl bg-muted/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{notification.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{notification.module} • {formatDate(notification.date)}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${notificationClass(notification.type)}`}>{notification.type}</span>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{notification.description}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
