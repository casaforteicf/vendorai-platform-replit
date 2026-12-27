import { type EscalaState, chaveData, fmtHoras, horarioStaffNoDia, minutosTrabalho, contar } from "./escala-ab";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ORDEM_SETORES = ["Cozinha", "Salão", "Confeitaria", "Quiosque"];

function esc(valor: unknown): string {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function mesLabel(start: string): string {
  const d = new Date(`${start}T12:00:00`);
  return `${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

function diasDoMes(start: string) {
  const base = new Date(`${start}T12:00:00`);
  const ano = base.getFullYear();
  const mes = base.getMonth();
  const total = new Date(ano, mes + 1, 0).getDate();
  return Array.from({ length: total }, (_, i) => {
    const data = new Date(ano, mes, i + 1, 12);
    const semana = data.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "").toUpperCase();
    return { indice: i, dia: String(i + 1).padStart(2, "0"), mes: String(mes + 1).padStart(2, "0"), semana };
  });
}

type Periodo = { inicio: number; fim: number };

function periodoImpressao(start: string, periodo?: Periodo) {
  const mes = diasDoMes(start);
  const { inicio, fim } = periodo ?? { inicio: 1, fim: mes.length };
  if (!Number.isInteger(inicio) || !Number.isInteger(fim) || inicio < 1 || fim > mes.length || inicio > fim) {
    throw new RangeError("Escolha datas em ordem dentro do mês da escala.");
  }
  const dias = mes.slice(inicio - 1, fim);
  const prefixo = dias.length === mes.length ? "" : inicio === fim ? inicio + " de " : inicio + " a " + fim + " de ";
  return { dias, rotulo: prefixo + mesLabel(start) };
}

function setoresVisiveis(estado: EscalaState, setor?: string): string[] {
  if (setor && setor !== "Todos") return [setor];
  const presentes = new Set(estado.staff.map((s) => s.sector));
  return [...new Set([...ORDEM_SETORES,...presentes])].filter((s) => presentes.has(s));
}

type Pessoa = EscalaState["staff"][number];
export const criterios = ["Setor e turno","Setor","Turno","Cargo","Regime","Entrada","Nome"] as const;
export function campo(p: Pessoa, tipo: string) {
  switch (tipo) {
    case "Setor e turno": return (p.sector+" "+p.shift).trim();
    case "Setor": return p.sector;
    case "Turno": return p.shift;
    case "Cargo": return p.role;
    case "Regime": return (p.modeloRegime || p.regime);
    case "Entrada": return p.start;
    default: return p.name;
  }
}
export function ordenarEquipe(staff: Pessoa[], grupos:string[], primeiro:string, segundo:string) {
  const ordem = new Intl.Collator("pt-BR",{numeric:true});
  return staff.map((s,i)=>({s,i})).filter(({s})=>!grupos.length || grupos.includes(campo(s,"Setor e turno")))
    .sort(({s:a},{s:b})=>ordem.compare(campo(a,primeiro),campo(b,primeiro))
      || (segundo ? ordem.compare(campo(a,segundo),campo(b,segundo)) : 0)
      || ordem.compare(a.name,b.name));
}

function origem(): string {
  return typeof location !== "undefined" ? location.origin : "";
}

function cabecalho(titulo: string, subtitulo: string, paisagem: boolean): string {
  return `<header>
    <img src="${origem()}/logo-full-light.svg" alt="Vendor.ai" />
    <div>
      <h1>${esc(titulo)}</h1>
      <div class="meta">${esc(subtitulo)}</div>
    </div>
  </header>`;
}

function estilos(paisagem: boolean): string {
  return `<style>
    @page { size: A4 ${paisagem ? "landscape" : "portrait"}; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: "Segoe UI", Roboto, Arial, sans-serif; color: #111; margin: 0; }
    .setor { page-break-inside: auto; }
    .setor:not(:last-child) { page-break-after: always; }
    header { display: block; border-bottom: 2px solid #b8860b; padding-bottom: 5px; margin-bottom: 8px; }
    header img { height: 20px; width: auto; display: block; margin-bottom: 3px; }
    h1 { font-size: 13pt; margin: 0; }
    h2 { font-size: 10pt; margin: 8px 0 4px; color: #7a5c00; text-transform: uppercase; letter-spacing: .04em; }
    .meta { font-size: 7.5pt; color: #444; margin-top: 2px; }
    .sub { font-size: 8pt; color: #333; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 7.5pt; }
    th, td { border: .5px solid #8a8a8a; padding: 1.5px 2px; vertical-align: middle; overflow: hidden; }
    th { background: #f1e3b8; font-weight: 600; }
    th.dia, td.dia { text-align: center; padding: 1px; }
    tr { break-inside: avoid; }
    .horario { text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .horario small { display: block; font-size: 6.5pt; color: #333; margin-top: 1px; }
    th.dia small { display: block; font-weight: 400; font-size: 5.5pt; color: #555; }
    td.f { background: #f4d06f; font-weight: 700; text-align: center; }
    td.t { text-align: center; color: #777; }
    .nome { min-width: 120px; font-weight: 600; }
    .rodape { margin-top: 6px; font-size: 7pt; color: #555; display: flex; justify-content: space-between; gap: 12px; }
    .folgas td.datas { font-size: 7pt; }
    .folgas td.num { text-align: center; font-weight: 700; }
    .total { background: #f7f0da; font-weight: 700; }
    .ajustes { margin-top: 4px; }
    .ajustes td, .ajustes th { font-size: 6.5pt; padding: 1.5px 3px; }
    .status { display: inline-block; padding: 2px 6px; border-radius: 3px; font-size: 8pt; margin-bottom: 6px; border: 1px solid #999; }
    .status.aprovado { background: #fff4d6; border-color: #b8860b; color: #6b4e00; }
    .status.publicado { background: #e6f4ea; border-color: #2e7d32; color: #1b5e20; }
    .status.rascunho { background: #f2f2f2; color: #555; }
  </style>`;
}

/** HTML imprimível da escala mensal (T/F), uma página por setor. */
function linhaStatus(estado: EscalaState): string {
  const aprov = estado.approval ?? { status: "rascunho" as const };
  const rotulo = { rascunho: "RASCUNHO — NÃO PUBLICADO", aprovado: "APROVADO", publicado: "PUBLICADO" }[aprov.status] ?? "RASCUNHO";
  const partes = [rotulo];
  if (aprov.by) partes.push(esc(aprov.by));
  if (aprov.at) partes.push(new Date(aprov.at).toLocaleString("pt-BR"));
  if (aprov.note) partes.push(esc(aprov.note));
  return `<div class="status ${aprov.status}">${partes.join(" · ")}</div>`;
}

function ajustesDoPeriodo(estado: EscalaState, pessoas: Pessoa[], dias: ReturnType<typeof diasDoMes>) {
  const linhas: string[] = [];
  for (const p of pessoas) {
    for (const d of dias) {
      if (p.schedule[d.indice] !== "T") continue;
      const data = chaveData(estado, d.indice);
      if (!p.overrides?.[data]) continue;
      const horario = horarioStaffNoDia(estado, p, d.indice);
      linhas.push(`<tr>
        <td>${esc(p.name || "Sem nome")}</td>
        <td>${esc(p.sector)} ${esc(p.shift)}</td>
        <td>${d.dia}/${d.mes} ${d.semana}</td>
        <td>${esc(horario.start)}</td>
        <td>${horario.breakStart || horario.breakEnd ? `${esc(horario.breakStart || "—")}–${esc(horario.breakEnd || "—")}` : "—"}</td>
        <td>${esc(horario.end)}</td>
      </tr>`);
    }
  }
  if (!linhas.length) return { tem: false, html: "" };
  return {
    tem: true,
    html: `<h2>Ajustes de horário por data</h2>
      <table class="ajustes">
        <thead><tr><th>Colaborador</th><th>Setor / turno</th><th>Data</th><th>Entrada</th><th>Intervalo</th><th>Saída</th></tr></thead>
        <tbody>${linhas.join("")}</tbody>
      </table>`,
  };
}

export function htmlEscala(estado: EscalaState, setor?: string, periodo?: Periodo, grupo?: string): string {
  const { dias, rotulo } = periodoImpressao(estado.start, periodo);
  const chave = (p:Pessoa) => grupo === "" ? "Seleção" : grupo ? campo(p,grupo) || "Não informado" : p.sector;
  const setores = grupo === undefined ? setoresVisiveis(estado, setor) : Array.from(new Set(estado.staff.map(chave)));
  const emitido = new Date().toLocaleString("pt-BR");
  const blocos = setores.map((s) => {
    const pessoas = estado.staff.filter((p) => chave(p) === s);
    const linhas = pessoas.map((p) => {
      const celulas = dias.map((d) => {
        const valor = p.schedule[d.indice] === "FT" ? "FT" : p.schedule[d.indice] === "—" ? "—" : p.schedule[d.indice] === "T" ? "T" : "F";
        const ajustado = valor === "T" && Boolean(p.overrides?.[chaveData(estado, d.indice)]);
        return `<td class="dia ${valor === "F" ? "f" : "t"}">${valor}${ajustado ? "*" : ""}</td>`;
      }).join("");
      return `<tr>
        <td class="nome">${esc(p.name || "Sem nome")}</td>
        <td>${esc(p.sector)} ${esc(p.shift)}</td>
        <td>${esc((p.modeloRegime || p.regime))}</td>
        <td class="horario">${esc(p.start)}–${esc(p.end)}<small>${p.breakStart || p.breakEnd ? `Int. ${esc(p.breakStart || "—")}–${esc(p.breakEnd || "—")}` : "Int. —"}</small></td>
        ${celulas}
      </tr>`;
    }).join("");
    const folgas = pessoas.reduce((total, p) => total + dias.filter((d) => p.schedule[d.indice] === "F").length, 0);
    const ajustes = ajustesDoPeriodo(estado, pessoas, dias);
    return `<section class="setor">
      ${cabecalho(`Escala A&B — ${rotulo}`, `${grupo === undefined ? "Setor: " : grupo ? grupo+": " : ""}${s} · ${pessoas.length} colaborador(es) · emitido em ${emitido}`, true)}
      ${linhaStatus(estado)}
      <table>
        <colgroup><col style="width:14%"><col style="width:8%"><col style="width:8%"><col style="width:9%">${dias.map(() => `<col style="width:${(61 / dias.length).toFixed(3)}%">`).join("")}</colgroup>
        <thead><tr>
          <th class="nome">Colaborador</th><th>Setor / turno</th><th>Regime</th><th>Horário<br>Intervalo</th>
          ${dias.map((d) => `<th class="dia">${d.dia}<small>${d.semana}</small></th>`).join("")}
        </tr></thead>
        <tbody>${linhas || `<tr><td colspan="${4 + dias.length}">Nenhum colaborador neste setor.</td></tr>`}</tbody>
      </table>
      ${ajustes.html}
      <div class="rodape"><span>Legenda: F = folga · FT = falta · T = trabalha · — = não aplicável.${ajustes.tem ? " · T* = horário ajustado na data." : ""}</span><span>${folgas} folga(s) no período.</span></div>
    </section>`;
  });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Escala A&B — ${esc(rotulo)}</title>${estilos(true)}</head><body>${blocos.join("")}</body></html>`;
}

/** HTML imprimível das folgas do mês, com datas e total por setor. */
export function htmlFolgas(estado: EscalaState, setor?: string, periodo?: Periodo, grupo?: string): string {
  const { dias, rotulo } = periodoImpressao(estado.start, periodo);
  const chave = (p:Pessoa) => grupo === "" ? "Seleção" : grupo ? campo(p,grupo) || "Não informado" : p.sector;
  const setores = grupo === undefined ? setoresVisiveis(estado, setor) : Array.from(new Set(estado.staff.map(chave)));
  const emitido = new Date().toLocaleString("pt-BR");
  const blocos = setores.map((s) => {
    const pessoas = estado.staff.filter((p) => chave(p) === s);
    let totalSetor = 0;
    const linhas = pessoas.map((p) => {
      const folgas = dias.filter((d) => p.schedule[d.indice] === "F");
      totalSetor += folgas.length;
      const datas = folgas.map((d) => `${d.dia}/${d.mes} ${d.semana}`).join(" · ") || "—";
      return `<tr>
        <td class="nome">${esc(p.name || "Sem nome")}</td>
        <td>${esc(p.sector)} ${esc(p.shift)}</td>
        <td>${esc((p.modeloRegime || p.regime))}</td>
        <td class="num">${folgas.length}</td>
        <td class="datas">${datas}</td>
      </tr>`;
    }).join("");
    return `<section class="setor">
      ${cabecalho(`Folgas — ${rotulo}`, `${grupo === undefined ? "Setor: " : grupo ? grupo+": " : ""}${s} · ${pessoas.length} colaborador(es) · emitido em ${emitido}`, false)}
      ${linhaStatus(estado)}
      <table class="folgas">
        <colgroup><col style="width:28%"><col style="width:18%"><col style="width:18%"><col style="width:8%"><col style="width:28%"></colgroup>
        <thead><tr><th>Colaborador</th><th>Setor / turno</th><th>Regime</th><th>Folgas</th><th>Datas</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="5">Nenhum colaborador neste setor.</td></tr>`}
          <tr class="total"><td colspan="3">${grupo === undefined ? "Total do setor" : "Total"}</td><td class="num">${totalSetor}</td><td></td></tr>
        </tbody>
      </table>
      <div class="rodape"><span>Folgas de ${esc(rotulo)}.</span><span>Conferir com o RH antes de publicar.</span></div>
    </section>`;
  });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Folgas — ${esc(rotulo)}</title>${estilos(false)}</head><body>${blocos.join("")}</body></html>`;
}

/** Abre a impressão em iframe oculto (sem popup). */
export function imprimirHtml(html: string): void {
  if (typeof document === "undefined") return;
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const remover = () => iframe.remove();
  win?.addEventListener("afterprint", remover, { once: true });
  setTimeout(() => {
    try {
      win?.focus();
      win?.print();
    } catch {
      remover();
    }
  }, 600);
  setTimeout(remover, 60000);
}

export function htmlCompleta(estado: EscalaState, versao: number | null, editando: boolean, periodo?: Periodo): string {
  const { dias, rotulo } = periodoImpressao(estado.start, periodo);
  const contagem = contar(estado);
  const emitido = new Date().toLocaleString("pt-BR");
  const setores = [...new Set(estado.staff.map(p => p.sector))];
  const blocos = setores.map(setor => {
    const equipe = estado.staff.filter(p => p.sector === setor);
    const linhas = equipe.map(p => {
      const jornada = minutosTrabalho(p);
      const trabalhos = dias.filter(d => p.schedule[d.indice] === "T").length;
      const folgas = dias.filter(d => p.schedule[d.indice] === "F").length;
      const valores = [p.name, p.role, p.shift, (p.modeloRegime || p.regime), p.start, p.breakStart, p.breakEnd, p.end,
        fmtHoras(jornada), trabalhos, folgas, fmtHoras(trabalhos * jornada)];
      return "<tr>" + valores.map(v => "<td>" + esc(v === "" ? "—" : v) + "</td>").join("") + "</tr>";
    }).join("");
    const grade = equipe.map(p => `<tr><td class="nome">${esc(p.name)}</td>${dias.map(d => {
      const v = p.schedule[d.indice];
      if (v === "FT") return '<td class="dia">FT</td>';
      if (v === "T") {
        const ajustado = Boolean(p.overrides?.[chaveData(estado, d.indice)]);
        return `<td class="dia">T${ajustado ? "*" : ""}</td>`;
      }
      return v === "F" ? '<td class="dia f">F</td>' : '<td class="dia">—</td>';
    }).join("")}</tr>`).join("");
    const ajustes = ajustesDoPeriodo(estado, equipe, dias);
    return `<section class="setor">
      ${cabecalho("Horários e escala • " + rotulo, setor + " • " + equipe.length + " colaborador(es) • " + emitido, true)}
      ${editando ? '<div class="status rascunho">RASCUNHO LOCAL • NÃO SALVO</div>' : linhaStatus(estado)}
      <span class="meta"> ${versao ? "Versão de referência " + versao : "Sem versão no servidor"}</span>
      <h2>Jornadas e intervalos</h2>
      <table><colgroup><col style="width:19%"><col style="width:14%"><col style="width:5%"><col style="width:11%"><col span="8"></colgroup>
      <thead><tr><th>Colaborador</th><th>Cargo</th><th>Turno</th><th>Regime</th><th>Entrada</th><th>Início do intervalo</th><th>Retorno</th><th>Saída</th><th>Jornada líquida</th><th>Dias T</th><th>Folgas</th><th>Horas no período</th></tr></thead><tbody>${linhas}</tbody></table>
      ${ajustes.tem ? '<p class="meta">Entrada, intervalo e saída acima são do cadastro padrão. Exceções por data estão no quadro de ajustes.</p>' : ""}
      <h2>Escala mensal • ${esc(setor)}</h2>
      <table><thead><tr><th style="width:20%">Colaborador</th>${dias.map(d => `<th class="dia">${d.dia}<small>${d.semana}</small></th>`).join("")}</tr></thead><tbody>${grade}</tbody></table>
      ${ajustes.html}
      <p class="meta">T = trabalho · F = folga · FT = falta · — = não aplicável.${ajustes.tem ? " T* = horário ajustado na data; veja o quadro de ajustes." : ""} Horas previstas descontam o intervalo.</p>
    </section>`;
  }).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Horários e escalas</title>${estilos(true)}
    <style>tr{break-inside:avoid}thead{display:table-header-group}td,th{overflow-wrap:anywhere;padding:3px;text-align:center}td:first-child{text-align:left}h2{break-after:avoid}td{font-size:8pt}</style></head>
    <body>${blocos}<section class="setor">${cabecalho("Cobertura diária • " + rotulo, "Todos os setores • " + emitido, true)}
    ${editando ? "RASCUNHO LOCAL • NÃO SALVO" : linhaStatus(estado)}
    <table><thead><tr><th>Dia</th><th>Equipe fixa</th><th>Extras necessários</th><th>Hóspedes</th><th>Manhã</th></tr></thead><tbody>
    ${dias.map(({indice:i,dia,semana}) => `<tr><td>${dia} ${semana}</td><td>${contagem[i]?.total ?? 0}</td><td>${contagem[i]?.totalExtras ?? 0}</td><td>${esc(estado.days[i]?.pax)}</td><td>${esc(estado.days[i]?.morning)}</td></tr>`).join("")}
    </tbody></table></section></body></html>`;
}
