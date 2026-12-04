/**
 * Marketing capabilities — status read-only por executor (auditoria 02/12/2026).
 *
 * Responde "o que realmente pode produzir/publicar neste tenant agora" sem
 * expor token, URL privada ou prompt. É a fonte única usada pela UI para não
 * oferecer um produtor que não tem executor/conexão por trás
 * (MKT-001, MKT-002, MKT-013 e backlog P0-4/P1-4/P1-8 da auditoria).
 *
 * Regras:
 * - `available` significa "existe executor configurado", NÃO "a execução vai
 *   dar certo". Toda negativa carrega `reason` em português, pronta para a UI.
 * - Nada de segredo: só presença booleana de credencial, contagens e nomes de
 *   provedor/modelo.
 * - Somente leitura: nenhuma escrita, nenhuma chamada paga a provedor.
 */
import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { requireSameTenanOrSuperAdmin } from "../middlewares/auth";
import { resolveTextModel } from "../lib/ai-model-router";

type CapabilityStatus = "ready" | "blocked" | "degraded";

interface Capability {
  available: boolean;
  status: CapabilityStatus;
  reason: string | null;
  detail?: Record<string, unknown>;
}

const router: IRouter = Router();

// Whitelist: nome de tabela nunca vem de input, mas mantém o COUNT previsível.
const COUNTABLE_TABLES = new Set([
  "social_connections",
  "whatsapp_connections",
  "tenant_channels",
  "meta_ads_connections",
  "google_ads_connections",
  "ad_campaigns",
  "generated_sites",
  "browser_agent_connections",
]);

async function countRows(table: string, tenantId: string, extraWhere = ""): Promise<number> {
  if (!COUNTABLE_TABLES.has(table)) throw new Error(`tabela nao permitida: ${table}`);
  const { rows } = await pool.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM ${table} WHERE tenant_id = $1 ${extraWhere}`,
    [tenantId],
  );
  return Number(rows[0]?.total ?? 0);
}

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

/**
 * Credencial de IA: BYOK do tenant ou chave global da plataforma.
 * `found: false` quando o tenant não existe — nunca responder "tudo zero"
 * para um tenant inválido (o super admin não deve ver zeros falsos).
 */
async function resolveLlmCredential(
  tenantId: string,
): Promise<{ found: boolean; available: boolean; byok: boolean; platform: boolean }> {
  const { rows } = await pool.query<{ openai_key_status: string | null }>(
    `SELECT openai_key_status FROM tenants WHERE id = $1 LIMIT 1`,
    [tenantId],
  );
  const byok = rows[0]?.openai_key_status === "ativo";
  const platform = Boolean(env("OPENAI_API_KEY"));
  return { found: rows.length > 0, available: byok || platform, byok, platform };
}

function videoProvider(): { available: boolean; provider: string | null } {
  const vertex =
    env("VENDORAI_VERTEX_VIDEO_GCS_URI")
    && (env("GOOGLE_SERVICE_ACCOUNT_JSON") || env("GOOGLE_APPLICATION_CREDENTIALS"));
  if (vertex) return { available: true, provider: "vertex" };
  if (env("REPLICATE_API_TOKEN")) return { available: true, provider: "replicate" };
  return { available: false, provider: null };
}

router.get(
  "/tenants/:tenantId/marketing/capabilities",
  requireSameTenanOrSuperAdmin(),
  async (req, res) => {
    const tenantId = String(req.params["tenantId"]);

    const [
      llm,
      socialCount,
      whatsappCount,
      channelRows,
      metaAdsCount,
      googleAdsCount,
      adCampaignCount,
      siteCount,
      browserCount,
    ] = await Promise.all([
      resolveLlmCredential(tenantId),
      countRows("social_connections", tenantId, "AND status = 'active'"),
      countRows("whatsapp_connections", tenantId, "AND status = 'active'"),
      pool.query<{ canal: string; status: string | null }>(
        `SELECT canal, status FROM tenant_channels WHERE tenant_id = $1`,
        [tenantId],
      ),
      countRows("meta_ads_connections", tenantId, "AND status = 'active'"),
      countRows("google_ads_connections", tenantId, "AND status = 'active'"),
      countRows("ad_campaigns", tenantId),
      countRows("generated_sites", tenantId),
      countRows("browser_agent_connections", tenantId),
    ]);

    const channels = channelRows.rows;
    const activeChannel = (canal: string) =>
      channels.some((row) => row.canal === canal && row.status === "ativo");
    const emailChannels = channels.filter((row) => row.canal === "email" || row.canal === "e-mail");
    const emailActive = emailChannels.some((row) => row.status === "ativo");

    if (!llm.found) {
      res.status(404).json({ error: "Tenant not found" });
      return;
    }

    const video = videoProvider();
    const adsConnected = metaAdsCount + googleAdsCount;

    const textModel = resolveTextModel({
      feature: "content_generation",
      tenantId,
      legacyDefault: "gpt-4o-mini",
    });
    const imageModel = env("VENDORAI_IMAGE_MODEL_FAST") || "gpt-image-1-mini";

    const llmCapability: Capability = llm.available
      ? {
          available: true,
          status: "ready",
          reason: null,
          detail: { provider: "openai", byok: llm.byok, platformKey: llm.platform, model: textModel },
        }
      : {
          available: false,
          status: "blocked",
          reason: "Nenhuma credencial de IA ativa (chave da plataforma ou BYOK do tenant). Sem ela, texto e imagem não são gerados.",
          detail: { provider: "openai", byok: false, platformKey: false, model: textModel },
        };

    const imageCapability: Capability = llm.available
      ? {
          available: true,
          status: "ready",
          reason: null,
          detail: { provider: "openai", model: imageModel },
        }
      : {
          available: false,
          status: "blocked",
          reason: "Geração de imagem depende da mesma credencial de IA, que não está ativa.",
          detail: { provider: "openai", model: imageModel },
        };

    const videoCapability: Capability = video.available
      ? {
          available: true,
          status: "ready",
          reason: null,
          detail: { provider: video.provider },
        }
      : {
          available: false,
          status: "blocked",
          reason: "Nenhum provedor de vídeo configurado (Vertex/Veo ou Replicate). O motor só monta Reel com 2+ fotos da Biblioteca.",
          detail: { provider: null },
        };

    const socialCapability: Capability = socialCount > 0
      ? { available: true, status: "ready", reason: null, detail: { connections: socialCount } }
      : {
          available: false,
          status: "blocked",
          reason: "Nenhuma rede social conectada. Conecte a conta para agendar ou publicar.",
          detail: { connections: 0 },
        };

    const publicationCapability: Capability = socialCount > 0
      ? { available: true, status: "ready", reason: null, detail: { connections: socialCount } }
      : {
          available: false,
          status: "blocked",
          reason: "Publicação exige conexão social válida e autorização. Hoje não há conexão ativa.",
          detail: { connections: 0 },
        };

    const whatsappCapability: Capability = whatsappCount > 0 || activeChannel("whatsapp")
      ? { available: true, status: "ready", reason: null, detail: { connections: whatsappCount } }
      : {
          available: false,
          status: "blocked",
          reason: "Nenhum WhatsApp conectado. Conecte o canal e confirme o opt-in antes de disparar.",
          detail: { connections: 0 },
        };

    const emailCapability: Capability = emailActive
      ? { available: true, status: "ready", reason: null, detail: { configured: true } }
      : {
          available: false,
          status: "blocked",
          reason: "Canal de e-mail não configurado para este tenant.",
          detail: { configured: false },
        };

    const adsCapability: Capability = adsConnected > 0
      ? {
          available: true,
          status: "ready",
          reason: null,
          detail: { metaAccounts: metaAdsCount, googleAccounts: googleAdsCount, campaigns: adCampaignCount },
        }
      : {
          available: false,
          status: "blocked",
          reason: "Nenhuma conta de anúncio conectada (Meta Ads ou Google Ads). Só há planejamento, nada pode ser veiculado.",
          detail: { metaAccounts: 0, googleAccounts: 0, campaigns: adCampaignCount },
        };

    const landingPageCapability: Capability = {
      available: true,
      status: "ready",
      reason: null,
      detail: { sites: siteCount },
    };

    const encryptionReady = Boolean(env("MASTER_ENCRYPTION_KEY"));
    const browserConfigured = Boolean(env("BROWSER_CDP_URL")) && Boolean(env("BROWSER_MCP_ACCESS_TOKEN"));
    const browserCapability: Capability = browserConfigured && encryptionReady
      ? {
          available: true,
          status: "ready",
          reason: null,
          detail: { connections: browserCount, encryption: true },
        }
      : {
          available: false,
          status: "blocked",
          reason: !browserConfigured
            ? "Browser Agent sem runtime configurado (CDP/token)."
            : "Browser Agent sem chave de criptografia configurada; as credenciais salvas não podem ser lidas.",
          detail: { connections: browserCount, encryption: encryptionReady },
        };

    res.json({
      generatedAt: new Date().toISOString(),
      tenantId,
      capabilities: {
        text: llmCapability,
        image: imageCapability,
        video: videoCapability,
        landingPage: landingPageCapability,
        ads: adsCapability,
        social: socialCapability,
        publication: publicationCapability,
        whatsapp: whatsappCapability,
        email: emailCapability,
        browserAgent: browserCapability,
      },
    });
  },
);

export default router;
