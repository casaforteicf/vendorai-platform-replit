import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useGetPublicSite, getGetPublicSiteQueryKey } from "@workspace/api-client-react";
import { useState, useEffect } from "react";
import { MessageCircle, Phone, Mail, Star, ChevronDown, ShoppingCart, X, Loader2 } from "lucide-react";

const queryClient = new QueryClient();

type CheckoutProduct = { sku: string | null | undefined; nome: string; precoBase: string; unidade: string };

function CheckoutModal({
  produto,
  siteSlug,
  primaryColor,
  whatsappUrl,
  onClose,
}: {
  produto: CheckoutProduct;
  siteSlug: string;
  primaryColor: string;
  whatsappUrl: string | null;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!produto.sku) {
      setStatus("error");
      setErrorMsg("Este produto não está disponível para compra online no momento.");
      return;
    }
    setStatus("loading");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/public/tenant-commerce/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteSlug,
          customer: { name, email, phone: phone || undefined },
          billingType: "UNDEFINED",
          items: [{ sku: produto.sku, quantity: 1 }],
          pageUrl: window.location.href,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.paymentUrl) {
        setStatus("error");
        setErrorMsg(json.error || "Não foi possível iniciar o pagamento. Tente novamente.");
        return;
      }
      window.location.href = json.paymentUrl;
    } catch {
      setStatus("error");
      setErrorMsg("Não foi possível conectar ao servidor de pagamento. Tente novamente.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()} className="bg-card rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <h3 className="font-bold text-foreground">Finalizar compra</h3>
          <button onClick={onClose} aria-label="Fechar" className="text-muted-foreground hover:text-muted-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-5 py-4">
          <p className="text-sm text-muted-foreground mb-1">{produto.nome}</p>
          <p className="text-2xl font-extrabold mb-4" style={{ color: primaryColor }}>
            R$ {parseFloat(produto.precoBase).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
            <span className="text-xs font-normal text-muted-foreground ml-1">/ {produto.unidade}</span>
          </p>
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <input
              required
              type="text"
              placeholder="Seu nome completo"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="border border-border rounded-xl px-4 py-2.5 text-sm outline-none focus:border-border"
            />
            <input
              required
              type="email"
              placeholder="Seu e-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="border border-border rounded-xl px-4 py-2.5 text-sm outline-none focus:border-border"
            />
            <input
              type="tel"
              placeholder="Telefone (opcional)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="border border-border rounded-xl px-4 py-2.5 text-sm outline-none focus:border-border"
            />
            {errorMsg && <p className="text-xs text-red-500 dark:text-red-300 dark:text-red-300 dark:text-red-300">{errorMsg}</p>}
            <button
              type="submit"
              disabled={status === "loading"}
              className="flex items-center justify-center gap-2 text-white font-semibold py-3 rounded-xl transition-opacity hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: primaryColor }}
            >
              {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {status === "loading" ? "Preparando pagamento..." : "Ir para o pagamento"}
            </button>
            {whatsappUrl && (
              <a
                href={`${whatsappUrl}?text=${encodeURIComponent(`Olá! Tenho interesse no produto: ${produto.nome}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-center text-xs text-muted-foreground hover:text-muted-foreground mt-1"
              >
                Prefiro combinar pelo WhatsApp
              </a>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: 5 }).map((_, i) => (
        <Star key={i} className={`h-3.5 w-3.5 ${i < n ? "fill-yellow-400 text-amber-400 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300" : "text-muted-foreground"}`} />
      ))}
    </div>
  );
}

function FaqItem({ pergunta, resposta, color }: { pergunta: string; resposta: string; color: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b last:border-b-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full text-left py-4 flex items-start justify-between gap-3 font-medium text-foreground hover:text-foreground transition-colors"
      >
        <span>{pergunta}</span>
        <ChevronDown className={`h-5 w-5 flex-shrink-0 transition-transform text-muted-foreground ${open ? "rotate-180" : ""}`} style={{ color: open ? color : undefined }} />
      </button>
      {open && <p className="pb-4 text-muted-foreground text-sm leading-relaxed">{resposta}</p>}
    </div>
  );
}

// Botão opcional "Projete sua casa" (link público do pré-projeto Arqdor) no site montado em
// blocos. O site em HTML gerado já recebe o botão pelo servidor.
function ArqdorSiteButton({ slug }: { slug: string }) {
  const [button, setButton] = useState<{ path: string; label: string; color: string } | null>(null);
  useEffect(() => {
    fetch(`/api/public/arqdor/${encodeURIComponent(slug)}/site-button`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setButton(data?.enabled ? data : null))
      .catch(() => setButton(null));
  }, [slug]);
  if (!button) return null;
  const host = window.location.hostname;
  const appOrigin = host.endsWith("appvendorai.com") && !host.startsWith("app.") ? "https://app.appvendorai.com" : window.location.origin;
  return (
    <a
      href={`${appOrigin}${button.path}`}
      target="_blank"
      rel="noopener"
      className="fixed bottom-4 left-4 z-[60] inline-flex items-center gap-2 rounded-full px-5 py-3.5 text-[15px] font-semibold text-white shadow-2xl"
      style={{ background: button.color }}
    >
      🏠 {button.label}
    </a>
  );
}

function TenantSite({ slug }: { slug: string }) {
  const [htmlStatus, setHtmlStatus] = useState<"checking" | "available" | "unavailable">("checking");
  const [checkoutProduto, setCheckoutProduto] = useState<CheckoutProduct | null>(null);

  useEffect(() => {
    fetch(`/api/public/${slug}/site-html`, { method: "HEAD" })
      .then((r) => setHtmlStatus(r.ok ? "available" : "unavailable"))
      .catch(() => setHtmlStatus("unavailable"));
  }, [slug]);

  const { data, isLoading, isError } = useGetPublicSite(slug, {
    query: { queryKey: getGetPublicSiteQueryKey(slug), enabled: !!slug && htmlStatus === "unavailable" },
  });

  if (htmlStatus === "available") {
    return (
      <iframe
        src={`/api/public/${slug}/site-html`}
        title="Site"
        style={{ width: "100%", height: "100vh", border: "none", display: "block" }}
        allow="fullscreen"
      />
    );
  }

  if (htmlStatus === "checking" || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-card">
        <div className="animate-spin h-10 w-10 border-4 border-blue-500/30/30 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-muted/40 gap-4 px-4 text-center">
        <div className="w-16 h-16 rounded-full bg-muted/40 flex items-center justify-center text-3xl">🌐</div>
        <h1 className="text-xl font-semibold text-foreground">Site não encontrado</h1>
        <p className="text-muted-foreground text-sm max-w-xs">Este link não está disponível ou o site está desativado.</p>
      </div>
    );
  }

  const { businessProfile, produtos, siteConfig: sc, tenant } = data;
  const siteConfig = sc as typeof sc & { generatedContent?: Record<string, unknown>; heroImageUrl?: string | null; tipo?: string };
  const bp = businessProfile as (typeof businessProfile & { diferenciais?: string | null }) | null;
  const gen = (siteConfig.generatedContent ?? {}) as Record<string, unknown>;

  type GenHero = { headline?: string; subheadline?: string; cta?: string; cta2?: string };
  type GenSobre = { titulo?: string; texto?: string };
  type GenServico = { titulo: string; descricao: string; emoji: string };
  type GenDiferencial = { titulo: string; texto: string; icone: string };
  type GenDepoimento = { nome: string; cargo: string; empresa: string; texto: string; estrelas: number };
  type GenFaq = { pergunta: string; resposta: string };
  type GenCtaFinal = { titulo?: string; texto?: string; botao?: string };
  type GenCores = { primaria?: string; secundaria?: string; acento?: string };
  type GenEcommerce = { titulo?: string; descricao?: string; frete?: string; pagamento?: string; garantia?: string };

  const cores = gen.cores as GenCores | undefined;
  const primaryColor = cores?.primaria ?? siteConfig.corPrimaria ?? "#1e3a5f";
  const secondaryColor = cores?.secundaria ?? "#f8fafc";
  const accentColor = cores?.acento ?? "#3b82f6";

  const companyName = bp?.nomeFantasia ?? tenant.name ?? tenant.slug;
  const isEcommerce = siteConfig.tipo === "ecommerce";
  const whatsapp = siteConfig.whatsappContato ?? businessProfile?.telefone ?? null;
  const whatsappUrl = whatsapp ? `https://wa.me/${String(whatsapp).replace(/\D/g, "")}` : null;

  const hero = gen.hero as GenHero | undefined;
  const heroHeadline = hero?.headline ?? companyName;
  const heroSub = hero?.subheadline ?? String(siteConfig.tagline ?? businessProfile?.vertical ?? "");
  const heroCta = hero?.cta ?? (whatsappUrl ? "Falar pelo WhatsApp" : "Saiba mais");
  const heroCta2 = hero?.cta2;
  const sobre = gen.sobre as GenSobre | undefined;
  const servicos = (gen.servicos as GenServico[] | undefined) ?? [];
  const diferenciais = (gen.diferenciais as GenDiferencial[] | undefined) ?? [];
  const depoimentos = (gen.depoimentos as GenDepoimento[] | undefined) ?? [];
  const faq = (gen.faq as GenFaq[] | undefined) ?? [];
  const ctaFinal = gen.cta_final as GenCtaFinal | undefined;
  const slogan = String(gen.slogan ?? companyName);
  const ecommerce = gen.ecommerce as GenEcommerce | undefined;
  const heroImageUrl = siteConfig.heroImageUrl;

  return (
    <div className="min-h-screen bg-card font-sans antialiased">
      <section className="relative min-h-[520px] flex items-center justify-center overflow-hidden">
        {heroImageUrl ? (
          <>
            <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${heroImageUrl})` }} />
            <div className="absolute inset-0" style={{ backgroundColor: primaryColor, opacity: 0.72 }} />
          </>
        ) : (
          <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${primaryColor} 0%, ${accentColor} 100%)` }} />
        )}
        <div className="relative z-10 text-center px-6 py-24 max-w-3xl mx-auto">
          <p className="text-white/70 text-sm font-medium tracking-widest uppercase mb-4">{companyName}</p>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-white leading-tight tracking-tight mb-6">{heroHeadline}</h1>
          {heroSub && <p className="text-white/90 text-lg sm:text-xl max-w-xl mx-auto mb-8 leading-relaxed">{heroSub}</p>}
          <div className="flex flex-wrap gap-3 justify-center">
            {whatsappUrl ? (
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-card font-semibold py-3.5 px-7 rounded-full shadow-lg hover:shadow-xl transition-all hover:scale-105 text-sm" style={{ color: primaryColor }}>
                <MessageCircle className="h-4 w-4 text-green-500" />{heroCta}
              </a>
            ) : (
              <button className="inline-flex items-center gap-2 bg-card font-semibold py-3.5 px-7 rounded-full shadow-lg text-sm" style={{ color: primaryColor }}>{heroCta}</button>
            )}
            {heroCta2 && <button className="inline-flex items-center gap-2 border-2 border-white/60 text-white font-medium py-3.5 px-7 rounded-full hover:bg-card/10 transition-all text-sm">{heroCta2}</button>}
          </div>
        </div>
      </section>

      {diferenciais.length > 0 && (
        <section className="py-10 px-6" style={{ backgroundColor: secondaryColor }}>
          <div className="max-w-5xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-6">
            {diferenciais.map((d, i) => (
              <div key={i} className="text-center">
                <div className="text-3xl mb-2">{d.icone}</div>
                <p className="font-bold text-sm text-foreground">{d.titulo}</p>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{d.texto}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {(sobre || bp?.diferenciais) && (
        <section className="py-20 px-6 bg-card">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-4">{sobre?.titulo ?? `Sobre a ${companyName}`}</h2>
            <div className="w-12 h-1 rounded-full mx-auto mb-6" style={{ backgroundColor: accentColor }} />
            <p className="text-muted-foreground leading-relaxed text-base whitespace-pre-line">{sobre?.texto ?? bp?.diferenciais ?? ""}</p>
          </div>
        </section>
      )}

      {servicos.length > 0 && (
        <section className="py-20 px-6" style={{ backgroundColor: secondaryColor }}>
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">{isEcommerce ? "Nossos Produtos" : "O que oferecemos"}</h2>
              <div className="w-12 h-1 rounded-full mx-auto" style={{ backgroundColor: accentColor }} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {servicos.map((s, i) => (
                <div key={i} className="bg-card rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow border border-border flex flex-col gap-3">
                  <div className="text-3xl">{s.emoji}</div>
                  <h3 className="font-bold text-foreground">{s.titulo}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed flex-1">{s.descricao}</p>
                  {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold mt-2 hover:underline" style={{ color: accentColor }}>Saiba mais →</a>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {isEcommerce && produtos.length > 0 && (
        <section className="py-20 px-6 bg-card">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-4">
              <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">{ecommerce?.titulo ?? "Nossa Loja"}</h2>
              <div className="w-12 h-1 rounded-full mx-auto mb-4" style={{ backgroundColor: accentColor }} />
              {ecommerce?.descricao && <p className="text-muted-foreground text-sm max-w-lg mx-auto">{ecommerce.descricao}</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {produtos.map((produto) => (
                <div key={produto.id} className="border border-border rounded-2xl overflow-hidden hover:shadow-md transition-shadow flex flex-col">
                  <div className="h-44 flex items-center justify-center text-5xl" style={{ background: `linear-gradient(135deg, ${primaryColor}15 0%, ${accentColor}15 100%)` }}>🛍️</div>
                  <div className="p-5 flex flex-col gap-2 flex-1">
                    <h3 className="font-bold text-foreground">{produto.nome}</h3>
                    {produto.descricao && <p className="text-sm text-muted-foreground flex-1 leading-relaxed">{produto.descricao}</p>}
                    <div className="flex items-center justify-between mt-3">
                      <div>
                        <span className="text-xs text-muted-foreground">R$ </span>
                        <span className="text-xl font-extrabold" style={{ color: primaryColor }}>{parseFloat(produto.precoBase).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</span>
                        <span className="text-xs text-muted-foreground ml-1">/ {produto.unidade}</span>
                      </div>
                      <button
                        onClick={() => setCheckoutProduto({ sku: produto.sku, nome: produto.nome, precoBase: produto.precoBase, unidade: produto.unidade })}
                        className="flex items-center gap-1.5 text-white text-xs font-semibold px-4 py-2 rounded-full transition-opacity hover:opacity-90"
                        style={{ backgroundColor: primaryColor }}
                      >
                        <ShoppingCart className="h-3 w-3" /> Comprar
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {depoimentos.length > 0 && (
        <section className="py-20 px-6" style={{ backgroundColor: secondaryColor }}>
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">O que dizem os clientes</h2>
              <div className="w-12 h-1 rounded-full mx-auto" style={{ backgroundColor: accentColor }} />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {depoimentos.map((d, i) => (
                <div key={i} className="bg-card rounded-2xl p-6 shadow-sm border border-border flex flex-col gap-3">
                  <Stars n={d.estrelas} />
                  <p className="text-foreground text-sm leading-relaxed flex-1">"{d.texto}"</p>
                  <div className="pt-2 border-t">
                    <p className="font-semibold text-foreground text-sm">{d.nome}</p>
                    <p className="text-xs text-muted-foreground">{d.cargo} — {d.empresa}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {faq.length > 0 && (
        <section className="py-20 px-6 bg-card">
          <div className="max-w-2xl mx-auto">
            <div className="text-center mb-10">
              <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Perguntas Frequentes</h2>
              <div className="w-12 h-1 rounded-full mx-auto" style={{ backgroundColor: accentColor }} />
            </div>
            <div className="divide-y rounded-2xl border bg-card overflow-hidden px-6">
              {faq.map((f, i) => <FaqItem key={i} pergunta={f.pergunta} resposta={f.resposta} color={accentColor} />)}
            </div>
          </div>
        </section>
      )}

      {(ctaFinal || whatsappUrl) && (
        <section className="py-20 px-6 text-white text-center" style={{ background: `linear-gradient(135deg, ${primaryColor} 0%, ${accentColor} 100%)` }}>
          <div className="max-w-xl mx-auto">
            <h2 className="text-3xl font-extrabold mb-4">{ctaFinal?.titulo ?? "Pronto para começar?"}</h2>
            {ctaFinal?.texto && <p className="text-white/80 mb-8 leading-relaxed">{ctaFinal.texto}</p>}
            {whatsappUrl && (
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-card font-bold py-4 px-8 rounded-full shadow-xl hover:shadow-2xl transition-all hover:scale-105" style={{ color: primaryColor }}>
                <MessageCircle className="h-5 w-5 text-green-500" />{ctaFinal?.botao ?? "Falar pelo WhatsApp"}
              </a>
            )}
          </div>
        </section>
      )}

      {(businessProfile?.telefone || businessProfile?.email) && (
        <section className="py-16 px-6 bg-muted/40">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-xl font-bold text-foreground mb-6">Entre em contato</h2>
            <div className="flex flex-wrap items-center justify-center gap-6">
              {whatsapp && whatsappUrl && (
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-foreground hover:text-green-600 transition-colors">
                  <MessageCircle className="h-5 w-5 text-green-500" />
                  <span className="font-medium text-sm">{whatsapp}</span>
                </a>
              )}
              {businessProfile?.telefone && (
                <a href={`tel:${businessProfile.telefone}`} className="flex items-center gap-2 text-foreground hover:text-blue-600 dark:text-blue-300 dark:text-blue-300 dark:text-blue-300 transition-colors">
                  <Phone className="h-4 w-4" style={{ color: primaryColor }} />
                  <span className="font-medium text-sm">{businessProfile.telefone}</span>
                </a>
              )}
              {businessProfile?.email && (
                <a href={`mailto:${businessProfile.email}`} className="flex items-center gap-2 text-foreground hover:text-blue-600 dark:text-blue-300 dark:text-blue-300 dark:text-blue-300 transition-colors">
                  <Mail className="h-4 w-4" style={{ color: primaryColor }} />
                  <span className="font-medium text-sm">{businessProfile.email}</span>
                </a>
              )}
            </div>
          </div>
        </section>
      )}

      <footer className="py-10 px-6 text-center text-white/70 text-sm" style={{ backgroundColor: primaryColor }}>
        <p className="font-semibold text-white mb-1">{slogan}</p>
        <p>© {new Date().getFullYear()} {companyName}. Todos os direitos reservados.</p>
        <p className="mt-3 opacity-40 text-xs">Criado com VendorAI</p>
      </footer>

      {whatsappUrl && (
        <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="fixed bottom-6 right-6 bg-green-500 hover:bg-green-600 text-white rounded-full p-4 shadow-2xl hover:shadow-3xl transition-all hover:scale-110 z-50" aria-label="WhatsApp">
          <MessageCircle className="h-6 w-6" />
        </a>
      )}

      <ArqdorSiteButton slug={slug} />

      {checkoutProduto && (
        <CheckoutModal
          produto={checkoutProduto}
          siteSlug={slug}
          primaryColor={primaryColor}
          whatsappUrl={whatsappUrl}
          onClose={() => setCheckoutProduto(null)}
        />
      )}
    </div>
  );
}

export default function SubdomainSite({ slug }: { slug: string }) {
  return (
    <QueryClientProvider client={queryClient}>
      <TenantSite slug={slug} />
    </QueryClientProvider>
  );
}
