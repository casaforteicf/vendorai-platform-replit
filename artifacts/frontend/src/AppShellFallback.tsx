import * as React from "react";

export function AppShellFallback() {
  const [slow, setSlow] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8_000);
    return () => window.clearTimeout(timer);
  }, []);

  const reloadLatest = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("__vendorai_refresh", String(Date.now()));
    window.location.replace(url.toString());
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="w-full max-w-md text-center">
        <div aria-hidden="true" className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-border border-t-primary" />
        <div role="status" className="mt-4 text-base font-semibold">Carregando o sistema…</div>
        {slow ? (
          <>
            <p role="status" className="mt-2 text-sm leading-6 text-muted-foreground">
              O carregamento está demorando. Você pode aguardar ou recarregar esta página.
            </p>
            <button
              type="button"
              onClick={reloadLatest}
              className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
            >
              Carregar versão atual
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
