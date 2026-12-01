/*
 * AB-FICHAS-20261201 — curadoria das fichas técnicas.
 *
 * Separa o que NÃO é prato (instruções de armazenamento, rótulos de seção,
 * cabeçalhos, contas) do que é prato, e consolida duplicatas que só diferem em
 * caixa/acento/pontuação.
 *
 * Uso: colar no console do app logado (F12 → Console), na tela de Fichas técnicas.
 * Sem `APLICAR`, só analisa e baixa o plano. Com `APLICAR`, apaga (com confirmação).
 */
(async () => {

  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, " ")
      .trim();

  const INSTRUCAO = /^(ARMAZENAR|GUARDAR|SEPARAR|COLOCAR|LIXO|APROVEITAR|RESERVAR|DEIXAR|GRATINAR|SERVIR|BATER|PASSAR|LEVAR|RETIRAR|EMBALAR|ETIQUETAR|DISTRIBUIR|MONTAR|PREPARAR|FAZER|SE COZIDA|SE SOBRAR|BOLINHO\s*-|O QUE FAZER|ITENS?|SOBRA|RENDER)\b/i;
  const CONTEXTO = /(PARA O QUIOSQUE|PARA A JANTA|PARA O BUFFET|DIA SEGUINTE|NO JANTAR|NO ALMO[CÇ]O|PARA A CONFEITARIA|PARA A COPA|EM SACOS|EM POTINHOS|EM EMBALAGENS)/i;
  const ROTULOS = new Set([
    "SALADAS", "REFEITORIO", "PROTEINA", "ACOMPANHAMENTO", "ACOMPANHAMENTO 1",
    "ACOMPANHAMENTO 2", "TIPO", "QUANTIDADE", "ENTRADA", "SOBREMESA",
    "QUIOSQUE", "CONFEITARIA", "COPA", "COZINHA", "JANTA", "ALMOCO",
  ]);
  // "CONFEITARIA- SANDUICHE NATURAL": a seção virou parte do nome.
  const SECAO_PREFIXO = /^(CONFEITARIA|QUIOSQUE|COPA|COZINHA|REFEITORIO|SALADAS?|CHURRASCO)\s*-\s*/i;

  function classificar(fichas) {
    const apagar = [];
    const grupos = new Map();

    for (const f of fichas) {
      const nome = String(f.nome || "").trim();
      const chave = norm(nome);
      const qtdInsumos = Array.isArray(f.insumos) ? f.insumos.length : 0;

      if (ROTULOS.has(chave)) { apagar.push({ ficha: f, motivo: "rótulo de seção" }); continue; }
      if (SECAO_PREFIXO.test(nome)) { apagar.push({ ficha: f, motivo: "prefixo de seção no nome" }); continue; }
      if (INSTRUCAO.test(nome)) { apagar.push({ ficha: f, motivo: "instrução de preparo/armazenamento" }); continue; }
      if (CONTEXTO.test(nome)) { apagar.push({ ficha: f, motivo: "destino/armazenamento (não é prato)" }); continue; }
      if (nome.endsWith(":")) { apagar.push({ ficha: f, motivo: "cabeçalho" }); continue; }
      if (chave.length < 3) { apagar.push({ ficha: f, motivo: "nome inválido" }); continue; }
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push({ ficha: f, qtdInsumos, nome });
    }

    const consolidar = [];
    for (const [chave, itens] of grupos) {
      if (itens.length < 2) continue;
      const caixaAlta = (n) => (n === n.toUpperCase() ? 0 : 1);
      itens.sort((a, b) =>
        b.qtdInsumos - a.qtdInsumos ||
        caixaAlta(a.nome) - caixaAlta(b.nome) ||
        a.nome.localeCompare(b.nome, "pt-BR"));
      const [manter, ...resto] = itens;
      consolidar.push({ chave, manter: manter.ficha, duplicadas: resto.map((r) => r.ficha) });
    }

    // Parecidos: um nome contém o outro por palavras (ex.: ARROZ ⊂ ARROZ BRANCO).
    // Só relata — são pratos diferentes na maioria dos casos.
    const revisar = [];
    const chaves = [...grupos.keys()];
    for (let i = 0; i < chaves.length; i += 1) {
      for (let j = i + 1; j < chaves.length; j += 1) {
        const a = chaves[i].split(" ");
        const b = chaves[j].split(" ");
        if (a.length === b.length) continue;
        const [curto, longo] = a.length < b.length ? [a, b] : [b, a];
        if (curto.length < 1) continue;
        const contido = curto.every((t) => longo.includes(t));
        if (contido && longo.length - curto.length <= 4) {
          revisar.push({ menor: chaves[a.length < b.length ? i : j], maior: chaves[a.length < b.length ? j : i] });
        }
      }
    }

    return { apagar, consolidar, revisar };
  }

  const baixar = (nome, dados) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 1)], { type: "application/json" }));
    a.download = nome;
    a.click();
  };

    const token = localStorage.getItem("vendorai_token");
    const usuario = JSON.parse(localStorage.getItem("vendorai_user_cache") || "{}");
    if (!token || !usuario.tenantId) return console.error("Sessão não encontrada. Abra a tela logado.");
    const base = `/api/tenants/${usuario.tenantId}/ab/fichas-tecnicas`;
    const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };

    const resposta = await fetch(base, { headers, cache: "no-store" });
    if (!resposta.ok) return console.error("Falha ao listar fichas:", resposta.status);
    const { fichas } = await resposta.json();

    const { apagar, consolidar, revisar } = classificar(fichas);
    const totalApagar = apagar.length + consolidar.reduce((n, c) => n + c.duplicadas.length, 0);

    console.log(`%c${fichas.length} fichas · ${apagar.length} não são prato · ${consolidar.length} grupos duplicados (${consolidar.reduce((n, c) => n + c.duplicadas.length, 0)} extras) · ${revisar.length} parecidos para revisar`,
      "font-weight:600;font-size:13px");
    console.table(apagar.map((a) => ({ nome: a.ficha.nome, motivo: a.motivo })));
    console.table(consolidar.map((c) => ({ manter: c.manter.nome, apagar: c.duplicadas.map((d) => d.nome).join(" | ") })));
    console.table(revisar.map((r) => ({ menor: r.menor, maior: r.maior })));

    baixar("plano-fichas.json", {
      geradoEm: new Date().toISOString(),
      total: fichas.length,
      apagar: apagar.map((a) => ({ id: a.ficha.id, nome: a.ficha.nome, motivo: a.motivo })),
      consolidar: consolidar.map((c) => ({
        manter: { id: c.manter.id, nome: c.manter.nome },
        apagar: c.duplicadas.map((d) => ({ id: d.id, nome: d.nome })),
      })),
      revisar,
      backup: fichas.map((f) => ({ id: f.id, nome: f.nome, rendimento: f.rendimentoPorcoes, insumos: f.insumos?.length ?? 0 })),
    });

    if (totalApagar === 0) return console.log("Nada para apagar.");

    // Trava de segurança: ficha com insumo nunca é apagada, mesmo com nome de instrução.
    const comInsumo = (f) => (Array.isArray(f.insumos) ? f.insumos.length : 0) > 0;
    const naoPrato = apagar.filter((a) => !comInsumo(a.ficha));
    const protegidas = apagar.filter((a) => comInsumo(a.ficha));
    if (protegidas.length) {
      console.warn(`${protegidas.length} ficha(s) com nome suspeito têm insumo e foram PRESERVADAS:`,
        protegidas.map((p) => p.ficha.nome));
    }

    const ids = [];
    if (naoPrato.length && confirm(`Apagar ${naoPrato.length} fichas que NÃO são prato (instruções, rótulos, cabeçalhos)?`)) {
      ids.push(...naoPrato.map((a) => a.ficha.id));
    }
    const extras = consolidar.flatMap((c) => c.duplicadas);
    if (extras.length && confirm(`Apagar ${extras.length} duplicatas exatas, mantendo a melhor de cada grupo (${consolidar.length} grupos)?`)) {
      ids.push(...extras.map((d) => d.id));
    }
    if (!ids.length) return console.log("Nada apagado. Plano e backup estão no arquivo baixado.");

    let ok = 0; const falhas = [];
    for (const id of ids) {
      const r = await fetch(`${base}/${id}`, { method: "DELETE", headers });
      if (r.ok || r.status === 204) ok += 1;
      else falhas.push(`${id}: ${r.status}`);
    }
    console.log(`%cApagadas ${ok}/${ids.length}${falhas.length ? " · falhas: " + falhas.join(", ") : ""}`, "font-weight:600;font-size:13px");
    const depois = await fetch(base, { headers, cache: "no-store" }).then((r) => r.json());
    console.log(`Restaram ${depois.fichas.length} fichas. Parecidos para revisar continuam no plano-fichas.json.`);
  })().catch((e) => console.error("Falha na curadoria:", e));
