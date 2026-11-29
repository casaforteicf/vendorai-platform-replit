import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type PieceStatus = { code: string; label: string; tone: string };
type PieceAction = { code: string; label: string; enabled: boolean; reason?: string };
type Piece = {
  id: string;
  tipo: string;
  canal: string;
  temaSugerido: string;
  status: PieceStatus;
  media: "pending" | "processing" | "ready" | "failed";
  action: PieceAction;
  createdAt?: string | null;
  publishedAt?: string | null;
  failureReason?: string | null;
};

const FUNNEL: Array<{ code: string; label: string }> = [
  { code: "planned", label: "Planejado" },
  { code: "authorized", label: "Liberado" },
  { code: "producing", label: "Em produção" },
  { code: "in_review", label: "Em revisão" },
  { code: "approved", label: "Aprovado" },
  { code: "scheduled", label: "Agendado" },
  { code: "published", label: "Publicado" },
];

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("vendorai_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function MarketingDiagnosticsPanel({ tenantId }: { tenantId: string }) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [pieceAttribution, setPieceAttribution] = useState<Array<{ pieceId: string; temaSugerido: string | null; canal: string | null; tipo: string | null; leads: number; won: number; revenue: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    if (!tenantId) return;
    setLoading(true);
    setError("");
    try {
      const [piecesResponse, attributionResponse] = await Promise.all([
        fetch(`/api/tenants/${tenantId}/marketing/pieces`, { headers: authHeaders(), cache: "no-store" }),
        fetch(`/api/tenants/${tenantId}/marketing/attribution-pieces`, { headers: authHeaders(), cache: "no-store" }),
      ]);
      if (!piecesResponse.ok) throw new Error(`HTTP ${piecesResponse.status}`);
      const body = await piecesResponse.json() as { pieces?: Piece[] };
      setPieces(Array.isArray(body.pieces) ? body.pieces : []);
      const attributionBody = attributionResponse.ok
        ? await attributionResponse.json() as { pieces?: Array<{ pieceId: string; temaSugerido: string | null; canal: string | null; tipo: string | null; leads: number; won: number; revenue: number }> }
        : {};
      setPieceAttribution(Array.isArray(attributionBody.pieces) ? attributionBody.pieces : []);
    } catch {
      setError("Não foi possível carregar o diagnóstico. Atualize para tentar de novo.");
      setPieces([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  const counts = new Map<string, number>();
  for (const piece of pieces) counts.set(piece.status.code, (counts.get(piece.status.code) ?? 0) + 1);
  const totalFunnel = FUNNEL.reduce((sum, stage) => sum + (counts.get(stage.code) ?? 0), 0);
  const failures = pieces.filter((piece) => piece.status.code === "failed" || piece.media === "failed");
  const publishedWithCycle = pieces.filter((piece) => piece.status.code === "published" && piece.createdAt && piece.publishedAt);
  const averageCycleDays = publishedWithCycle.length > 0
    ? publishedWithCycle.reduce((sum, piece) => {
        const start = new Date(piece.createdAt!).getTime();
        const end = new Date(piece.publishedAt!).getTime();
        return sum + Math.max(0, (end - start) / 86_400_000);
      }, 0) / publishedWithCycle.length
    : null;

  const reasonCounts = new Map<string, number>();
  for (const piece of failures) {
    const reason = (piece.failureReason ?? "").trim();
    const label = reason
      ? reason.length > 90 ? `${reason.slice(0, 87)}…` : reason
      : piece.media === "failed" ? "Mídia final não gerada" : "Falha de produção";
    reasonCounts.set(label, (reasonCounts.get(label) ?? 0) + 1);
  }
  const topReasons = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const blocked = pieces.filter((piece) => piece.action.code === "wait" && piece.media !== "ready");

  if (!tenantId) return null;

  return (
    <Card className="mb-3">
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            <p className="text-sm font-semibold">Diagnóstico do Marketing</p>
            <Badge variant="outline" className="text-[10px]">{pieces.length} peça(s)</Badge>
          </div>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`mr-1 h-3 w-3 ${loading ? "animate-spin" : ""}`} />Atualizar
          </Button>
        </div>

        {error ? <p className="text-xs text-destructive">{error}</p> : null}

        {loading && pieces.length === 0 ? (
          <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />Calculando funil…
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {FUNNEL.map((stage) => {
                const value = counts.get(stage.code) ?? 0;
                const share = totalFunnel > 0 ? Math.round((value / totalFunnel) * 100) : 0;
                return (
                  <div key={stage.code} className="rounded-lg border bg-background px-2.5 py-2">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{stage.label}</p>
                    <p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p>
                    <div className="mt-1 h-1 w-full rounded bg-muted">
                      <div className="h-1 rounded bg-primary" style={{ width: `${share}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${failures.length ? "border-red-500/30/30 bg-red-500/15/10 text-red-700 dark:text-red-300 dark:text-red-300 dark:text-red-300" : "border-border text-muted-foreground"}`}>
                <AlertTriangle className="h-3 w-3" />{failures.length} falha(s)
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-muted-foreground">
                {blocked.length} aguardando mídia
              </span>
              {averageCycleDays !== null ? (
                <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-muted-foreground">
                  Tempo médio até publicar: <strong className="text-foreground">{averageCycleDays.toFixed(1)} dia(s)</strong>
                </span>
              ) : null}
              <span className="text-muted-foreground">Clique em “Atualizar” após uma produção para ver o funil mudar.</span>
            </div>

            {pieceAttribution.length > 0 ? (
              <div className="rounded-lg border bg-background px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Peças que geraram negócios</p>
                <div className="mt-1 divide-y text-[11px]">
                  {pieceAttribution.slice(0, 5).map((row) => (
                    <div key={row.pieceId} className="flex items-center justify-between gap-2 py-0.5">
                      <span className="min-w-0 truncate text-muted-foreground">
                        {row.temaSugerido || row.pieceId}{row.canal ? ` · ${row.canal}` : ""}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {row.leads} lead(s) · {row.won} venda(s) · {row.revenue.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">Ligação pelo utm_content do link publicado (peça → lead → negócio).</p>
              </div>
            ) : null}

            {topReasons.length > 0 ? (
              <div className="rounded-lg border bg-background px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Top motivos de falha</p>
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {topReasons.map(([reason, count]) => (
                    <li key={reason} className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-muted-foreground">{reason}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {failures.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-red-500/30/30 bg-red-500/15/10/40 p-2">
                {failures.slice(0, 5).map((piece) => (
                  <div key={piece.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-800 dark:text-red-300 dark:text-red-200 dark:text-red-300">
                    <span className="min-w-0 truncate"><strong>{piece.temaSugerido}</strong> · {piece.tipo} · {piece.canal}</span>
                    <span className="shrink-0">{piece.status.label} · mídia {piece.media}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
