import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import type { OfferPageRevisionConfig } from "@workspace/db";
import offerPagesRouter, { publicOfferPagesRouter } from "./offer_pages";

const brand = {
  brandKitId: "kit-1",
  brandKitUpdatedAt: null,
  identityState: "approved" as const,
  logoAssetId: null,
  logoUrl: null,
  palette: ["#0E7490"],
  primaryColor: "#0E7490",
  secondaryColor: "#155E75",
  accentColor: "#0F766E",
  typography: { headline: "Playfair Display", body: "Inter" },
  toneOfVoice: ["acolhedor"],
  approvedAt: "2026-12-01T00:00:00.000Z",
  mediaAssetIds: [],
  contact: { whatsapp: "5555999990000", label: "AJ Termas" },
  officialContactSource: "whatsapp_connection",
};

const config: OfferPageRevisionConfig = {
  pageType: "pacote_completo",
  offer: {
    title: "Pacote Tiradentes 2027",
    description: "Hospedagem e café da manhã.",
    price: "R$ 1.890,00",
    startDate: "2027-04-18",
    endDate: "2027-04-21",
    inclusions: ["Café da manhã"],
    conditions: ["Sujeito a disponibilidade"],
  },
  brand,
  fieldSources: { title: "pacote" },
  manualFields: [],
  cta: { label: "Reservar", destination: "https://wa.me/5555999990000", channel: "whatsapp", reference: "ref-1" },
  generatedBy: "deterministic",
};

function basePage() {
  return {
    id: "page-1",
    tenant_id: "tenant-1",
    name: "Pacote Tiradentes 2027",
    slug: "pacote-tiradentes-2027",
    status: "draft",
    page_type: "pacote_completo",
    source_type: "manual",
    source_id: null,
    source_version: null,
    offer_data: config.offer,
    field_sources: {},
    brand_snapshot: brand,
    draft_revision_id: "rev-1",
    published_revision_id: null as string | null,
    published_at: null as Date | null,
    created_at: new Date("2026-12-01T00:00:00.000Z"),
    updated_at: new Date("2026-12-01T00:00:00.000Z"),
  };
}

function baseRevision(state = "approved") {
  return {
    id: "rev-1",
    tenant_id: "tenant-1",
    page_id: "page-1",
    revision_number: 1,
    kind: "preview",
    state,
    config,
    html: "<html>preview</html>",
    validation: {
      ok: true,
      blockers: [],
      warnings: [],
      checks: {
        essential: { ok: true, missing: [] },
        contrast: { ok: true, ratio: 5, foreground: "#FFFFFF", background: "#0E7490" },
        mobile: { ok: true, issues: [] },
        cta: { ok: true, destination: "https://wa.me/5555999990000", issues: [] },
        brand: { state: "approved", ok: true, issues: [] },
      },
      validatedAt: "2026-12-01T00:00:00.000Z",
    },
    parent_revision_id: null as string | null,
    created_by_user_id: null as string | null,
    approved_at: new Date("2026-12-01T00:00:00.000Z") as Date | null,
    published_at: null as Date | null,
    created_at: new Date("2026-12-01T00:00:00.000Z"),
  };
}

function makeApp(user: Record<string, unknown> = { tenantId: "tenant-1", platformRole: "tenant_admin", userFunction: "administrador" }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { user: unknown }).user = user;
    next();
  });
  app.use(offerPagesRouter);
  return app;
}

describe("rotas de página de oferta", () => {
  let page: ReturnType<typeof basePage>;
  let revisions: Array<ReturnType<typeof baseRevision>>;

  beforeEach(() => {
    page = basePage();
    revisions = [baseRevision()];
    vi.spyOn(pool, "connect").mockResolvedValue({
      query: (sql: string, params?: unknown[]) => (pool.query as unknown as (sql: string, params?: unknown[]) => Promise<unknown>)(sql, params),
      release: vi.fn(),
    } as never);
    vi.spyOn(pool, "query").mockImplementation((async (sql: string, params?: unknown[]) => {
      const text = String(sql).replace(/\s+/g, " ").trim();
      if (/FROM offer_pages p JOIN offer_page_revisions r/i.test(text)) {
        const published = revisions.find((row) => row.kind === "published");
        if (!published || page.status !== "published") return { rowCount: 0, rows: [] };
        return {
          rowCount: 1,
          rows: [{ tenant_id: "tenant-1", slug: page.slug, name: page.name, status: page.status, published_revision_id: published.id, html: published.html, published_at: new Date(), config }],
        };
      }
      if (/FROM offer_pages WHERE tenant_id = \$1 AND id = \$2/i.test(text)) {
        return { rowCount: 1, rows: [page] };
      }
      if (/FROM offer_page_revisions WHERE tenant_id = \$1 AND page_id = \$2 AND id = \$3/i.test(text)) {
        const found = revisions.find((row) => row.id === params?.[2] && row.page_id === params?.[1]);
        return { rowCount: found ? 1 : 0, rows: found ? [found] : [] };
      }
      if (/SELECT COALESCE\(MAX\(revision_number\)/i.test(text)) {
        return { rowCount: 1, rows: [{ next: Math.max(...revisions.map((row) => row.revision_number)) + 1 }] };
      }
      if (/INSERT INTO offer_page_revisions/i.test(text)) {
        const row = {
          ...baseRevision(),
          id: `rev-${revisions.length + 1}`,
          page_id: String(params?.[1]),
          revision_number: Number(params?.[2]),
          kind: String(params?.[3]),
          state: String(params?.[4]),
          config: JSON.parse(String(params?.[5])),
          html: String(params?.[6]),
          validation: JSON.parse(String(params?.[7])),
          parent_revision_id: params?.[8] == null ? null : String(params[8]),
          created_by_user_id: params?.[9] == null ? null : String(params[9]),
          approved_at: params?.[10] == null ? null : new Date(String(params[10])),
          published_at: params?.[11] == null ? null : new Date(String(params[11])),
          created_at: new Date(),
        };
        revisions.push(row);
        return { rowCount: 1, rows: [row] };
      }
      if (/UPDATE offer_page_revisions SET html = \$3/i.test(text)) {
        const row = revisions.find((item) => item.id === params?.[1]);
        if (!row) return { rowCount: 0, rows: [] };
        row.html = String(params?.[2]);
        row.validation = JSON.parse(String(params?.[3]));
        row.config = JSON.parse(String(params?.[4]));
        row.state = "approved";
        row.approved_at = new Date();
        return { rowCount: 1, rows: [row] };
      }
      if (/UPDATE offer_pages SET draft_revision_id = \$3/i.test(text)) {
        page.draft_revision_id = String(params?.[2]);
        return { rowCount: 1, rows: [page] };
      }
      if (/UPDATE offer_page_revisions SET state = 'superseded'/i.test(text)) {
        for (const row of revisions) {
          if (row.kind === "published" && row.id !== params?.[2]) row.state = "superseded";
        }
        return { rowCount: 1, rows: [] };
      }
      if (/UPDATE offer_pages SET status = 'published'/i.test(text)) {
        page.status = "published";
        page.published_revision_id = String(params?.[2]);
        page.published_at = new Date();
        return { rowCount: 1, rows: [page] };
      }
      return { rowCount: 0, rows: [] };
    }) as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publica a prévia aprovada criando uma revisão publicada separada", async () => {
    const response = await request(makeApp())
      .post("/tenants/tenant-1/offer-pages/page-1/publish")
      .send({ revisionId: "rev-1" });
    expect(response.status).toBe(201);
    expect(response.body.publishedRevision.kind).toBe("published");    expect(response.body.publicPath).toBe("/oferta/pacote-tiradentes-2027");
    expect(revisions).toHaveLength(2);
    expect(revisions[0]?.kind).toBe("preview");
    expect(revisions[0]?.state).toBe("approved");
    expect(revisions[1]?.kind).toBe("published");
    expect(page.status).toBe("published");
    expect(page.published_revision_id).toBe("rev-2");
  });

  it("aprova uma prévia válida e a mantém como prévia (sem publicar)", async () => {
    revisions[0]!.state = "draft";
    const response = await request(makeApp())
      .post("/tenants/tenant-1/offer-pages/page-1/revisions/rev-1/approve")
      .send({});
    expect(response.status).toBe(200);
    expect(response.body.revision.state).toBe("approved");
    expect(page.status).toBe("draft");
    expect(page.published_revision_id).toBeNull();
    expect(revisions[0]?.kind).toBe("preview");
  });

  it("exige administrador do tenant para aprovar", async () => {
    revisions[0]!.state = "draft";
    const response = await request(makeApp({ tenantId: "tenant-1", platformRole: "user", userFunction: "vendedor" }))
      .post("/tenants/tenant-1/offer-pages/page-1/revisions/rev-1/approve")
      .send({});
    expect(response.status).toBe(403);
  });

  it("recusa publicar uma prévia que não foi aprovada", async () => {
    revisions[0]!.state = "draft";
    const response = await request(makeApp())
      .post("/tenants/tenant-1/offer-pages/page-1/publish")
      .send({ revisionId: "rev-1" });
    expect(response.status).toBe(422);
    expect(response.body.error).toContain("aprovada");
    expect(revisions).toHaveLength(1);
  });

  it("exige administrador do tenant para publicar", async () => {
    const response = await request(makeApp({ tenantId: "tenant-1", platformRole: "user", userFunction: "vendedor" }))
      .post("/tenants/tenant-1/offer-pages/page-1/publish")
      .send({ revisionId: "rev-1" });
    expect(response.status).toBe(403);
  });

  it("serve a página publicada sem autenticação", async () => {
    page.status = "published";
    revisions.push({ ...baseRevision("published"), id: "rev-pub", kind: "published", html: "<html>publicado</html>" });
    const app = express();
    app.use(publicOfferPagesRouter);
    const response = await request(app).get("/public/offer-pages/pacote-tiradentes-2027");
    expect(response.status).toBe(200);
    expect(response.text).toContain("publicado");
  });

  it("não serve prévia nem página não publicada na rota pública", async () => {
    const app = express();
    app.use(publicOfferPagesRouter);
    const response = await request(app).get("/public/offer-pages/pacote-tiradentes-2027");
    expect(response.status).toBe(404);
  });

  it("bloqueia acesso a outra página de outro tenant", async () => {
    const response = await request(makeApp({ tenantId: "tenant-2", platformRole: "user", userFunction: "administrador" }))
      .post("/tenants/tenant-1/offer-pages/page-1/publish")
      .send({ revisionId: "rev-1" });
    expect(response.status).toBe(403);
  });
});
