/**
 * Rótulo da função de um membro da equipe.
 *
 * Existe porque o mesmo usuário é exibido em dois lugares (Configurações >
 * Equipe e a página "Equipe"/Usuarios) e as duas telas resolviam o nome de
 * formas diferentes: a tela antiga usava apenas `platformRole` e mostrava
 * "Vendedor" para qualquer pessoa que não fosse `tenant_admin`, enquanto a
 * tela nova mostrava a função real (ex.: "Orçamentista"). Centralizar a regra
 * evita que as duas voltem a divergir.
 */

export const USER_FUNCTION_LABELS: Record<string, string> = {
  vendedor: "Vendedor",
  representante_comercial: "Representante Comercial",
  financeiro: "Financeiro",
  suporte: "Suporte",
  entrega: "Entrega",
  administrador: "Administrador",
  outro: "Outro",
};

export type TeamUserFunction = {
  id: string;
  name: string;
  systemKey?: string | null;
};

export type TeamMemberLike = {
  userFunction?: string | null;
  platformRole?: string | null;
  customFunctionId?: string | null;
};

/**
 * Ordem de resolução:
 * 1. função personalizada vinculada por `customFunctionId` (ex.: "Orçamentista");
 * 2. nome configurado para a função nativa (`systemKey` = `userFunction`);
 * 3. rótulo padrão do sistema;
 * 4. "Outro".
 */
export function resolveTeamMemberFunctionLabel(
  member: TeamMemberLike,
  functions: TeamUserFunction[],
): string {
  if (member.customFunctionId) {
    const custom = functions.find((item) => item.id === member.customFunctionId && !item.systemKey);
    if (custom?.name) return custom.name;
  }
  const userFunction = member.userFunction ?? "outro";
  const override = functions.find((item) => item.systemKey === userFunction);
  if (override?.name) return override.name;
  return USER_FUNCTION_LABELS[userFunction] ?? "Outro";
}
