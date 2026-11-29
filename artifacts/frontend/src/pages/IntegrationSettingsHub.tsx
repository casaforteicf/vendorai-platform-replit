import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type IntegrationStatus = {
  whatsapp?: { connected?: boolean; phone?: string | null };
  googleCalendar?: { connected?: boolean; attention?: boolean; reason?: string | null; tokenExpiresAt?: string | null };
  instagram?: { connected?: boolean; attention?: boolean; username?: string | null; reason?: string | null; tokenExpiresAt?: string | null };
  googleAds?: { connected?: boolean; attention?: boolean; pendingAccountSelection?: boolean; descriptiveName?: string | null; reason?: string | null; tokenExpiresAt?: string | null };
  asaas?: { connected?: boolean };
  zapsign?: { connected?: boolean };
  domain?: { configured?: boolean; active?: boolean; name?: string | null };
  searchConsole?: { connected?: boolean; attention?: boolean; verified?: boolean; reason?: string | null; tokenExpiresAt?: string | null };
  social?: {
    linkedin?: boolean;
    linkedinAttention?: boolean;
    linkedinReason?: string | null;
    linkedinTokenExpiresAt?: string | null;
    tiktok?: boolean;
    tiktokAttention?: boolean;
    tiktokReason?: string | null;
    tiktokTokenExpiresAt?: string | null;
  };
  tracking?: {
    googleAds?: boolean;
    googleAdsConversionId?: string | null;
    ga4?: boolean;
    ga4MeasurementId?: string | null;
    gtm?: boolean;
    gtmContainerId?: string | null;
    metaPixel?: boolean;
    metaPixelId?: string | null;
    linkedinInsightTag?: boolean;
    linkedinInsightTagId?: string | null;
    tiktokPixel?: boolean;
    tiktokPixelId?: string | null;
  };
  email?: {
    google?: { connected?: boolean; address?: string | null };
    microsoft?: { connected?: boolean; address?: string | null };
  };
};

type IntegrationKey =
  | "whatsapp"
  | "instagram"
  | "google-calendar"
  | "email-google"
  | "email-microsoft"
  | "email-webmail"
  | "google-ads"
  | "asaas"
  | "zapsign"
  | "search-console"
  | "linkedin"
  | "tiktok"
  | "domain";

type IntegrationCategory = "Essenciais" | "Google" | "Marketing e social" | "Pagamentos e contratos" | "Domínio e web";

type IntegrationRow = {
  key: IntegrationKey;
  label: string;
  description: string;
  category: IntegrationCategory;
  usedBy?: string;
  connected: boolean;
  attention?: boolean;
  detail?: string;
};

type IntegrationSupport = {
  providerUrl?: string;
  providerLabel?: string;
  steps: string[];
  note?: string;
};

const INTEGRATION_SUPPORT: Record<IntegrationKey, IntegrationSupport> = {
  whatsapp: {
    steps: [
      "Clique em Conectar e gere o QR Code na Central.",
      "No celular, abra o WhatsApp e acesse Aparelhos conectados.",
      "Leia o QR Code e aguarde a confirmação automática do Vendor.ai.",
    ],
    note: "Se o QR expirar ou a sessão cair, a Central identifica o estado e permite reconectar.",
  },
  instagram: {
    providerUrl: "https://business.facebook.com/settings/",
    providerLabel: "Abrir Meta Business",
    steps: [
      "Clique em Conectar e autorize o login da Meta.",
      "Escolha a conta profissional correta do Instagram e conceda as permissões solicitadas.",
      "Volte ao Vendor.ai; a Central valida a conta, o token e o vencimento.",
    ],
  },
  "google-calendar": {
    providerUrl: "https://calendar.google.com/",
    providerLabel: "Abrir Google Calendar",
    steps: [
      "Clique em Conectar e escolha a conta Google usada pela empresa.",
      "Autorize acesso à agenda e disponibilidade.",
      "Retorne ao Vendor.ai; a Central confirma o refresh token e a sincronização.",
    ],
  },
  "email-google": {
    providerUrl: "https://mail.google.com/",
    providerLabel: "Abrir Gmail",
    steps: [
      "Clique em Conectar e escolha a conta Gmail/Workspace.",
      "Autorize leitura e envio de e-mails.",
      "Retorne ao Vendor.ai e use Sincronizar agora para validar a caixa.",
    ],
  },
  "email-microsoft": {
    providerUrl: "https://outlook.office.com/mail/",
    providerLabel: "Abrir Outlook",
    steps: [
      "Confirme que o servidor Vendor.ai possui as credenciais OAuth Microsoft.",
      "Clique em Conectar e autorize a conta Microsoft 365.",
      "Retorne ao Vendor.ai e valide sincronização e envio.",
    ],
  },
  "email-webmail": {
    steps: [
      "Tenha em mãos servidor IMAP, porta, SMTP, porta, usuário e senha de aplicativo.",
      "Preencha os dados na Central e clique em Testar conexão.",
      "Depois de validado, salve e sincronize a caixa.",
    ],
    note: "Se você não souber os dados IMAP/SMTP, solicite ao provedor de e-mail ou hospedagem.",
  },
  "google-ads": {
    providerUrl: "https://ads.google.com/",
    providerLabel: "Abrir Google Ads",
    steps: [
      "Clique em Conectar e autorize a conta Google Ads.",
      "Se houver mais de uma conta, selecione a conta de anúncios correta.",
      "A Central valida token, conta selecionada e saúde da conexão.",
    ],
  },
  asaas: {
    providerUrl: "https://app.asaas.com/",
    providerLabel: "Abrir Asaas",
    steps: [
      "No Asaas, gere ou copie a chave de API da conta correta.",
      "Cole a chave somente na Central de Conexões.",
      "Clique em Validar; o Vendor.ai confirma a credencial antes de salvar.",
    ],
  },
  zapsign: {
    providerUrl: "https://app.zapsign.com.br/",
    providerLabel: "Abrir ZapSign",
    steps: [
      "Acesse as configurações da ZapSign e obtenha o token/API key.",
      "Cole o token somente na Central de Conexões.",
      "Clique em Validar e aguarde a confirmação.",
    ],
  },
  "search-console": {
    providerUrl: "https://search.google.com/search-console",
    providerLabel: "Abrir Search Console",
    steps: [
      "Clique em Conectar e autorize a conta Google.",
      "Escolha ou confirme a propriedade do domínio/site.",
      "Use Verificar na Central até o Google confirmar a propriedade.",
    ],
  },
  linkedin: {
    providerUrl: "https://www.linkedin.com/campaignmanager/",
    providerLabel: "Abrir LinkedIn",
    steps: [
      "Clique em Conectar e autorize a conta LinkedIn.",
      "Conceda as permissões solicitadas para publicação e dados.",
      "Retorne ao Vendor.ai para validar token e vencimento.",
    ],
  },
  tiktok: {
    providerUrl: "https://ads.tiktok.com/",
    providerLabel: "Abrir TikTok Business",
    steps: [
      "Clique em Conectar e autorize a conta TikTok.",
      "Conceda as permissões necessárias para o uso escolhido.",
      "Retorne ao Vendor.ai para validar token e saúde da conexão.",
    ],
  },
  domain: {
    steps: [
      "Informe o domínio que será usado pela empresa.",
      "A Central mostra quais registros DNS precisam ser criados no seu provedor.",
      "Após alterar o DNS, volte e execute a verificação até o domínio ficar ativo.",
    ],
    note: "O provedor pode ser Registro.br, Cloudflare, GoDaddy ou outro serviço DNS.",
  },
};

type CatalogIntegration = {
  providerKey: string;
  name: string;
  category: string;
  authType: string;
  capabilities?: string[];
  status?: string;
  overallHealthPercent?: number;
  lastHealthCheckAt?: string | null;
  lastSyncAt?: string | null;
  lastErrorMessage?: string | null;
};

type EcosystemService = {
  name: string;
  state: "connected" | "attention" | "available" | "planned";
  action?: IntegrationKey;
  endpoint?: string;
};

type EcosystemDefinition = {
  key: string;
  name: string;
  description: string;
  connected: number;
  services: EcosystemService[];
};

type CustomIntegration = {
  id: string;
  name: string;
  kind: "api" | "webhook" | "n8n";
  status: "connected" | "attention" | "error" | "disabled" | "not_configured";
  baseUrl?: string | null;
  authType: "none" | "api_key" | "bearer" | "basic";
  hasCredential?: boolean;
  hasWebhookSecret?: boolean;
  lastTestAt?: string | null;
  lastSuccessAt?: string | null;
  lastEventAt?: string | null;
  lastError?: string | null;
};

const OAUTH_ENDPOINTS: Partial<Record<IntegrationKey, string>> = {
  instagram: "/api/auth/instagram",
  "google-calendar": "/api/onboarding/integracoes/google-url",
  "google-ads": "/api/auth/google-ads",
  "search-console": "/api/auth/search-console",
  linkedin: "/api/auth/linkedin",
  tiktok: "/api/auth/tiktok",
};

function authHeaders() {
  const token = localStorage.getItem("vendorai_token");
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

async function apiJson(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(authHeaders() ?? {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.message === "string" ? data.message : typeof data?.error === "string" ? data.error : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return data;
}

export default function IntegrationSettingsHub() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const { toast } = useToast();
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [catalogIntegrations, setCatalogIntegrations] = useState<CatalogIntegration[]>([]);
  const [showCustomGuide, setShowCustomGuide] = useState<"api" | "webhook" | "n8n" | null>(null);
  const [helpKey, setHelpKey] = useState<IntegrationKey | null>(null);
  const [customIntegrations, setCustomIntegrations] = useState<CustomIntegration[]>([]);
  const [metaAdsStatus, setMetaAdsStatus] = useState<{ connected?: boolean; pendingAccountSelection?: boolean; adAccountName?: string | null }>({});
  const [accountPicker, setAccountPicker] = useState<{
    provider: "google-ads" | "meta-ads";
    accounts: Array<{ id: string; label: string }>;
  } | null>(null);
  const [socialConnections, setSocialConnections] = useState<Array<{ provider: string; connected?: boolean; accountName?: string | null }>>([]);
  const [customDraft, setCustomDraft] = useState({
    name: "",
    baseUrl: "",
    authType: "none" as "none" | "api_key" | "bearer" | "basic",
    credential: "",
    apiKeyHeader: "X-API-Key",
    healthPath: "/",
  });
  const [lastWebhookSetup, setLastWebhookSetup] = useState<{ path: string; secret: string; secretHeader: string } | null>(null);
  const [trackingDraft, setTrackingDraft] = useState({
    googleAdsConversionId: "",
    ga4MeasurementId: "",
    gtmContainerId: "",
    metaPixelId: "",
    linkedinInsightTagId: "",
    tiktokPixelId: "",
  });
  const [trackingHydrated, setTrackingHydrated] = useState(false);
  const [trackingGuide, setTrackingGuide] = useState<"ga4" | "gtm" | "google-ads" | "meta" | "linkedin" | "tiktok" | null>(null);
  const [trackingHealth, setTrackingHealth] = useState<{
    sitePublished?: boolean;
    configured?: Record<string, boolean>;
    installedOnVendorSite?: Record<string, boolean>;
    metaCapi?: { ready?: boolean; metaConnected?: boolean; pixelConfigured?: boolean; globalEnabled?: boolean; tenantEnabled?: boolean; consentRequired?: boolean };
  } | null>(null);
  const [asaasKey, setAsaasKey] = useState("");
  const [zapsignKey, setZapsignKey] = useState("");
  const [emailAvailability, setEmailAvailability] = useState<{
    google?: { configured?: boolean };
    microsoft?: { configured?: boolean };
    resend?: { apiConfigured?: boolean; webhookConfigured?: boolean; configured?: boolean };
  }>({});
  const [emailConnections, setEmailConnections] = useState<Array<{
    provider: "google" | "microsoft" | "webmail";
    email?: string | null;
    accountName?: string | null;
    signature?: string | null;
    username?: string | null;
    imapHost?: string | null;
    imapPort?: number | null;
    imapSecure?: boolean | null;
    smtpHost?: string | null;
    smtpPort?: number | null;
    smtpSecure?: boolean | null;
    smtpStartTls?: boolean | null;
  }>>([]);
  const [emailSignatures, setEmailSignatures] = useState<Record<"google" | "microsoft" | "webmail", string>>({ google: "", microsoft: "", webmail: "" });
  const [webmail, setWebmail] = useState({
    email: "",
    username: "",
    password: "",
    imapHost: "",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "",
    smtpPort: 465,
    smtpSecure: true,
    smtpStartTls: false,
    signature: "",
  });

  const loadStatus = async () => {
    setLoading(true);
    try {
      const [data, emailData, emailAvailabilityData, financeData, customData, metaAdsData, socialData] = await Promise.all([
        apiJson("/api/onboarding/integracoes"),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections`).catch(() => ({ connections: [] })) : Promise.resolve({ connections: [] }),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/availability`).catch(() => ({})) : Promise.resolve({}),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/finance-integrations`).catch(() => ({ integrations: [] })) : Promise.resolve({ integrations: [] }),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/custom-integrations`).catch(() => ({ integrations: [] })) : Promise.resolve({ integrations: [] }),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/meta-ads-connection`).catch(() => ({ connected: false })) : Promise.resolve({ connected: false }),
        tenantId ? apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/social-connections`).catch(() => ({ connections: [] })) : Promise.resolve({ connections: [] }),
      ]);
      setStatus(data as IntegrationStatus);
      setEmailAvailability(emailAvailabilityData || {});
      const integrationData = data as IntegrationStatus;
      if (!trackingHydrated) {
        setTrackingDraft({
          googleAdsConversionId: integrationData.tracking?.googleAdsConversionId ?? "",
          ga4MeasurementId: integrationData.tracking?.ga4MeasurementId ?? "",
          gtmContainerId: integrationData.tracking?.gtmContainerId ?? "",
          metaPixelId: integrationData.tracking?.metaPixelId ?? "",
          linkedinInsightTagId: integrationData.tracking?.linkedinInsightTagId ?? "",
          tiktokPixelId: integrationData.tracking?.tiktokPixelId ?? "",
        });
        setTrackingHydrated(true);
      }
      const hiddenTenantInfrastructure = new Set([
        "cloudflare", "railway", "supabase", "openai",
        "whatsapp", "email", "meta", "google-ads", "asaas", "zapsign",
        "n8n", "public-api",
      ]);
      const financeCatalog = Array.isArray(financeData?.integrations) ? financeData.integrations : [];
      setCatalogIntegrations(financeCatalog.filter((item: CatalogIntegration) => !hiddenTenantInfrastructure.has(item.providerKey)));
      setCustomIntegrations(Array.isArray(customData?.integrations) ? customData.integrations : []);
      setMetaAdsStatus(metaAdsData || {});
      setSocialConnections(Array.isArray(socialData?.connections) ? socialData.connections : []);
      const connections = Array.isArray(emailData?.connections) ? emailData.connections : [];
      setEmailConnections(connections);
      setEmailSignatures({
        google: connections.find((connection: any) => connection.provider === "google")?.signature ?? "",
        microsoft: connections.find((connection: any) => connection.provider === "microsoft")?.signature ?? "",
        webmail: connections.find((connection: any) => connection.provider === "webmail")?.signature ?? "",
      });
      const webmailConnection = connections.find((connection: any) => connection.provider === "webmail");
      if (webmailConnection) {
        setWebmail((current) => ({
          ...current,
          email: webmailConnection.email ?? "",
          username: webmailConnection.username ?? webmailConnection.email ?? "",
          password: "",
          imapHost: webmailConnection.imapHost ?? "",
          imapPort: Number(webmailConnection.imapPort ?? 993),
          imapSecure: webmailConnection.imapSecure !== false,
          smtpHost: webmailConnection.smtpHost ?? "",
          smtpPort: Number(webmailConnection.smtpPort ?? 465),
          smtpSecure: webmailConnection.smtpSecure !== false,
          smtpStartTls: webmailConnection.smtpStartTls === true,
          signature: webmailConnection.signature ?? "",
        }));
      }
    } catch (error) {
      toast({
        title: "Não foi possível carregar as integrações",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (loading) return;
    const requested = new URLSearchParams(window.location.search).get("integration");
    if (!requested) return;

    setSearch("");
    const timer = window.setTimeout(() => {
      const safeKey = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(requested) : requested.replace(/[^a-zA-Z0-9_-]/g, "");
      const target = document.querySelector<HTMLElement>(`[data-integration-key="${safeKey}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.setAttribute("data-integration-focus", "true");
      window.setTimeout(() => target.removeAttribute("data-integration-focus"), 2200);
    }, 80);

    return () => window.clearTimeout(timer);
  }, [loading]);

  const rows = useMemo<IntegrationRow[]>(() => [
    {
      key: "whatsapp",
      label: "WhatsApp",
      description: "Atendimento, conversas, automações e vínculo com o CRM.",
      category: "Essenciais",
      usedBy: "Omnichannel · CRM · Agentes",
      connected: status?.whatsapp?.connected === true,
      detail: status?.whatsapp?.phone || undefined,
    },
    {
      key: "instagram",
      label: "Instagram",
      description: "Mensagens, perfil, conteúdo e publicação no Instagram.",
      category: "Marketing e social",
      usedBy: "Marketing · Omnichannel · CRM",
      connected: status?.instagram?.connected === true,
      attention: status?.instagram?.attention === true,
      detail: status?.instagram?.reason === "token_expired"
        ? "Token expirado · reconecte a conta"
        : status?.instagram?.username ? `@${status.instagram.username.replace(/^@/, "")}` : undefined,
    },
    {
      key: "google-calendar",
      label: "Google Calendar",
      description: "Sincroniza agenda, compromissos, reuniões e disponibilidade.",
      category: "Google",
      usedBy: "Agenda · CRM · Agente de Agendamento",
      connected: status?.googleCalendar?.connected === true,
      attention: status?.googleCalendar?.attention === true,
      detail: status?.googleCalendar?.reason === "refresh_token_missing"
        ? "Reconexão necessária · token de renovação ausente"
        : undefined,
    },
    {
      key: "email-google",
      label: "Gmail / Google Workspace",
      description: "Envia e recebe e-mails pelo Google Workspace dentro do Vendor.ai.",
      category: "Google",
      usedBy: "Omnichannel · CRM · Agentes",
      connected: emailConnections.some((connection) => connection.provider === "google"),
      detail: emailConnections.find((connection) => connection.provider === "google")?.email || undefined,
    },
    {
      key: "email-microsoft",
      label: "Microsoft 365 / Outlook",
      description: "Conecta Outlook/Microsoft 365 ao e-mail, CRM e agentes.",
      category: "Essenciais",
      usedBy: "Omnichannel · CRM · Agentes",
      connected: emailConnections.some((connection) => connection.provider === "microsoft"),
      attention: emailAvailability.microsoft?.configured === false,
      detail: emailAvailability.microsoft?.configured === false
        ? "Não configurado no servidor · faltam credenciais OAuth Microsoft"
        : emailConnections.find((connection) => connection.provider === "microsoft")?.email || undefined,
    },
    {
      key: "email-webmail",
      label: "Webmail / Outro provedor",
      description: "Conecta e-mail de domínio próprio via IMAP/SMTP.",
      category: "Essenciais",
      usedBy: "Omnichannel · CRM · Agentes",
      connected: emailConnections.some((connection) => connection.provider === "webmail"),
      detail: emailConnections.find((connection) => connection.provider === "webmail")?.email || undefined,
    },
    {
      key: "google-ads",
      label: "Google Ads",
      description: "Campanhas, mídia, performance e conversões do Google.",
      category: "Google",
      usedBy: "Marketing · BI · CRM",
      connected: status?.googleAds?.connected === true && status?.googleAds?.pendingAccountSelection !== true,
      attention: status?.googleAds?.attention === true,
      detail: status?.googleAds?.reason === "token_expired"
        ? "Token expirado · reconecte o Google Ads"
        : status?.googleAds?.pendingAccountSelection ? "Seleção de conta pendente" : status?.googleAds?.descriptiveName || undefined,
    },
    {
      key: "asaas",
      label: "Asaas",
      description: "Pix, boleto, cartão, recorrência e confirmação de pagamentos.",
      category: "Pagamentos e contratos",
      usedBy: "Financeiro · Propostas · CRM",
      connected: status?.asaas?.connected === true,
    },
    {
      key: "zapsign",
      label: "ZapSign",
      description: "Envia contratos e documentos para assinatura eletrônica.",
      category: "Pagamentos e contratos",
      usedBy: "Contratos · CRM · Portal",
      connected: status?.zapsign?.connected === true,
    },
    {
      key: "search-console",
      label: "Search Console",
      description: "SEO, indexação, pesquisas no Google e saúde orgânica do site.",
      category: "Google",
      usedBy: "Marketing · Site · BI",
      connected: status?.searchConsole?.connected === true && status?.searchConsole?.verified === true,
      attention: status?.searchConsole?.attention === true,
      detail: status?.searchConsole?.reason === "token_expired"
        ? "Token expirado · reconecte o Search Console"
        : status?.searchConsole?.connected && !status?.searchConsole?.verified ? "Conta autorizada · falta confirmar a propriedade" : undefined,
    },
    {
      key: "linkedin",
      label: "LinkedIn",
      description: "Publicações, presença profissional, métricas e recursos B2B.",
      category: "Marketing e social",
      usedBy: "Marketing · Prospecção · BI",
      connected: status?.social?.linkedin === true,
      attention: status?.social?.linkedinAttention === true,
      detail: status?.social?.linkedinReason === "token_expired" ? "Token expirado · reconecte o LinkedIn" : undefined,
    },
    {
      key: "tiktok",
      label: "TikTok",
      description: "Publicações, métricas, presença social e recursos de mídia TikTok.",
      category: "Marketing e social",
      usedBy: "Marketing · Conteúdo · BI",
      connected: status?.social?.tiktok === true,
      attention: status?.social?.tiktokAttention === true,
      detail: status?.social?.tiktokReason === "token_expired" ? "Token expirado · reconecte o TikTok" : undefined,
    },
    {
      key: "domain",
      label: "Domínio próprio",
      description: "Usa o domínio da empresa no site, portal, landing pages e links públicos.",
      category: "Domínio e web",
      usedBy: "Site · Portal · Landing pages",
      connected: status?.domain?.active === true,
      attention: status?.domain?.configured === true && status?.domain?.active !== true,
      detail: status?.domain?.name || undefined,
    },
  ], [status, emailConnections, emailAvailability]);

  const startConnection = async (key: IntegrationKey) => {
    if (key === "domain") {
      window.location.assign("/content-autopilot?view=settings");
      return;
    }
    if (key === "whatsapp") {
      window.location.assign("/configuracoes?integration=whatsapp");
      return;
    }
    if (key === "asaas" || key === "zapsign") return;

    if (key === "email-google" || key === "email-microsoft") {
      if (!tenantId) return;
      if (key === "email-microsoft" && emailAvailability.microsoft?.configured === false) {
        toast({
          title: "Microsoft 365 ainda não está configurado no servidor",
          description: "É necessário cadastrar MICROSOFT_CLIENT_ID e MICROSOFT_CLIENT_SECRET no ambiente antes de conectar uma conta.",
          variant: "destructive",
        });
        return;
      }
      setBusy(key);
      try {
        const provider = key === "email-google" ? "google" : key === "email-microsoft" ? "microsoft" : "webmail";
        const data = await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/${provider}/auth-url`);
        if (!data?.url || typeof data.url !== "string") throw new Error("URL de autorização não retornada.");
        window.location.assign(data.url);
      } catch (error) {
        toast({
          title: "Não foi possível conectar o e-mail",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
        setBusy(null);
      }
      return;
    }

    const endpoint = OAUTH_ENDPOINTS[key];
    if (!endpoint) return;
    setBusy(key);
    try {
      const data = await apiJson(endpoint);
      if (!data?.url || typeof data.url !== "string") throw new Error("URL de autorização não retornada.");
      window.location.assign(data.url);
    } catch (error) {
      toast({
        title: `Não foi possível abrir ${rows.find((row) => row.key === key)?.label ?? "a integração"}`,
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
      setBusy(null);
    }
  };

  const verifySearchConsole = async () => {
    if (!tenantId) {
      toast({ title: "Não foi possível identificar o tenant para verificar o Search Console.", variant: "destructive" });
      return;
    }

    setBusy("search-console");
    try {
      const data = await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/search-console-connection/verify`, {
        method: "POST",
      });
      if (data?.verified === true) {
        toast({ title: "Search Console confirmado e sitemap enviado ao Google com sucesso." });
      } else {
        toast({
          title: "O Google ainda está processando a verificação.",
          description: "Aguarde de 2 a 5 minutos e clique novamente em “Verificar agora”. Não é necessário reconectar a conta.",
        });
      }
      await loadStatus();
    } catch (error) {
      toast({
        title: "Não foi possível verificar o Search Console agora",
        description: error instanceof Error ? error.message : "Tente novamente em alguns instantes.",
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const validateCredential = async (provider: "asaas" | "zapsign") => {
    const value = provider === "asaas" ? asaasKey.trim() : zapsignKey.trim();
    if (!value) return;
    setBusy(provider);
    try {
      const path = provider === "asaas"
        ? "/api/onboarding/integracoes/validate-asaas"
        : "/api/onboarding/integracoes/validate-zapsign";
      const data = await apiJson(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: value }),
      });
      if (data?.valid !== true) throw new Error(data?.error || "Credencial inválida.");
      toast({ title: `${provider === "asaas" ? "Asaas" : "ZapSign"} conectado com sucesso.` });
      if (provider === "asaas") setAsaasKey("");
      else setZapsignKey("");
      await loadStatus();
    } catch (error) {
      toast({
        title: "Não foi possível validar a credencial",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const syncEmail = async (key: "email-google" | "email-microsoft" | "email-webmail") => {
    if (!tenantId) return;
    setBusy(`${key}-sync`);
    try {
      const provider = key === "email-google" ? "google" : key === "email-microsoft" ? "microsoft" : "webmail";
      const result = await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/${provider}/sync`, { method: "POST" });
      toast({
        title: "E-mails sincronizados",
        description: `${result.imported ?? 0} vinculados ao CRM · ${result.unmatched ?? 0} contatos ainda não classificados.`,
      });
      await loadStatus();
    } catch (error) {
      toast({
        title: "Não foi possível sincronizar o e-mail",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const saveEmailSignature = async (key: "email-google" | "email-microsoft" | "email-webmail") => {
    if (!tenantId) return;
    const provider = key === "email-google" ? "google" : key === "email-microsoft" ? "microsoft" : "webmail";
    setBusy(`${key}-signature`);
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/${provider}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature: emailSignatures[provider] }),
      });
      toast({ title: "Assinatura de e-mail salva." });
      await loadStatus();
    } catch (error) {
      toast({
        title: "Não foi possível salvar a assinatura",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const saveWebmail = async () => {
    if (!tenantId) return;
    setBusy("email-webmail");
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/webmail`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(webmail),
      });
      toast({ title: "Webmail conectado com sucesso", description: "IMAP e SMTP foram validados antes de salvar." });
      setWebmail((current) => ({ ...current, password: "" }));
      await loadStatus();
    } catch (error) {
      toast({
        title: "Não foi possível conectar o Webmail",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const testWebmail = async () => {
    if (!tenantId) return;
    setBusy("email-webmail-test");
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/webmail/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(webmail),
      });
      toast({ title: "Conexão Webmail validada", description: "IMAP e SMTP responderam corretamente." });
    } catch (error) {
      toast({
        title: "Falha ao testar Webmail",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  };

  const testConnectedWebmail = async () => {
    if (!tenantId) return;
    setBusy("email-webmail-connected-test");
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/webmail/test`, { method: "POST" });
      toast({ title: "Webmail operacional", description: "IMAP e SMTP responderam corretamente." });
    } catch (error) {
      toast({ title: "Falha na conexão Webmail", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const disconnectWebmail = async () => {
    if (!tenantId) return;
    setBusy("email-webmail-disconnect");
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/email-connections/webmail`, { method: "DELETE" });
      toast({ title: "Webmail desconectado." });
      await loadStatus();
    } catch (error) {
      toast({ title: "Não foi possível desconectar o Webmail", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const refreshRecoverableIntegration = async (row: IntegrationRow) => {
    if (!tenantId) return false;
    const path =
      row.key === "google-ads"
        ? `/api/tenants/${encodeURIComponent(tenantId)}/google-ads-connection/refresh`
        : row.key === "linkedin" || row.key === "tiktok"
          ? `/api/tenants/${encodeURIComponent(tenantId)}/social-connections/${row.key}/test`
          : null;
    if (!path) return false;

    setBusy(row.key);
    try {
      await apiJson(path, { method: "POST" });
      toast({ title: `${row.label} renovado com sucesso` });
      await loadStatus();
      return true;
    } catch (error) {
      toast({
        title: `${row.label} precisa ser reconectado`,
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleRowAction = async (row: IntegrationRow) => {
    if (row.key === "search-console" && (row.attention || row.connected)) {
      await verifySearchConsole();
      return;
    }
    const reason =
      row.key === "google-ads" ? status?.googleAds?.reason
      : row.key === "linkedin" ? status?.social?.linkedinReason
      : row.key === "tiktok" ? status?.social?.tiktokReason
      : null;
    if (row.attention && reason === "token_expired") {
      const recovered = await refreshRecoverableIntegration(row);
      if (recovered) return;
    }
    await startConnection(row.key);
  };

  const rowActionLabel = (row: IntegrationRow) => {
    if (busy === row.key) {
      if (row.key === "search-console") return row.connected ? "Enviando sitemap..." : "Verificando...";
      return "Abrindo...";
    }
    if (row.key === "search-console" && row.attention) return status?.searchConsole?.reason === "token_expired" ? "Renovar e verificar" : "Verificar agora";
    if (row.key === "search-console" && row.connected) return "Reenviar sitemap";
    if (row.attention && (
      status?.googleAds?.reason === "token_expired" && row.key === "google-ads"
      || status?.social?.linkedinReason === "token_expired" && row.key === "linkedin"
      || status?.social?.tiktokReason === "token_expired" && row.key === "tiktok"
    )) return "Renovar conexão";
    if (row.key === "domain") return "Configurar domínio";
    if (row.connected) return "Reconectar / gerenciar";
    if (row.attention) return "Revisar integração";
    return "Conectar agora";
  };

  const createCustomIntegration = async (kind: "api" | "webhook" | "n8n") => {
    if (!tenantId || !customDraft.name.trim()) {
      toast({ title: "Informe um nome para a conexão.", variant: "destructive" });
      return;
    }
    if (kind !== "webhook" && !customDraft.baseUrl.trim()) {
      toast({ title: "Informe a URL HTTPS do serviço.", variant: "destructive" });
      return;
    }
    setBusy(`custom-${kind}`);
    try {
      const data = await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/custom-integrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customDraft.name.trim(),
          kind,
          baseUrl: kind === "webhook" ? null : customDraft.baseUrl.trim(),
          authType: kind === "webhook" ? "none" : customDraft.authType,
          credential: kind === "webhook" || customDraft.authType === "none" ? null : customDraft.credential,
          apiKeyHeader: customDraft.apiKeyHeader,
          healthPath: customDraft.healthPath || "/",
        }),
      });
      setLastWebhookSetup(data?.webhook || null);
      setCustomDraft({ name: "", baseUrl: "", authType: "none", credential: "", apiKeyHeader: "X-API-Key", healthPath: "/" });
      toast({
        title: kind === "webhook" ? "Webhook criado" : "Conexão salva",
        description: kind === "webhook" ? "Copie a URL e o segredo agora; o segredo não será exibido novamente." : "Use “Testar conexão” para validar o endpoint.",
      });
      await loadStatus();
    } catch (error) {
      toast({ title: "Não foi possível criar a conexão", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const testCustomIntegration = async (connection: CustomIntegration) => {
    if (!tenantId) return;
    setBusy(`custom-test-${connection.id}`);
    try {
      const result = await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/custom-integrations/${encodeURIComponent(connection.id)}/test`, { method: "POST" });
      toast({ title: result.ok ? "Conexão validada" : "Conexão precisa de atenção", description: result.message });
      await loadStatus();
    } catch (error) {
      toast({ title: "Teste falhou", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      await loadStatus();
    } finally {
      setBusy(null);
    }
  };

  const removeCustomIntegration = async (connection: CustomIntegration) => {
    if (!tenantId) return;
    setBusy(`custom-delete-${connection.id}`);
    try {
      await apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/custom-integrations/${encodeURIComponent(connection.id)}`, { method: "DELETE" });
      toast({ title: "Conexão removida." });
      await loadStatus();
    } catch (error) {
      toast({ title: "Não foi possível remover", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const ecosystems: EcosystemDefinition[] = [
    {
      key: "google",
      name: "Google",
      description: "Conta Google e serviços usados por comunicação, agenda, mídia, SEO e conteúdo.",
      connected: [
        emailConnections.some((connection) => connection.provider === "google"),
        status?.googleCalendar?.connected === true,
        status?.googleAds?.connected === true && status?.googleAds?.pendingAccountSelection !== true,
        status?.searchConsole?.connected === true && status?.searchConsole?.verified === true,
        socialConnections.some((connection) => connection.provider === "youtube" && connection.connected),
      ].filter(Boolean).length,
      services: [
        { name: "Gmail", state: emailConnections.some((connection) => connection.provider === "google") ? "connected" : "available", action: "email-google" as IntegrationKey },
        { name: "Calendar", state: status?.googleCalendar?.connected ? "connected" : "available", action: "google-calendar" as IntegrationKey },
        { name: "Google Ads", state: status?.googleAds?.pendingAccountSelection ? "attention" : status?.googleAds?.connected ? "connected" : "available", action: "google-ads" as IntegrationKey },
        { name: "Search Console", state: status?.searchConsole?.verified ? "connected" : status?.searchConsole?.connected ? "attention" : "available", action: "search-console" as IntegrationKey },
        { name: "YouTube", state: socialConnections.some((connection) => connection.provider === "youtube" && connection.connected) ? "connected" : "planned" },
        { name: "GA4", state: "planned" },
        { name: "Tag Manager", state: "planned" },
        { name: "Drive", state: "planned" },
        { name: "Business Profile", state: "planned" },
      ],
    },
    {
      key: "meta",
      name: "Meta",
      description: "Facebook, Instagram, anúncios, Pixel e ativos comerciais da empresa.",
      connected: [
        status?.instagram?.connected === true,
        metaAdsStatus.connected === true && metaAdsStatus.pendingAccountSelection !== true,
        status?.tracking?.metaPixel === true,
      ].filter(Boolean).length,
      services: [
        { name: "Instagram", state: status?.instagram?.connected ? "connected" : "available", action: "instagram" as IntegrationKey },
        { name: "Meta Ads", state: metaAdsStatus.pendingAccountSelection ? "attention" : metaAdsStatus.connected ? "connected" : "available", endpoint: "/api/auth/meta-ads" },
        { name: "Meta Pixel", state: status?.tracking?.metaPixel ? "connected" : "planned" },
        { name: "Conversions API", state: "planned" },
        { name: "Facebook Page", state: metaAdsStatus.connected ? "available" : "planned" },
        { name: "Lead Ads", state: "planned" },
        { name: "Catálogo", state: "planned" },
      ],
    },
    {
      key: "microsoft",
      name: "Microsoft",
      description: "Microsoft 365 para e-mail, agenda, arquivos e colaboração.",
      connected: emailConnections.some((connection) => connection.provider === "microsoft") ? 1 : 0,
      services: [
        { name: "Outlook", state: emailConnections.some((connection) => connection.provider === "microsoft") ? "connected" : emailAvailability.microsoft?.configured === false ? "attention" : "available", action: "email-microsoft" as IntegrationKey },
        { name: "Calendar", state: "planned" },
        { name: "OneDrive", state: "planned" },
        { name: "SharePoint", state: "planned" },
        { name: "Teams", state: "planned" },
      ],
    },
  ];

  const loadAdsAccounts = async (provider: "google-ads" | "meta-ads") => {
    if (!tenantId) return;
    setBusy(`accounts-${provider}`);
    try {
      const path = provider === "google-ads"
        ? `/api/tenants/${encodeURIComponent(tenantId)}/google-ads-connection/accounts`
        : `/api/tenants/${encodeURIComponent(tenantId)}/meta-ads-connection/accounts`;
      const data = await apiJson(path);
      const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
      setAccountPicker({
        provider,
        accounts: accounts.map((account: any) => provider === "google-ads"
          ? { id: String(account.customerId), label: `Google Ads · ${account.customerId}` }
          : { id: String(account.adAccountId), label: `${account.name || account.adAccountId}${account.currency ? ` · ${account.currency}` : ""}` }),
      });
      if (!accounts.length) toast({ title: "Nenhuma conta acessível encontrada.", variant: "destructive" });
    } catch (error) {
      toast({ title: "Não foi possível listar as contas", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const selectAdsAccount = async (provider: "google-ads" | "meta-ads", id: string) => {
    if (!tenantId) return;
    setBusy(`select-${provider}`);
    try {
      const path = provider === "google-ads"
        ? `/api/tenants/${encodeURIComponent(tenantId)}/google-ads-connection/select-account`
        : `/api/tenants/${encodeURIComponent(tenantId)}/meta-ads-connection/select-account`;
      await apiJson(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(provider === "google-ads" ? { customerId: id } : { adAccountId: id }),
      });
      toast({ title: provider === "google-ads" ? "Conta Google Ads selecionada." : "Conta Meta Ads selecionada." });
      setAccountPicker(null);
      await loadStatus();
    } catch (error) {
      toast({ title: "Não foi possível selecionar a conta", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const startEcosystemService = async (service: EcosystemService) => {
    if (service.action === "google-ads" && status?.googleAds?.pendingAccountSelection) {
      await loadAdsAccounts("google-ads");
      return;
    }
    if (service.endpoint === "/api/auth/meta-ads" && metaAdsStatus.pendingAccountSelection) {
      await loadAdsAccounts("meta-ads");
      return;
    }
    if (service.action) {
      await startConnection(service.action);
      return;
    }
    if (!service.endpoint) return;
    setBusy(service.endpoint);
    try {
      const data = await apiJson(service.endpoint);
      if (!data?.url || typeof data.url !== "string") throw new Error("URL de autorização não retornada.");
      window.location.assign(data.url);
    } catch (error) {
      toast({ title: "Não foi possível abrir a conexão", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      setBusy(null);
    }
  };

  const trackingGuides = {
    ga4: {
      url: "https://analytics.google.com/",
      label: "Abrir Google Analytics",
      steps: ["Abra Administrador", "Selecione a propriedade da empresa", "Abra Fluxos de dados", "Selecione o fluxo Web", "Copie o ID de medição no formato G-XXXXXXXXXX"],
    },
    gtm: {
      url: "https://tagmanager.google.com/",
      label: "Abrir Tag Manager",
      steps: ["Selecione a conta da empresa", "Abra o container Web correto", "Copie o ID exibido no topo no formato GTM-XXXXXXX"],
    },
    "google-ads": {
      url: "https://ads.google.com/",
      label: "Abrir Google Ads",
      steps: ["Abra Metas/Conversões", "Selecione ou crie a ação de conversão", "Abra a configuração da tag", "Copie o Conversion ID no formato AW-XXXXXXXXX"],
    },
    meta: {
      url: "https://business.facebook.com/events_manager2/list",
      label: "Abrir Gerenciador de Eventos Meta",
      steps: ["Selecione a empresa correta", "Abra Fontes de dados", "Selecione o Pixel", "Copie o ID numérico do conjunto de dados/Pixel"],
    },
    linkedin: {
      url: "https://www.linkedin.com/campaignmanager/accounts",
      label: "Abrir Campaign Manager",
      steps: ["Abra a conta de anúncios", "Clique em Measure", "Abra Signals Manager", "Clique em Insight Tag", "Use a opção de Tag Manager e copie o Partner ID"],
    },
    tiktok: {
      url: "https://ads.tiktok.com/",
      label: "Abrir TikTok Ads Manager",
      steps: ["Abra Tools", "Entre em Events Manager", "Selecione Web Events", "Abra o Pixel da empresa", "Copie o Pixel ID"],
    },
  } as const;

  const testTrackingInstallation = async () => {
    setBusy("tracking-test");
    try {
      const data = await apiJson("/api/onboarding/integracoes/tracking-health");
      setTrackingHealth(data);
      toast({
        title: data?.sitePublished ? "Instalação verificada" : "Site ainda não publicado",
        description: data?.sitePublished ? "A Central confirmou quais tags serão aplicadas ao site Vendor.ai." : "As tags ficam salvas, mas só podem operar no site Vendor.ai quando houver um site publicado.",
      });
    } catch (error) {
      toast({ title: "Não foi possível testar o tracking", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const saveTracking = async () => {
    setBusy("tracking-save");
    try {
      await apiJson("/api/onboarding/integracoes/tracking", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          googleAdsConversionId: trackingDraft.googleAdsConversionId.trim() || null,
          ga4MeasurementId: trackingDraft.ga4MeasurementId.trim() || null,
          gtmContainerId: trackingDraft.gtmContainerId.trim() || null,
          metaPixelId: trackingDraft.metaPixelId.trim() || null,
          linkedinInsightTagId: trackingDraft.linkedinInsightTagId.trim() || null,
          tiktokPixelId: trackingDraft.tiktokPixelId.trim() || null,
        }),
      });
      toast({ title: "Tracking salvo", description: "Os IDs válidos serão aplicados aos sites publicados pelo Vendor.ai." });
      setTrackingHydrated(false);
      await loadStatus();
    } catch (error) {
      toast({ title: "Não foi possível salvar o tracking", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const lastHealthCheckAt = useMemo(() => {
    const values = catalogIntegrations
      .map((item) => item.lastHealthCheckAt ? new Date(item.lastHealthCheckAt) : null)
      .filter((value): value is Date => Boolean(value) && !Number.isNaN(value.getTime()))
      .sort((a, b) => b.getTime() - a.getTime());
    return values[0]?.toLocaleString("pt-BR") ?? "Nunca";
  }, [catalogIntegrations]);

  const nextTokenExpiry = useMemo(() => {
    const values = [
      status?.googleCalendar?.tokenExpiresAt,
      status?.instagram?.tokenExpiresAt,
      status?.googleAds?.tokenExpiresAt,
      status?.searchConsole?.tokenExpiresAt,
      status?.social?.linkedinTokenExpiresAt,
      status?.social?.tiktokTokenExpiresAt,
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => new Date(value))
      .filter((value) => !Number.isNaN(value.getTime()) && value.getTime() > Date.now())
      .sort((a, b) => a.getTime() - b.getTime());
    return values[0]?.toLocaleString("pt-BR") ?? "Nenhum vencimento próximo";
  }, [status]);

  const runAllHealthChecks = async () => {
    if (!tenantId) return;
    setCheckingAll(true);
    try {
      const financeCheck = apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/finance-integrations/health-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const nativeChecks: Array<Promise<unknown>> = [];
      if (status?.searchConsole?.connected || status?.searchConsole?.attention) {
        nativeChecks.push(apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/search-console-connection/refresh`, { method: "POST" }));
      }
      if (status?.instagram?.connected || status?.instagram?.attention) {
        nativeChecks.push(apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/instagram-connection/refresh`, { method: "POST" }));
      }
      if (metaAdsStatus.connected || metaAdsStatus.pendingAccountSelection) {
        nativeChecks.push(apiJson(`/api/tenants/${encodeURIComponent(tenantId)}/meta-ads-connection/refresh`, { method: "POST" }));
      }
      for (const connection of socialConnections.filter((item) => item.connected)) {
        nativeChecks.push(apiJson(
          `/api/tenants/${encodeURIComponent(tenantId)}/social-connections/${encodeURIComponent(connection.provider)}/test`,
          { method: "POST" },
        ));
      }

      const [financeResult, ...nativeResults] = await Promise.allSettled([financeCheck, ...nativeChecks]);
      const financeChecked = financeResult.status === "fulfilled" ? Number((financeResult.value as any)?.checked ?? 0) : 0;
      const nativeSucceeded = nativeResults.filter((item) => item.status === "fulfilled").length;
      const nativeFailed = nativeResults.length - nativeSucceeded;

      toast({
        title: nativeFailed ? "Verificação concluída com alertas" : "Verificação concluída",
        description: `${financeChecked + nativeSucceeded} integrações validadas${nativeFailed ? ` · ${nativeFailed} precisam revisão` : ""}.`,
        variant: nativeFailed ? "destructive" : "default",
      });
      await loadStatus();
    } catch (error) {
      toast({
        title: "Falha ao verificar integrações",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setCheckingAll(false);
    }
  };

  const visibleRows = rows.filter((row) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [row.label, row.description, row.category, row.usedBy, row.detail].filter(Boolean).join(" ").toLowerCase().includes(term);
  });
  const groupedRows = visibleRows.reduce<Record<string, IntegrationRow[]>>((acc, row) => {
    (acc[row.category] ||= []).push(row);
    return acc;
  }, {});
  const tenantCatalog = catalogIntegrations.filter((item) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [item.name, item.category, ...(item.capabilities || [])].join(" ").toLowerCase().includes(term);
  });
  const connectedCount = rows.filter((row) => row.connected).length;
  const attentionCount = rows.filter((row) => row.attention).length;
  const compactTerm = search.trim().toLowerCase();
  const compactMatches = (...parts: Array<string | undefined | null>) =>
    !compactTerm || parts.filter(Boolean).join(" ").toLowerCase().includes(compactTerm);
  const showCategory = (name: string) => categoryFilter === "Todas" || categoryFilter === name;
  const getRow = (key: IntegrationKey) => rows.find((row) => row.key === key);
  const compactFinance = tenantCatalog.filter((item) => /open.?finance|pix|asaas|finance|bank|banco/i.test([item.providerKey, item.name, item.category].join(" ")));
  const compactDocuments = tenantCatalog.filter((item) => /clicksign|docusign|zapsign|assin/i.test([item.providerKey, item.name, item.category].join(" ")));
  const compactImports = tenantCatalog.filter((item) => /csv|xlsx|excel|ofx|cnab|import|arquivo/i.test([item.providerKey, item.name, item.category].join(" ")));
  const revealAdvanced = (integrationKey?: string) => {
    setShowAdvanced(true);
    window.setTimeout(() => {
      const selector = integrationKey ? `[data-integration-key="${integrationKey}"]` : '[data-advanced-integrations="true"]';
      document.querySelector<HTMLElement>(selector)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-4 pb-10 sm:px-6">
      <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Configurações</div>
          <h1 className="mt-1 text-2xl font-bold">Central de Conexões</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Todas as conexões externas da empresa ficam aqui. O Vendor.ai orienta login, permissões, ativos e etapas adicionais.
          </p>
          {user?.email && <p className="mt-1 text-xs text-muted-foreground">Sessão: {user.email}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => window.location.assign("/configuracoes")}>Voltar</Button>
          <Button variant="outline" onClick={() => void runAllHealthChecks()} disabled={checkingAll || loading}>
            {checkingAll ? "Verificando..." : "Verificar todas"}
          </Button>
          <Button variant="outline" onClick={() => void loadStatus()} disabled={loading}>Atualizar status</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Conectadas</p>
          <p className="mt-1 text-2xl font-bold">{connectedCount}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Precisam atenção</p>
          <p className="mt-1 text-2xl font-bold">{attentionCount}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Última verificação</p>
          <p className="mt-1 text-sm font-semibold">{lastHealthCheckAt}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Próximo vencimento</p>
          <p className="mt-1 text-sm font-semibold">{nextTokenExpiry}</p>
        </div>
      </div>

      {emailAvailability.resend?.configured === false && (
        <div className="rounded-xl border border-amber-500/30/30 bg-amber-500/15/10 p-4 text-amber-950 dark:text-amber-200 dark:text-amber-200 dark:text-amber-300">
          <p className="text-sm font-semibold">E-mail transacional precisa de atenção</p>
          <p className="mt-1 text-xs">A infraestrutura de envio ainda não está totalmente operacional. A configuração técnica fica restrita ao Superadmin.</p>
        </div>
      )}

      {accountPicker && (
        <div className="rounded-2xl border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Escolha a conta de anúncios</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A autorização já foi concluída. Selecione qual conta pertence a este tenant.
              </p>
            </div>
            <Button variant="outline" onClick={() => setAccountPicker(null)}>Fechar</Button>
          </div>
          <div className="mt-4 space-y-2">
            {accountPicker.accounts.map((account) => (
              <button
                key={account.id}
                type="button"
                disabled={busy === `select-${accountPicker.provider}`}
                onClick={() => void selectAdsAccount(accountPicker.provider, account.id)}
                className="flex w-full items-center justify-between rounded-lg border bg-background px-4 py-3 text-left hover:bg-muted/40 disabled:opacity-50"
              >
                <span className="text-sm font-medium">{account.label}</span>
                <span className="text-xs text-muted-foreground">Selecionar</span>
              </button>
            ))}
          </div>
        </div>
      )}


      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar integração ou serviço..."
                className="lg:max-w-md"
              />
              <div className="flex flex-wrap gap-2">
                {["Todas", "Comunicação", "Marketing", "Google", "Financeiro", "Documentos", "Importação", "Medição"].map((item) => (
                  <Button
                    key={item}
                    size="sm"
                    variant={categoryFilter === item ? "default" : "outline"}
                    onClick={() => setCategoryFilter(item)}
                  >
                    {item}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {(showCategory("Comunicação") || showCategory("Google")) && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold">Essenciais</h2>
                <span className="text-xs text-muted-foreground">Contas principais da operação</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {(["whatsapp", "email-webmail"] as IntegrationKey[]).map((key) => {
                  const row = getRow(key);
                  if (!row || !compactMatches(row.label, row.description, row.usedBy)) return null;
                  return (
                    <div key={row.key} className="rounded-xl border bg-card p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold">{row.label}</h3>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{row.description}</p>
                        </div>
                        <span className={row.connected ? "rounded-full bg-emerald-500/15/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : row.attention ? "rounded-full bg-amber-500/15/10 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "rounded-full bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground"}>
                          {row.connected ? "Conectado" : row.attention ? "Atenção" : "Desconectado"}
                        </span>
                      </div>
                      <p className="mt-5 text-xs text-muted-foreground">{row.detail || (row.connected ? "Conta ativa" : "Não configurado")}</p>
                      <Button className="mt-3" size="sm" variant={row.connected ? "outline" : "default"} onClick={() => void handleRowAction(row)}>
                        {row.connected ? "Gerenciar" : row.attention ? "Revisar" : "Conectar"}
                      </Button>
                    </div>
                  );
                })}
                {ecosystems.filter((ecosystem) => ["google", "microsoft"].includes(ecosystem.key) && compactMatches(ecosystem.name, ecosystem.description)).map((ecosystem) => (
                  <div key={ecosystem.key} className="rounded-xl border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{ecosystem.name}</h3>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{ecosystem.description}</p>
                      </div>
                      <span className="rounded-full bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">{ecosystem.connected} ativos</span>
                    </div>
                    <p className="mt-5 text-xs text-muted-foreground">{ecosystem.services.length} serviços disponíveis</p>
                    <Button className="mt-3" size="sm" variant="outline" onClick={() => revealAdvanced()}>Gerenciar</Button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {showCategory("Marketing") && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold">Marketing e redes sociais</h2>
                <span className="text-xs text-muted-foreground">Publicação, mídia e presença digital</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {ecosystems.filter((ecosystem) => ecosystem.key === "meta" && compactMatches(ecosystem.name, ecosystem.description)).map((ecosystem) => (
                  <div key={ecosystem.key} className="rounded-xl border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div><h3 className="font-semibold">{ecosystem.name}</h3><p className="mt-1 text-xs text-muted-foreground">{ecosystem.description}</p></div>
                      <span className="rounded-full bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">{ecosystem.connected} ativos</span>
                    </div>
                    <Button className="mt-5" size="sm" variant="outline" onClick={() => revealAdvanced()}>Gerenciar</Button>
                  </div>
                ))}
                {(["instagram", "linkedin", "tiktok"] as IntegrationKey[]).map((key) => {
                  const row = getRow(key);
                  if (!row || !compactMatches(row.label, row.description, row.usedBy)) return null;
                  return (
                    <div key={row.key} className="rounded-xl border bg-card p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div><h3 className="font-semibold">{row.label}</h3><p className="mt-1 text-xs text-muted-foreground">{row.description}</p></div>
                        <span className={row.connected ? "rounded-full bg-emerald-500/15/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : row.attention ? "rounded-full bg-amber-500/15/10 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "rounded-full bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground"}>
                          {row.connected ? "Conectado" : row.attention ? "Atenção" : "Desconectado"}
                        </span>
                      </div>
                      <Button className="mt-5" size="sm" variant={row.connected ? "outline" : "default"} onClick={() => void handleRowAction(row)}>
                        {row.connected ? "Gerenciar" : row.attention ? "Revisar" : "Conectar"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {(showCategory("Financeiro") || showCategory("Documentos") || showCategory("Importação")) && (
            <div className="grid gap-5 xl:grid-cols-3">
              {showCategory("Financeiro") && (
                <section>
                  <h2 className="mb-3 text-base font-semibold">Financeiro</h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                    {compactFinance.slice(0, 4).map((item) => (
                      <div key={item.providerKey} className="rounded-xl border bg-card p-4">
                        <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{item.name}</h3><span className="text-[11px] font-semibold text-muted-foreground">{item.status === "connected" ? "Conectado" : "Disponível"}</span></div>
                        <p className="mt-1 text-xs text-muted-foreground">{(item.capabilities || []).slice(0, 3).join(" · ") || "Integração financeira"}</p>
                        <Button className="mt-3" size="sm" variant="outline" onClick={() => revealAdvanced()}>Configurar</Button>
                      </div>
                    ))}
                    {!compactFinance.length && <p className="text-xs text-muted-foreground">Nenhum conector financeiro disponível.</p>}
                  </div>
                </section>
              )}
              {showCategory("Documentos") && (
                <section>
                  <h2 className="mb-3 text-base font-semibold">Documentos e assinaturas</h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                    {compactDocuments.slice(0, 4).map((item) => (
                      <div key={item.providerKey} className="rounded-xl border bg-card p-4">
                        <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{item.name}</h3><span className="text-[11px] font-semibold text-muted-foreground">{item.status === "connected" ? "Conectado" : "Disponível"}</span></div>
                        <p className="mt-1 text-xs text-muted-foreground">{(item.capabilities || []).slice(0, 3).join(" · ") || "Documentos e assinaturas"}</p>
                        <Button className="mt-3" size="sm" variant="outline" onClick={() => revealAdvanced()}>Configurar</Button>
                      </div>
                    ))}
                    {!compactDocuments.length && <p className="text-xs text-muted-foreground">Nenhum conector de assinatura disponível.</p>}
                  </div>
                </section>
              )}
              {showCategory("Importação") && (
                <section>
                  <h2 className="mb-3 text-base font-semibold">Importação e troca de dados</h2>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                    {compactImports.slice(0, 4).map((item) => (
                      <div key={item.providerKey} className="rounded-xl border bg-card p-4">
                        <div className="flex items-start justify-between gap-3"><h3 className="font-semibold">{item.name}</h3><span className="text-[11px] font-semibold text-muted-foreground">Disponível</span></div>
                        <p className="mt-1 text-xs text-muted-foreground">{(item.capabilities || []).slice(0, 3).join(" · ") || "Importar ou exportar dados"}</p>
                        <Button className="mt-3" size="sm" variant="outline" onClick={() => revealAdvanced()}>Importar</Button>
                      </div>
                    ))}
                    {!compactImports.length && <p className="text-xs text-muted-foreground">Nenhum formato de importação disponível.</p>}
                  </div>
                </section>
              )}
            </div>
          )}

          {showCategory("Medição") && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold">Medição e conversões</h2>
                <Button size="sm" variant="ghost" onClick={() => revealAdvanced("tracking")}>Gerenciar tracking</Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[
                  ["Google Analytics 4", status?.tracking?.ga4],
                  ["Google Tag Manager", status?.tracking?.gtm],
                  ["Google Ads Conversion", status?.tracking?.googleAds],
                  ["Meta Pixel", status?.tracking?.metaPixel],
                  ["LinkedIn Insight Tag", status?.tracking?.linkedinInsightTag],
                  ["TikTok Pixel", status?.tracking?.tiktokPixel],
                ].filter(([name]) => compactMatches(String(name))).map(([name, configured]) => (
                  <button key={String(name)} type="button" onClick={() => revealAdvanced("tracking")} className="rounded-xl border bg-card p-4 text-left transition hover:bg-muted/30">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-semibold">{String(name)}</h3>
                      <span className={configured ? "rounded-full bg-emerald-500/15/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : "rounded-full bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700"}>{configured ? "Configurado" : "Não configurado"}</span>
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">Clique para configurar.</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div className="flex justify-center pt-1">
            <Button variant="outline" onClick={() => setShowAdvanced((value) => !value)}>
              {showAdvanced ? "Ocultar configurações avançadas" : "Abrir configurações avançadas"}
            </Button>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border bg-card p-4 shadow-sm">
            <h2 className="font-semibold">Vendi te ajuda</h2>
            <p className="mt-2 text-sm text-muted-foreground">Precisa integrar alguma conta? O Vendi orienta o próximo passo e mantém a configuração centralizada.</p>
            <Button className="mt-4 w-full" variant="outline" onClick={() => toast({ title: "Ajuda do Vendi", description: "Abra a integração desejada e use a ajuda passo a passo. O Vendi usa o status real para orientar o próximo passo." })}>Pedir ajuda ao Vendi</Button>
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">Central de Conexões</h2>
            <div className="mt-3 space-y-2 text-sm text-muted-foreground">
              <p>✓ Conecte suas contas</p>
              <p>✓ Acompanhe o status</p>
              <p>✓ Receba alertas de vencimento</p>
              <p>✓ Teste as integrações</p>
              <p>✓ Tire dúvidas sem sair da tela</p>
            </div>
          </div>
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="font-semibold">Status da plataforma</h2>
            <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300">● Central operacional</p>
            <p className="mt-1 text-xs text-muted-foreground">Última verificação: {lastHealthCheckAt}</p>
          </div>
        </aside>
      </div>

      {showAdvanced && (
        <div data-advanced-integrations="true" className="space-y-5">
      <div className="rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Ecossistemas conectados</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Entre pelo provedor e veja quais serviços já estão ativos, quais precisam de atenção e quais ainda serão habilitados.
          </p>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          {ecosystems.map((ecosystem) => (
            <div key={ecosystem.key} className="rounded-xl border bg-background p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{ecosystem.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{ecosystem.description}</p>
                </div>
                <span className="text-xs font-semibold text-muted-foreground">{ecosystem.connected} ativos</span>
              </div>
              <div className="mt-4 space-y-2">
                {ecosystem.services.map((service) => (
                  <div key={service.name} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                    <div>
                      <p className="text-sm font-medium">{service.name}</p>
                      <p className={service.state === "connected" ? "text-[11px] text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : service.state === "attention" ? "text-[11px] text-amber-600 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "text-[11px] text-muted-foreground"}>
                        {service.state === "connected" ? "Conectado" : service.state === "attention" ? "Atenção necessária" : service.state === "available" ? "Disponível para conectar" : "Preparado para próxima etapa"}
                      </p>
                    </div>
                    {(service.action || service.endpoint) && service.state !== "connected" && (
                      <Button size="sm" variant="outline" onClick={() => void startEcosystemService(service)}>
                        {service.state === "attention" ? "Continuar" : "Conectar"}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div data-integration-key="tracking" className="rounded-2xl border bg-card p-5 data-[integration-focus=true]:ring-2 data-[integration-focus=true]:ring-primary">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-semibold">Tracking e conversões</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Centralize os identificadores de medição. Nos sites Vendor.ai, IDs válidos são instalados automaticamente.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void testTrackingInstallation()} disabled={busy === "tracking-test"}>
              {busy === "tracking-test" ? "Testando..." : "Testar instalação"}
            </Button>
            <Button onClick={() => void saveTracking()} disabled={busy === "tracking-save"}>
              {busy === "tracking-save" ? "Salvando..." : "Salvar tracking"}
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">Google Analytics 4</h3>
            <p className="mt-1 text-xs text-muted-foreground">Mede acessos, eventos, origem e conversões do site.</p>
            <Input className="mt-3" value={trackingDraft.ga4MeasurementId} onChange={(e) => setTrackingDraft((v) => ({ ...v, ga4MeasurementId: e.target.value }))} placeholder="G-XXXXXXXXXX" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.ga4 ? "Configurado" : "Informe o Measurement ID da propriedade GA4."}</p>
          </div>

          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">Google Tag Manager</h3>
            <p className="mt-1 text-xs text-muted-foreground">Centraliza tags e pixels no container da empresa.</p>
            <Input className="mt-3" value={trackingDraft.gtmContainerId} onChange={(e) => setTrackingDraft((v) => ({ ...v, gtmContainerId: e.target.value }))} placeholder="GTM-XXXXXXX" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.gtm ? "Configurado" : "Informe o ID do container GTM."}</p>
          </div>

          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">Google Ads Conversion</h3>
            <p className="mt-1 text-xs text-muted-foreground">Identifica conversões originadas de campanhas Google Ads.</p>
            <Input className="mt-3" value={trackingDraft.googleAdsConversionId} onChange={(e) => setTrackingDraft((v) => ({ ...v, googleAdsConversionId: e.target.value }))} placeholder="AW-XXXXXXXXX" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.googleAds ? "Configurado" : "Informe o Conversion ID."}</p>
          </div>

          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">Meta Pixel</h3>
            <p className="mt-1 text-xs text-muted-foreground">Mede visitas e eventos do site para Facebook e Instagram.</p>
            <Input className="mt-3" value={trackingDraft.metaPixelId} onChange={(e) => setTrackingDraft((v) => ({ ...v, metaPixelId: e.target.value }))} placeholder="ID numérico do Pixel" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.metaPixel ? "Configurado" : "Informe o ID do Pixel Meta."}</p>
            {status?.tracking?.metaPixel && metaAdsStatus.connected && (
              <p className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300">CAPI: infraestrutura disponível via conexão Meta Ads; envio depende de consentimento e ativação controlada.</p>
            )}
          </div>

          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">LinkedIn Insight Tag</h3>
            <p className="mt-1 text-xs text-muted-foreground">Mede visitas, públicos e conversões para campanhas LinkedIn.</p>
            <Input className="mt-3" value={trackingDraft.linkedinInsightTagId} onChange={(e) => setTrackingDraft((v) => ({ ...v, linkedinInsightTagId: e.target.value }))} placeholder="Partner ID numérico" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.linkedinInsightTag ? "Configurado" : "Informe o Partner ID."}</p>
          </div>

          <div className="rounded-xl border bg-background p-4">
            <h3 className="font-semibold">TikTok Pixel</h3>
            <p className="mt-1 text-xs text-muted-foreground">Mede visitas e conversões para campanhas TikTok.</p>
            <Input className="mt-3" value={trackingDraft.tiktokPixelId} onChange={(e) => setTrackingDraft((v) => ({ ...v, tiktokPixelId: e.target.value }))} placeholder="Pixel ID TikTok" />
            <p className="mt-2 text-[11px] text-muted-foreground">{status?.tracking?.tiktokPixel ? "Configurado" : "Informe o Pixel ID."}</p>
          </div>
        </div>

        {trackingHealth && (
          <div className="mt-4 rounded-xl border bg-background p-4">
            <h3 className="font-semibold">Resultado do teste</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {trackingHealth.sitePublished ? "Site Vendor.ai publicado: tags configuradas podem ser injetadas automaticamente." : "Nenhum site Vendor.ai publicado foi encontrado para este tenant."}
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(trackingHealth.configured || {}).map(([key, configured]) => (
                <div key={key} className="rounded-lg border px-3 py-2 text-xs">
                  <span className="font-medium">{key}</span>
                  <span className={configured ? "ml-2 text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : "ml-2 text-muted-foreground"}>
                    {configured ? (trackingHealth.installedOnVendorSite?.[key] ? "Configurado · site pronto" : "Configurado · aguardando site") : "Não configurado"}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded-lg border px-3 py-2 text-xs">
              <span className="font-medium">Meta Conversions API</span>
              <span className={trackingHealth.metaCapi?.ready ? "ml-2 text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : "ml-2 text-amber-600 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300"}>
                {trackingHealth.metaCapi?.ready ? "Pronta para envio com consentimento" : "Pré-requisitos incompletos ou ativação controlada ainda não liberada"}
              </span>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {([
            ["ga4", "Como encontrar GA4"],
            ["gtm", "Como encontrar GTM"],
            ["google-ads", "Como encontrar Google Ads"],
            ["meta", "Como encontrar Meta Pixel"],
            ["linkedin", "Como encontrar LinkedIn"],
            ["tiktok", "Como encontrar TikTok"],
          ] as const).map(([key, label]) => (
            <Button key={key} size="sm" variant="outline" onClick={() => setTrackingGuide(trackingGuide === key ? null : key)}>
              {label}
            </Button>
          ))}
        </div>

        {trackingGuide && (
          <div className="mt-4 rounded-xl border bg-background p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="font-semibold">Passo a passo</h3>
                <ol className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {trackingGuides[trackingGuide].steps.map((step, index) => <li key={step}>{index + 1}. {step}</li>)}
                </ol>
              </div>
              <Button size="sm" onClick={() => window.open(trackingGuides[trackingGuide].url, "_blank", "noopener,noreferrer")}>
                {trackingGuides[trackingGuide].label}
              </Button>
            </div>
          </div>
        )}

        {trackingDraft.gtmContainerId.trim() && (trackingDraft.metaPixelId.trim() || trackingDraft.linkedinInsightTagId.trim() || trackingDraft.tiktokPixelId.trim()) && (
          <div className="mt-4 rounded-lg border border-amber-500/30/30/60 bg-amber-500/15/10/50 p-3 text-xs text-amber-900 dark:text-amber-200 dark:text-amber-200 dark:text-amber-300">
            Atenção a duplicidade: se estes pixels já estiverem instalados dentro do GTM, não cadastre também o mesmo pixel diretamente aqui.
          </div>
        )}
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-semibold">Saúde das conexões</h2>
            <p className="text-sm text-muted-foreground">
              {loading ? "Verificando conexões..." : `${connectedCount} conectadas · ${attentionCount} precisam de atenção · ${tenantCatalog.length} opções no catálogo`}
            </p>
          </div>
          <div className="w-full lg:max-w-sm">
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar Google, ERP, Pix, API..." />
          </div>
        </div>

        <div className="mt-5 space-y-6">
          {Object.entries(groupedRows).map(([category, categoryRows]) => (
            <section key={category}>
              <div className="mb-2">
                <h3 className="text-sm font-semibold">{category}</h3>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {categoryRows.map((row) => (
            <div key={row.key} data-integration-key={row.key} className="rounded-xl border bg-background p-4 data-[integration-focus=true]:ring-2 data-[integration-focus=true]:ring-primary">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{row.label}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{row.description}</p>
                  {row.usedBy && <p className="mt-2 text-[11px] text-muted-foreground"><span className="font-medium">Usado por:</span> {row.usedBy}</p>}
                </div>
                <span className={row.connected ? "text-xs font-semibold text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : row.attention ? "text-xs font-semibold text-amber-600 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "text-xs font-semibold text-muted-foreground"}>
                  {row.connected ? "Conectado" : row.attention ? "Atenção" : "Desconectado"}
                </span>
              </div>
              {row.detail && <p className="mt-3 text-sm">{row.detail}</p>}

              {row.key === "asaas" && !row.connected ? (
                <div className="mt-4 flex gap-2">
                  <Input type="password" value={asaasKey} onChange={(event) => setAsaasKey(event.target.value)} placeholder="Chave da API Asaas" />
                  <Button disabled={!asaasKey.trim() || busy === "asaas"} onClick={() => void validateCredential("asaas")}>Validar</Button>
                </div>
              ) : row.key === "zapsign" && !row.connected ? (
                <div className="mt-4 flex gap-2">
                  <Input type="password" value={zapsignKey} onChange={(event) => setZapsignKey(event.target.value)} placeholder="Token da API ZapSign" />
                  <Button disabled={!zapsignKey.trim() || busy === "zapsign"} onClick={() => void validateCredential("zapsign")}>Validar</Button>
                </div>
              ) : row.key === "email-webmail" && !row.connected ? (
                <div className="mt-4 space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input value={webmail.email} onChange={(e) => setWebmail((v) => ({ ...v, email: e.target.value }))} placeholder="E-mail (ex.: contato@empresa.com.br)" />
                    <Input value={webmail.username} onChange={(e) => setWebmail((v) => ({ ...v, username: e.target.value }))} placeholder="Usuário do e-mail" />
                    <Input type="password" value={webmail.password} onChange={(e) => setWebmail((v) => ({ ...v, password: e.target.value }))} placeholder="Senha ou senha de aplicativo" />
                    <div />
                    <Input value={webmail.imapHost} onChange={(e) => setWebmail((v) => ({ ...v, imapHost: e.target.value }))} placeholder="Servidor IMAP" />
                    <Input type="number" value={webmail.imapPort} onChange={(e) => setWebmail((v) => ({ ...v, imapPort: Number(e.target.value) || 993 }))} placeholder="Porta IMAP" />
                    <Input value={webmail.smtpHost} onChange={(e) => setWebmail((v) => ({ ...v, smtpHost: e.target.value }))} placeholder="Servidor SMTP" />
                    <Input type="number" value={webmail.smtpPort} onChange={(e) => setWebmail((v) => ({ ...v, smtpPort: Number(e.target.value) || 465 }))} placeholder="Porta SMTP" />
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={webmail.imapSecure} onChange={(e) => setWebmail((v) => ({ ...v, imapSecure: e.target.checked }))} />
                      IMAP SSL/TLS
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={webmail.smtpSecure} onChange={(e) => setWebmail((v) => ({ ...v, smtpSecure: e.target.checked }))} />
                      SMTP SSL/TLS
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <input type="checkbox" checked={webmail.smtpStartTls} onChange={(e) => setWebmail((v) => ({ ...v, smtpStartTls: e.target.checked }))} />
                      SMTP STARTTLS
                    </label>
                  </div>
                  <textarea
                    value={webmail.signature}
                    onChange={(e) => setWebmail((v) => ({ ...v, signature: e.target.value }))}
                    placeholder="Assinatura automática (opcional)"
                    rows={3}
                    className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" disabled={!webmail.password || busy === "email-webmail-test"} onClick={() => void testWebmail()}>
                      {busy === "email-webmail-test" ? "Testando..." : "Testar conexão"}
                    </Button>
                    <Button disabled={!webmail.password || busy === "email-webmail"} onClick={() => void saveWebmail()}>
                      {busy === "email-webmail" ? "Conectando..." : "Conectar Webmail"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">A senha é criptografada no servidor e nunca é devolvida pela API.</p>
                </div>
              ) : row.connected && (row.key === "email-google" || row.key === "email-microsoft" || row.key === "email-webmail") ? (
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Assinatura automática</label>
                    <textarea
                      value={emailSignatures[row.key === "email-google" ? "google" : row.key === "email-microsoft" ? "microsoft" : "webmail"]}
                      onChange={(event) => {
                        const provider = row.key === "email-google" ? "google" : row.key === "email-microsoft" ? "microsoft" : "webmail";
                        setEmailSignatures((current) => ({ ...current, [provider]: event.target.value }));
                      }}
                      placeholder={"Ex.: Marcos\nVendor.ai\n(49) ..."}
                      rows={4}
                      className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {row.key === "email-webmail" ? (
                      <>
                        <Button
                          variant="outline"
                          disabled={busy === "email-webmail-connected-test"}
                          onClick={() => void testConnectedWebmail()}
                        >
                          {busy === "email-webmail-connected-test" ? "Testando..." : "Testar conexão"}
                        </Button>
                        <Button
                          disabled={busy === "email-webmail-sync"}
                          onClick={() => void syncEmail("email-webmail")}
                        >
                          {busy === "email-webmail-sync" ? "Sincronizando..." : "Sincronizar agora"}
                        </Button>
                        <Button
                          variant="outline"
                          disabled={busy === "email-webmail-disconnect"}
                          onClick={() => void disconnectWebmail()}
                        >
                          Desconectar
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          disabled={busy === row.key}
                          onClick={() => void handleRowAction(row)}
                        >
                          Reconectar
                        </Button>
                        <Button
                          disabled={busy === `${row.key}-sync`}
                          onClick={() => void syncEmail(row.key)}
                        >
                          {busy === `${row.key}-sync` ? "Sincronizando..." : "Sincronizar agora"}
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      disabled={busy === `${row.key}-signature`}
                      onClick={() => void saveEmailSignature(row.key)}
                    >
                      {busy === `${row.key}-signature` ? "Salvando..." : "Salvar assinatura"}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  className="mt-4"
                  variant={row.connected ? "outline" : "default"}
                  disabled={busy === row.key}
                  onClick={() => void handleRowAction(row)}
                >
                  {rowActionLabel(row)}
                </Button>
              )}

              <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setHelpKey(helpKey === row.key ? null : row.key)}
                >
                  {helpKey === row.key ? "Ocultar ajuda" : "Ajuda passo a passo"}
                </Button>
                {INTEGRATION_SUPPORT[row.key].providerUrl && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => window.open(INTEGRATION_SUPPORT[row.key].providerUrl, "_blank", "noopener,noreferrer")}
                  >
                    {INTEGRATION_SUPPORT[row.key].providerLabel ?? "Abrir provedor"}
                  </Button>
                )}
              </div>

              {helpKey === row.key && (
                <div className="mt-3 rounded-lg border bg-muted/30 p-3">
                  <p className="text-xs font-semibold">Como integrar</p>
                  {row.attention && row.detail && (
                    <p className="mt-2 rounded-md border border-amber-500/30/30/60 bg-amber-500/15/10/60 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-200 dark:text-amber-200 dark:text-amber-300">
                      Antes de continuar: {row.detail}
                    </p>
                  )}
                  <ol className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                    {INTEGRATION_SUPPORT[row.key].steps.map((step, index) => (
                      <li key={step}>{index + 1}. {step}</li>
                    ))}
                  </ol>
                  {INTEGRATION_SUPPORT[row.key].note && (
                    <p className="mt-2 text-[11px] text-muted-foreground">{INTEGRATION_SUPPORT[row.key].note}</p>
                  )}
                  <p className="mt-3 text-[11px] font-medium">
                    O Vendor.ai acompanha o status e, quando identificar uma pendência, mostra o próximo passo necessário.
                  </p>
                </div>
              )}
            </div>
          ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Adicionar conexão</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Conectores de negócio disponíveis para o tenant. Infraestrutura interna do Vendor.ai não aparece aqui.
          </p>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {tenantCatalog.slice(0, 18).map((item) => {
            const configured = item.status && !["not_configured", "disabled"].includes(item.status);
            const healthy = item.status === "connected" && Number(item.overallHealthPercent || 0) >= 80;
            return (
              <div key={item.providerKey} className="rounded-xl border bg-background p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{item.name}</h3>
                    <p className="mt-1 text-xs text-muted-foreground">{(item.capabilities || []).slice(0, 5).join(" · ") || item.category}</p>
                  </div>
                  <span className={healthy ? "text-xs font-semibold text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : configured ? "text-xs font-semibold text-amber-600 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "text-xs font-semibold text-muted-foreground"}>
                    {healthy ? "Conectado" : configured ? "Revisar" : "Disponível"}
                  </span>
                </div>
                <p className="mt-3 text-[11px] text-muted-foreground">Autenticação: {item.authType.replaceAll("_", " ")}</p>
                <div className="mt-2 space-y-1 text-[11px] text-muted-foreground">
                  <p>Saúde: {Math.round(Number(item.overallHealthPercent || 0))}%</p>
                  <p>Última verificação: {item.lastHealthCheckAt ? new Date(item.lastHealthCheckAt).toLocaleString("pt-BR") : "Nunca"}</p>
                  {item.lastSyncAt && <p>Última sincronização: {new Date(item.lastSyncAt).toLocaleString("pt-BR")}</p>}
                </div>
                {item.lastErrorMessage && <p className="mt-2 text-xs text-destructive">{item.lastErrorMessage}</p>}
                <Button className="mt-4" variant="outline" onClick={() => toast({
                  title: configured ? `${item.name}: revisar conexão` : `${item.name}: configuração assistida`,
                  description: configured
                    ? "Use o health check da integração para validar autenticação, sincronização e webhooks."
                    : "O conector está catalogado. A conexão só deve ser marcada como ativa depois de autenticação e teste real.",
                })}>
                  {configured ? "Revisar conexão" : "Configurar"}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border bg-card p-5">
        <div>
          <h2 className="font-semibold">Integrações personalizadas</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Para sistemas sem conector nativo, use API direta, webhook ou n8n. Segredos nunca devem ser salvos sem criptografia e teste real.
          </p>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {[
            { key: "api" as const, title: "API personalizada", text: "Conecte ERP, sistema legado ou serviço próprio por HTTPS com autenticação segura." },
            { key: "webhook" as const, title: "Webhook", text: "Gere uma URL exclusiva do tenant e valide eventos assinados em tempo real." },
            { key: "n8n" as const, title: "n8n", text: "Conecte uma instância n8n e use workflows para orquestrar sistemas sem conector nativo." },
          ].map((item) => (
            <div key={item.key} className="rounded-xl border bg-background p-4">
              <h3 className="font-semibold">{item.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{item.text}</p>
              <Button className="mt-4" variant="outline" onClick={() => {
                setShowCustomGuide(showCustomGuide === item.key ? null : item.key);
                setLastWebhookSetup(null);
              }}>
                {showCustomGuide === item.key ? "Fechar configuração" : "Configurar"}
              </Button>

              {showCustomGuide === item.key && (
                <div className="mt-4 space-y-3 rounded-lg border bg-muted/30 p-3">
                  <Input value={customDraft.name} onChange={(e) => setCustomDraft((v) => ({ ...v, name: e.target.value }))} placeholder="Nome da conexão" />

                  {item.key !== "webhook" && (
                    <>
                      <Input value={customDraft.baseUrl} onChange={(e) => setCustomDraft((v) => ({ ...v, baseUrl: e.target.value }))} placeholder={item.key === "n8n" ? "https://n8n.suaempresa.com" : "https://api.sistema.com"} />
                      <div className="grid gap-2 sm:grid-cols-2">
                        <select
                          value={customDraft.authType}
                          onChange={(e) => setCustomDraft((v) => ({ ...v, authType: e.target.value as typeof v.authType }))}
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                        >
                          <option value="none">Sem autenticação</option>
                          <option value="api_key">API Key</option>
                          <option value="bearer">Bearer Token</option>
                          <option value="basic">Basic Auth</option>
                        </select>
                        <Input value={customDraft.healthPath} onChange={(e) => setCustomDraft((v) => ({ ...v, healthPath: e.target.value }))} placeholder="/health" />
                      </div>
                      {customDraft.authType === "api_key" && (
                        <Input value={customDraft.apiKeyHeader} onChange={(e) => setCustomDraft((v) => ({ ...v, apiKeyHeader: e.target.value }))} placeholder="Header da API Key, ex.: X-API-Key" />
                      )}
                      {customDraft.authType !== "none" && (
                        <Input type="password" value={customDraft.credential} onChange={(e) => setCustomDraft((v) => ({ ...v, credential: e.target.value }))} placeholder={customDraft.authType === "basic" ? "usuario:senha" : "Credencial"} />
                      )}
                    </>
                  )}

                  {item.key === "webhook" && (
                    <p className="text-xs text-muted-foreground">O Vendor.ai gerará uma URL exclusiva e um segredo. O sistema externo deverá enviar esse segredo no header indicado.</p>
                  )}

                  <Button disabled={busy === `custom-${item.key}`} onClick={() => void createCustomIntegration(item.key)}>
                    {busy === `custom-${item.key}` ? "Salvando..." : item.key === "webhook" ? "Gerar webhook seguro" : "Salvar conexão"}
                  </Button>

                  {item.key === "webhook" && lastWebhookSetup && (
                    <div className="rounded-md border bg-background p-3 text-xs">
                      <p className="font-medium">Copie estes dados agora</p>
                      <p className="mt-2 break-all"><strong>URL:</strong> {window.location.origin}{lastWebhookSetup.path}</p>
                      <p className="mt-2 break-all"><strong>Header:</strong> {lastWebhookSetup.secretHeader}</p>
                      <p className="mt-2 break-all"><strong>Segredo:</strong> {lastWebhookSetup.secret}</p>
                      <p className="mt-2 text-muted-foreground">O segredo não será exibido novamente.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {customIntegrations.length > 0 && (
          <div className="mt-6">
            <h3 className="text-sm font-semibold">Conexões personalizadas salvas</h3>
            <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {customIntegrations.map((connection) => (
                <div key={connection.id} className="rounded-xl border bg-background p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="font-semibold">{connection.name}</h4>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {connection.kind.toUpperCase()} {connection.baseUrl ? `· ${connection.baseUrl}` : "· webhook de entrada"}
                      </p>
                    </div>
                    <span className={connection.status === "connected" ? "text-xs font-semibold text-emerald-600 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300" : connection.status === "error" ? "text-xs font-semibold text-red-600 dark:text-red-300 dark:text-red-300 dark:text-red-300" : "text-xs font-semibold text-amber-600 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300"}>
                      {connection.status === "connected" ? "Conectado" : connection.status === "error" ? "Erro" : "Atenção"}
                    </span>
                  </div>
                  {connection.lastError && <p className="mt-3 text-xs text-destructive">{connection.lastError}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="outline" disabled={busy === `custom-test-${connection.id}`} onClick={() => void testCustomIntegration(connection)}>
                      {busy === `custom-test-${connection.id}` ? "Testando..." : "Testar conexão"}
                    </Button>
                    <Button variant="outline" disabled={busy === `custom-delete-${connection.id}`} onClick={() => void removeCustomIntegration(connection)}>
                      Remover
                    </Button>
                  </div>
                  {connection.kind === "webhook" && !connection.lastEventAt && (
                    <p className="mt-3 text-[11px] text-muted-foreground">Aguardando o primeiro evento assinado para confirmar a conexão.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
        </div>
      )}
    </div>
  );
}
