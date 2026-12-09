import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Confirmação de ação dentro do app.
 *
 * Substitui `window.confirm`, que bloqueia a thread, ignora o tema, não aceita
 * label de ação ("Excluir" vs "Confirmar") e não é acessível em vários leitores
 * de tela. O diálogo é o mesmo em todas as telas e devolve uma Promise.
 *
 * Uso: `if (!(await confirmar("Excluir a ficha?"))) return;`
 */

type Pedido = {
  mensagem: string;
  confirmar: string;
  cancelar: string;
  resolver: (valor: boolean) => void;
};

let abrirDialogo: ((pedido: Omit<Pedido, "resolver">) => Promise<boolean>) | null = null;

export function confirmar(
  mensagem: string,
  opcoes: { confirmar?: string; cancelar?: string } = {},
): Promise<boolean> {
  const dados = {
    mensagem,
    confirmar: opcoes.confirmar ?? "Confirmar",
    cancelar: opcoes.cancelar ?? "Cancelar",
  };
  // Fallback para telas fora do app (testes, por exemplo).
  if (!abrirDialogo) return Promise.resolve(window.confirm(mensagem));
  return abrirDialogo(dados);
}

export function ConfirmadorGlobal() {
  const [pedido, setPedido] = useState<Pedido | null>(null);

  useEffect(() => {
    abrirDialogo = (dados) =>
      new Promise<boolean>((resolver) => setPedido({ ...dados, resolver }));
    return () => {
      abrirDialogo = null;
    };
  }, []);

  useEffect(() => {
    if (!pedido) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        pedido.resolver(false);
        setPedido(null);
      }
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [pedido]);

  if (!pedido) return null;

  function responder(valor: boolean) {
    pedido!.resolver(valor);
    setPedido(null);
  }

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label="Confirmação"
    >
      <div className="w-full max-w-md rounded-xl border bg-card p-5 shadow-xl">
        <p className="text-sm leading-relaxed">{pedido.mensagem}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => responder(false)}>
            {pedido.cancelar}
          </Button>
          <Button type="button" size="sm" onClick={() => responder(true)}>
            {pedido.confirmar}
          </Button>
        </div>
      </div>
    </div>
  );
}
