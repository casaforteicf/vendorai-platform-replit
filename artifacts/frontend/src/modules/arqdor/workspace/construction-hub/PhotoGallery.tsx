import React from "react";
import { photos } from "./constructionData";
import { statusClass, formatDate } from "./constructionUtils";

export function PhotoGallery() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Fotos da obra</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Registro visual</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-3">
        {photos.map((photo) => (
          <article key={photo.id} className="overflow-hidden rounded-[30px] border border-border bg-card shadow-sm">
            <div className="flex h-44 items-center justify-center bg-muted/40 text-sm font-semibold text-muted-foreground">Foto</div>
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-base font-semibold text-foreground">{photo.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{photo.area} • {formatDate(photo.date)}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(photo.status)}`}>{photo.status}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
