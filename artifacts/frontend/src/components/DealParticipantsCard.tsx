import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";

type PersonParticipant = {
  relationId: string;
  personId: string;
  nome: string;
  documento?: string | null;
  dataNascimento?: string | null;
  telefones?: string[] | null;
  emails?: string[] | null;
  role: string;
  isPrimary: boolean;
  contextualCompanyId?: string | null;
  relationshipScope: "deal_only" | "persistent";
  metadata?: Record<string, unknown> | null;
};

type CompanyParticipant = {
  relationId: string;
  companyId: string;
  cnpj: string;
  razaoSocial?: string | null;
  nomeFantasia?: string | null;
  role: string;
  isPrimary: boolean;
};

type PersonSearchItem = {
  id: string;
  nome: string;
  documento?: string | null;
  telefones?: string[] | null;
  emails?: string[] | null;
};

type CompanyItem = {
  companyId: string;
  cnpj: string;
  razaoSocial?: string | null;
  nomeFantasia?: string | null;
};

const PERSON_ROLES = [
  ["consumidor_final", "Consumidor final"],
  ["proprietario", "Proprietário"],
  ["contratante", "Contratante"],
  ["comprador", "Comprador"],
  ["contato_comercial", "Contato comercial"],
  ["decisor", "Decisor"],
  ["responsavel_financeiro", "Responsável financeiro"],
  ["indicador", "Indicador"],
  ["arquiteto", "Arquiteto"],
  ["engenheiro", "Engenheiro"],
  ["representante", "Representante"],
  ["instalador", "Instalador"],
  ["parceiro", "Parceiro"],
  ["outro", "Outro"],
] as const;

const COMPANY_ROLES = [
  ["contratante", "Contratante"],
  ["construtora", "Construtora"],
  ["incorporadora", "Incorporadora"],
  ["imobiliaria", "Imobiliária"],
  ["fornecedor", "Fornecedor"],
  ["parceira", "Parceira"],
  ["representante", "Representante"],
  ["outra", "Outra"],
] as const;

function roleLabel(value: string) {
  return [...PERSON_ROLES, ...COMPANY_ROLES].find(([key]) => key === value)?.[1] ?? value.replaceAll("_", " ");
}

export function DealParticipantsCard({
  tenantId,
  dealId,
  token,
  canManageCommission = false,
}: {
  tenantId: string;
  dealId: string;
  token?: string | null;
  canManageCommission?: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"person" | "company">("person");
  const [saving, setSaving] = useState(false);
  const [editingPerson, setEditingPerson] = useState<PersonParticipant | null>(null);
  const [personMode, setPersonMode] = useState<"existing" | "new">("existing");
  const [personId, setPersonId] = useState("");
  const [personRole, setPersonRole] = useState("consumidor_final");
  const [contactPrimary, setContactPrimary] = useState(false);
  const [personName, setPersonName] = useState("");
  const [personPhone, setPersonPhone] = useState("");
  const [personEmail, setPersonEmail] = useState("");
  const [personDocument, setPersonDocument] = useState("");
  const [personBirthDate, setPersonBirthDate] = useState("");
  const [contextCompanyId, setContextCompanyId] = useState("__none__");
  const [relationshipScope, setRelationshipScope] = useState<"deal_only" | "persistent">("deal_only");
  const [hasCommission, setHasCommission] = useState(false);
  const [commissionKind, setCommissionKind] = useState<"percent" | "fixed">("percent");
  const [commissionValue, setCommissionValue] = useState("");
  const [companyMode, setCompanyMode] = useState<"existing" | "new">("existing");
  const [companyId, setCompanyId] = useState("");
  const [companyRole, setCompanyRole] = useState("contratante");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newCompanyCnpj, setNewCompanyCnpj] = useState("");

  const headers = useMemo(() => ({
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }), [token]);

  const participantsQuery = useQuery<{ people: PersonParticipant[]; companies: CompanyParticipant[] }>({
    queryKey: ["crm-deal-participants", tenantId, dealId],
    enabled: Boolean(tenantId && dealId),
    queryFn: async () => {
      const response = await fetch(`/api/crm/deals/${dealId}/participants?tenantId=${encodeURIComponent(tenantId)}`, { headers });
      if (!response.ok) throw new Error("Não foi possível carregar os envolvidos.");
      return response.json();
    },
  });

  const peopleQuery = useQuery<{ items: PersonSearchItem[] }>({
    queryKey: ["crm-people", tenantId, open],
    enabled: Boolean(open && tenantId),
    queryFn: async () => {
      const response = await fetch(`/api/crm/people?tenantId=${encodeURIComponent(tenantId)}`, { headers });
      if (!response.ok) throw new Error("Não foi possível carregar as pessoas.");
      return response.json();
    },
  });

  const companiesQuery = useQuery<{ items: CompanyItem[] }>({
    queryKey: ["crm-companies-for-deal", tenantId, open],
    enabled: Boolean(open && tenantId),
    queryFn: async () => {
      const response = await fetch(`/api/crm/companies?tenantId=${encodeURIComponent(tenantId)}`, { headers });
      if (!response.ok) throw new Error("Não foi possível carregar as empresas.");
      return response.json();
    },
  });

  const people = participantsQuery.data?.people ?? [];
  const companies = participantsQuery.data?.companies ?? [];
  const companyOptions = companiesQuery.data?.items ?? [];
  const peopleOptions = peopleQuery.data?.items ?? [];

  function resetForm() {
    setPersonMode("existing");
    setEditingPerson(null);
    setPersonId("");
    setPersonRole("consumidor_final");
    setContactPrimary(false);
    setPersonName("");
    setPersonPhone("");
    setPersonEmail("");
    setPersonDocument("");
    setPersonBirthDate("");
    setContextCompanyId("__none__");
    setRelationshipScope("deal_only");
    setHasCommission(false);
    setCommissionKind("percent");
    setCommissionValue("");
    setCompanyMode("existing");
    setCompanyId("");
    setCompanyRole("contratante");
    setNewCompanyName("");
    setNewCompanyCnpj("");
  }

  function editPerson(person: PersonParticipant) {
    resetForm();
    setKind("person");
    setEditingPerson(person);
    setPersonId(person.personId);
    setPersonName(person.nome);
    setPersonPhone(person.telefones?.[0] ?? "");
    setPersonEmail(person.emails?.[0] ?? "");
    setPersonDocument(person.documento ?? "");
    setPersonBirthDate(person.dataNascimento ?? "");
    setPersonRole(person.role);
    setContactPrimary(person.isPrimary);
    setContextCompanyId(person.contextualCompanyId ?? "__none__");
    setRelationshipScope(person.relationshipScope);
    const commission = person.metadata?.commission as { enabled?: boolean; kind?: string; value?: string | number | null } | undefined;
    setHasCommission(commission?.enabled === true);
    setCommissionKind(commission?.kind === "fixed" ? "fixed" : "percent");
    setCommissionValue(commission?.value == null ? "" : String(commission.value));
    setOpen(true);
  }

  async function savePerson() {
    if (personMode === "existing" && !personId) {
      toast({ title: "Selecione uma pessoa.", variant: "destructive" });
      return;
    }
    if (personMode === "new" && personName.trim().length < 2) {
      toast({ title: "Informe o nome da pessoa.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(editingPerson
        ? `/api/crm/deals/${dealId}/people/${editingPerson.personId}`
        : `/api/crm/deals/${dealId}/people`, {
        method: editingPerson ? "PATCH" : "POST",
        headers,
        body: JSON.stringify({
          tenantId,
          personId: personMode === "existing" ? personId : undefined,
          person: personMode === "new" ? {
            nome: personName.trim(),
            telefone: personPhone.trim() || undefined,
            email: personEmail.trim() || undefined,
            documento: personDocument.trim() || undefined,
          } : undefined,
          profile: editingPerson ? { nome: personName.trim(), telefone: personPhone.trim(), email: personEmail.trim(), documento: personDocument.trim(), dataNascimento: personBirthDate } : undefined,
          role: personRole,
          isPrimary: contactPrimary,
          contextualCompanyId: contextCompanyId === "__none__" ? null : contextCompanyId,
          relationshipScope,

        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Não foi possível adicionar a pessoa.");

      await qc.invalidateQueries({ queryKey: ["crm-deal-participants", tenantId, dealId] });
      setOpen(false);
      resetForm();
      toast({ title: editingPerson ? "Vínculo atualizado." : "Pessoa vinculada ao negócio." });
    } catch (error) {
      toast({ title: "Erro ao adicionar envolvido", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function saveCommission() {
    if (!editingPerson || !canManageCommission) return;
    const rawValue = commissionValue.trim().replace(",", ".");
    const value = hasCommission ? Number(rawValue) : null;
    if (hasCommission && (!rawValue || !Number.isFinite(value))) {
      toast({ title: "Informe um valor de comissão válido.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/crm/deals/${dealId}/people/${editingPerson.personId}/commission`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ tenantId, enabled: hasCommission, kind: commissionKind, value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Não foi possível alterar a comissão.");
      await qc.invalidateQueries({ queryKey: ["crm-deal-participants", tenantId, dealId] });
      toast({ title: "Comissão atualizada." });
      setOpen(false);
    } catch (error) {
      toast({ title: "Erro ao atualizar comissão", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function saveCompany() {
    let selectedCompanyId = companyId;
    setSaving(true);
    try {
      if (companyMode === "new") {
        if (newCompanyName.trim().length < 2) throw new Error("Informe o nome da empresa.");
        const createResponse = await fetch("/api/crm/companies/manual", {
          method: "POST",
          headers,
          body: JSON.stringify({
            tenantId,
            razaoSocial: newCompanyName.trim(),
            nomeFantasia: newCompanyName.trim(),
            cnpj: newCompanyCnpj.trim() || undefined,
          }),
        });
        const created = await createResponse.json().catch(() => ({}));
        if (!createResponse.ok) throw new Error(created.error ?? "Não foi possível cadastrar a empresa.");
        selectedCompanyId = created.company?.id ?? "";
      }
      if (!selectedCompanyId) throw new Error("Selecione uma empresa.");

      const response = await fetch(`/api/crm/deals/${dealId}/companies`, {
        method: "POST",
        headers,
        body: JSON.stringify({ tenantId, companyId: selectedCompanyId, role: companyRole }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Não foi possível adicionar a empresa.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["crm-deal-participants", tenantId, dealId] }),
        qc.invalidateQueries({ queryKey: ["crm-companies-for-deal", tenantId] }),
      ]);
      setOpen(false);
      resetForm();
      toast({ title: "Empresa vinculada ao negócio." });
    } catch (error) {
      toast({ title: "Erro ao adicionar empresa", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  async function remove(kindToRemove: "people" | "companies", relationId: string) {
    const response = await fetch(`/api/crm/deals/${dealId}/${kindToRemove}/${relationId}`, { method: "DELETE", headers });
    if (!response.ok) {
      toast({ title: "Não foi possível remover o vínculo.", variant: "destructive" });
      return;
    }
    await qc.invalidateQueries({ queryKey: ["crm-deal-participants", tenantId, dealId] });
    if (kindToRemove === "people" && people.find((item) => item.relationId === relationId)?.isPrimary) {
      toast({ title: "Contato principal removido", description: "Selecione outro envolvido e marque Contato principal deste negócio." });
    }
  }

  const hasParticipants = people.length > 0 || companies.length > 0;

  return (
    <>
      {hasParticipants ? (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" className="h-8 text-muted-foreground" onClick={() => setOpen(true)}>
            <UserRound className="mr-1.5 h-4 w-4" />
            Envolvidos ({people.length + companies.length})
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border/70 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <UserRound className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium text-foreground">Envolvidos · 0</span>
            <span className="hidden truncate sm:inline">Nenhum envolvido adicional</span>
          </div>
          <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={() => setOpen(true)}>
            <Plus className="mr-1 h-3.5 w-3.5" />Vincular
          </Button>
        </div>
      )}

      <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) resetForm(); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingPerson ? "Editar vínculo da pessoa" : "Vincular cliente/contato ao negócio"}</DialogTitle>
          </DialogHeader>
          <Tabs value={kind} onValueChange={(value) => setKind(value as "person" | "company")}>
            <p className="text-sm text-muted-foreground">Selecione um cadastro existente para anexar este atendimento ao cliente correto ou cadastre um novo sem duplicar o lead.</p>
          <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="person">Pessoa</TabsTrigger>
              <TabsTrigger value="company">Empresa</TabsTrigger>
            </TabsList>

            <TabsContent value="person" className="space-y-4 pt-3">
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant={personMode === "existing" ? "default" : "outline"} onClick={() => setPersonMode("existing")}>Pessoa existente</Button>
                <Button type="button" disabled={Boolean(editingPerson)} variant={personMode === "new" ? "default" : "outline"} onClick={() => setPersonMode("new")}>Nova pessoa</Button>
              </div>
              {personMode === "existing" ? (
                <div className="space-y-1.5">
                  <Label>Pessoa</Label>
                  <Select value={personId} onValueChange={setPersonId} disabled={Boolean(editingPerson)}>
                    <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
                    <SelectContent>{peopleOptions.map((person) => <SelectItem key={person.id} value={person.id}>{person.nome}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2"><Label>Nome *</Label><Input value={personName} onChange={(e) => setPersonName(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>WhatsApp / telefone</Label><Input value={personPhone} onChange={(e) => setPersonPhone(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={personEmail} onChange={(e) => setPersonEmail(e.target.value)} /></div>
                  <div className="space-y-1.5 sm:col-span-2"><Label>CPF / documento</Label><Input value={personDocument} onChange={(e) => setPersonDocument(e.target.value)} /></div>
                </div>
              )}
              {editingPerson && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2"><Label>Nome</Label><Input value={personName} onChange={(e) => setPersonName(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>Telefone</Label><Input value={personPhone} onChange={(e) => setPersonPhone(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>E-mail</Label><Input type="email" value={personEmail} onChange={(e) => setPersonEmail(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>CPF / documento</Label><Input value={personDocument} onChange={(e) => setPersonDocument(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label>Nascimento</Label><Input type="date" value={personBirthDate} onChange={(e) => setPersonBirthDate(e.target.value)} /></div>
                  <p className="text-xs text-muted-foreground sm:col-span-2">Esses dados pertencem à pessoa e também serão atualizados nos outros negócios vinculados.</p>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={contactPrimary} onChange={(event) => setContactPrimary(event.target.checked)} />
                Contato principal deste negócio
              </label>
              <p className="text-xs text-muted-foreground">Somente um contato é principal para comunicação. Ambos os integrantes do casal continuam sendo clientes principais.</p>
              <div className="space-y-1.5">
                <Label>Papel neste negócio</Label>
                <Select value={personRole} onValueChange={setPersonRole}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PERSON_ROLES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Empresa relacionada neste contexto</Label>
                <Select value={contextCompanyId} onValueChange={setContextCompanyId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Nenhuma empresa</SelectItem>
                    {companyOptions.map((company) => <SelectItem key={company.companyId} value={company.companyId}>{company.nomeFantasia || company.razaoSocial || company.cnpj}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">Ex.: consumidor final de um empreendimento. Isso não o transforma em funcionário da empresa.</p>
              </div>
              {canManageCommission && editingPerson && <div className="space-y-2 rounded-lg border p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={hasCommission} onChange={(e) => setHasCommission(e.target.checked)} />
                  Este envolvido possui comissão / ganho
                </label>
                <p className="text-[11px] text-muted-foreground">Opcional. Deixe desmarcado quando não houver ganho.</p>
                {hasCommission && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Select value={commissionKind} onValueChange={(v) => setCommissionKind(v as "percent" | "fixed")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="percent">Percentual</SelectItem>
                        <SelectItem value="fixed">Valor fixo</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input value={commissionValue} onChange={(e) => setCommissionValue(e.target.value)} placeholder={commissionKind === "percent" ? "Ex.: 15" : "Ex.: 1500,00"} />
                  </div>
                )}
              <Button type="button" variant="outline" onClick={() => void saveCommission()} disabled={saving}>Salvar comissão separadamente</Button>
              </div>}
              {contextCompanyId !== "__none__" && (
                <div className="space-y-1.5">
                  <Label>Tipo de vínculo</Label>
                  <Select value={relationshipScope} onValueChange={(v) => setRelationshipScope(v as "deal_only" | "persistent")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="deal_only">Somente neste negócio</SelectItem>
                      <SelectItem value="persistent">Contato permanente da empresa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <Button className="w-full" onClick={() => void savePerson()} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editingPerson ? "Salvar alterações" : "Adicionar pessoa"}</Button>
            </TabsContent>

            <TabsContent value="company" className="space-y-4 pt-3">
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant={companyMode === "existing" ? "default" : "outline"} onClick={() => setCompanyMode("existing")}>Empresa existente</Button>
                <Button type="button" variant={companyMode === "new" ? "default" : "outline"} onClick={() => setCompanyMode("new")}>Nova empresa</Button>
              </div>
              {companyMode === "existing" ? (
                <div className="space-y-1.5">
                  <Label>Empresa</Label>
                  <Select value={companyId} onValueChange={setCompanyId}>
                    <SelectTrigger><SelectValue placeholder="Selecione..." /></SelectTrigger>
                    <SelectContent>{companyOptions.map((company) => <SelectItem key={company.companyId} value={company.companyId}>{company.nomeFantasia || company.razaoSocial || company.cnpj}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2"><Label>Empresa *</Label><Input value={newCompanyName} onChange={(e) => setNewCompanyName(e.target.value)} /></div>
                  <div className="space-y-1.5 sm:col-span-2"><Label>CNPJ</Label><Input value={newCompanyCnpj} onChange={(e) => setNewCompanyCnpj(e.target.value)} placeholder="Opcional" /></div>
                </div>
              )}
              <div className="space-y-1.5">
                <Label>Papel neste negócio</Label>
                <Select value={companyRole} onValueChange={setCompanyRole}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{COMPANY_ROLES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Button className="w-full" onClick={() => void saveCompany()} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Adicionar empresa</Button>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  );
}
