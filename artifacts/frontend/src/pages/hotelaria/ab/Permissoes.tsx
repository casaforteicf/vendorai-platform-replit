import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, Card } from "@/components/ab/AbPage";

/**
 * Permissões do restaurante.
 *
 * O módulo NÃO cria um segundo sistema de permissões: usa `authenticate` +
 * `enforceAccessScope` + `enforceModulePermission` e o guard `abAllowed` no
 * backend. Esta tela explica quem pode o quê e permite ligar/desligar o módulo
 * para o hotel — sem prometer edição de perfil que não existe.
 */

const PERFIS = [
  ["Superadministrador", "Habilita o módulo por tenant, audita qualquer hotel quando autorizado.", "Administração da plataforma"],
  ["Administrador do hotel", "Escreve em cadastros, parâmetros, compras e aprovações do próprio hotel.", "Gestão geral"],
  ["Gerente de A&B", "Opera cardápios, produção, CMV e aprova compras conforme política.", "Operação e resultado"],
  ["Chef de cozinha", "Fichas, cardápios, produção, sobras e qualidade.", "Cozinha"],
  ["Nutricionista / responsável técnico", "Valida fichas e aprova destinação sanitária de sobras.", "Qualidade"],
  ["Almoxarife", "Estoque, recebimento, requisições, transferências e inventário.", "Suprimentos"],
  ["Comprador", "Cotações, ordens de compra e acompanhamento de entregas.", "Compras"],
  ["Financeiro", "Receita atribuída, despesas, CMV e lucratividade.", "Controladoria"],
  ["Auditor", "Somente leitura, com histórico e rastreabilidade.", "Auditoria"],
] as const;

export default function Permissoes() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [habilitado, setHabilitado] = useState<boolean | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const dados = await abFetch<{ moduloHabilitado: boolean }>(auth, "/configuracoes");
        setHabilitado(dados.moduloHabilitado);
      } catch (falha) {
        setErro(mensagemApi(falha));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  async function alternar() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/modulo", { method: "PUT", body: JSON.stringify({ habilitado: !habilitado }) });
      setHabilitado((atual) => !atual);
      setAviso("Disponibilidade do módulo atualizada. Dados preservados.");
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Permissões e acesso"
      descricao="O A&B usa a autenticação e as permissões existentes do Vendor.ai, com isolamento por tenant validado no backend e no banco (RLS)."
      erro={erro}
      aviso={aviso}
    >
      <Card titulo="Perfis previstos" descricao="Configuração por função e tenant. A tela de administração de usuários continua sendo a oficial.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Perfil</th><th className="p-2">Acesso no restaurante</th><th className="p-2">Área</th></tr></thead>
            <tbody>
              {PERFIS.map(([perfil, acesso, area]) => (
                <tr key={perfil} className="border-t align-top"><td className="p-2 font-medium">{perfil}</td><td className="p-2">{acesso}</td><td className="p-2">{area}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/configuracoes/usuarios" className={botaoClass}>Administrar usuários (módulo existente)</Link>
          <Link href="/configuracoes/permissoes" className={botaoClass}>Permissões por módulo</Link>
        </div>
      </Card>

      <Card titulo="Disponibilidade do módulo para este hotel" descricao="Desligar não apaga dados nem histórico; apenas remove o acesso operacional.">
        <p className="text-sm">Situação: <strong>{habilitado === null ? "consultando…" : habilitado ? "habilitado" : "desabilitado"}</strong></p>
        <button type="button" className={`${botaoClass} mt-2`} onClick={() => void alternar()} disabled={habilitado === null}>Alternar disponibilidade</button>
      </Card>

      <Card titulo="Garantias técnicas" descricao="Não existe permissão apenas no frontend.">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Toda rota A&B compara o tenant da URL com o tenant do JWT (`abAllowed`).</li>
          <li>Escrita exige perfil administrativo; ator de máquina (`ai`/`system`) é recusado.</li>
          <li>As consultas rodam em transação com `app.tenant_id`, e as tabelas `ab_*` têm RLS por tenant.</li>
          <li>Ações financeiras e convocação de extras dependem de aprovação humana registrada.</li>
        </ul>
      </Card>
    </AbPage>
  );
}
