import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Loader2, Webhook } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Bloco de configuração do Lead Ads da Meta dentro da Central de Conexões.
 *
 * A tela lista "Lead Ads" como planejado, mas o backend já recebe o webhook.
 * Sem este bloco o operador não tem onde copiar a URL e o verify token, e acaba
 * testando a URL na mão (o que sempre devolve 400/403).
 */
export function MetaLeadAdsSetup({ tenantId }: { tenantId: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiado, setCopiado] = useState<"url" | "token" | null>(null);

  const url = "https://app.appvendorai.com/api/webhooks/meta/leadgen";

  const carregar = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      const bearer = localStorage.getItem("vendorai_token");
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
      const resposta = await fetch(`/api/tenants/${encodeURIComponent(tenantId)}/agent-config`, { headers, cache: "no-store" });
      if (resposta.ok) {
        const corpo = await resposta.json() as { metaVerifyToken?: string | null };
        setToken(corpo.metaVerifyToken?.trim() || null);
      }
    } catch {
      setToken(null);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { void carregar(); }, [carregar]);

  async function copiar(valor: string, qual: "url" | "token") {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(qual);
      window.setTimeout(() => setCopiado(null), 1800);
    } catch {
      setCopiado(null);
    }
  }

  return (
    <div className="mt-4 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2"><Webhook className="h-4 w-4 text-primary" />Lead Ads (formulário Meta)</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            O lead do formulário instantâneo entra no CRM com atribuição de campanha. Configure o webhook no app da Meta.
          </p>
        </div>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      <div className="mt-3 space-y-2">
        <label className="block text-[11px] font-medium text-muted-foreground">Callback URL</label>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-2 py-1.5 text-[11px]">{url}</code>
          <Button type="button" size="sm" variant="outline" className="h-8 gap-1" onClick={() => void copiar(url, "url")}>
            <Copy className="h-3.5 w-3.5" />{copiado === "url" ? "Copiado" : "Copiar"}
          </Button>
        </div>

        <label className="block pt-1 text-[11px] font-medium text-muted-foreground">Verify token</label>
        {token ? (
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-2 py-1.5 text-[11px] font-mono">{token}</code>
            <Button type="button" size="sm" variant="outline" className="h-8 gap-1" onClick={() => void copiar(token, "token")}>
              <Copy className="h-3.5 w-3.5" />{copiado === "token" ? "Copiado" : "Copiar"}
            </Button>
          </div>
        ) : (
          <p className="text-[11px] text-amber-700 dark:text-amber-300">
            Sem token configurado para este tenant. Defina um no bloco Meta/WhatsApp das configurações e salve antes de verificar na Meta.
          </p>
        )}

        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[11px] text-muted-foreground">
          <li>App da Meta → Webhooks → objeto <b>Page</b>.</li>
          <li>Cole a Callback URL acima e o Verify token ao lado.</li>
          <li>Clique em <b>Verify and save</b> (quem verifica é a Meta, não o navegador).</li>
          <li>Assine o campo <b>leadgen</b>.</li>
        </ol>

        {token && (
          <p className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Token disponível — pronto para colar no painel da Meta.
          </p>
        )}
      </div>
    </div>
  );
}
