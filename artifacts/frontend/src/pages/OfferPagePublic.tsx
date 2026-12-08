import { useEffect, useState } from "react";

/**
 * Endereço público da página de oferta. O HTML vem pronto do servidor
 * (somente revisão publicada) e é exibido em um iframe de documento inteiro.
 */
export default function OfferPagePublic() {
  const slug = (typeof window !== "undefined" ? window.location.pathname.split("/").filter(Boolean).pop() : "") ?? "";
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    document.title = "Oferta";
    fetch(`/api/public/offer-pages/${encodeURIComponent(slug)}`, { credentials: "omit" })
      .then(async (response) => {
        const body = await response.text();
        if (!active) return;
        if (!response.ok) {
          setError(response.status === 404 ? "Esta oferta não existe ou ainda não foi publicada." : "Não foi possível carregar a oferta.");
          return;
        }
        setHtml(body);
        const title = body.match(/<title>([^<]+)<\/title>/i)?.[1];
        if (title) document.title = title;
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar a oferta.");
      });
    return () => {
      active = false;
    };
  }, [slug]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="max-w-md text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Vendor.ai</p>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">Oferta indisponível</h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!html) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-slate-700" />
      </div>
    );
  }

  return <iframe title="Página de oferta" srcDoc={html} sandbox="allow-same-origin allow-popups" className="fixed inset-0 h-screen w-full border-0 bg-white" />;
}
