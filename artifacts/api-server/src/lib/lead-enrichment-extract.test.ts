import { describe, expect, it } from "vitest";
import {
  extractEmails,
  extractPhones,
  extractSiteSignals,
  instagramHandleFromUrl,
  isFreeMailDomain,
  normalizePhoneBr,
  pickOfficialSite,
} from "./lead-enrichment-extract.js";

const HTML = `<!doctype html><html><head>
<title>Pousada Recanto &amp; Lazer</title>
<meta property="og:description" content="Pousada familiar em Irani, SC" />
<meta property="og:image" content="/imagens/logo.png" />
</head><body>
<a href="https://instagram.com/recanto.lazer">Instagram</a>
<a href="https://www.facebook.com/recanto">Facebook</a>
<a href="https://wa.me/5549999999999">WhatsApp</a>
<a href="/contato">Contato</a>
<p>Fale com a gente: (49) 99999-9999 ou contato@recanto.com.br</p>
<p>CNPJ 11.222.333/0001-81</p>
</body></html>`;

describe("extractSiteSignals", () => {
  it("extrai título, descrição, logo, contatos e redes sociais", () => {
    const signals = extractSiteSignals(HTML, "https://recanto.com.br/");

    expect(signals.title).toBe("Pousada Recanto & Lazer");
    expect(signals.description).toBe("Pousada familiar em Irani, SC");
    expect(signals.logoUrl).toBe("https://recanto.com.br/imagens/logo.png");
    expect(signals.instagramHandle).toBe("recanto.lazer");
    expect(signals.socials["facebook"]).toBe("https://www.facebook.com/recanto");
    expect(signals.socials["whatsapp"]).toBe("https://wa.me/5549999999999");
    expect(signals.emails).toContain("contato@recanto.com.br");
    expect(signals.phones).toContain("(49) 99999-9999");
  });

  it("não confunde caminho interno do Instagram com perfil", () => {
    const html = `<a href="https://instagram.com/p/Cabc123/">post</a><a href="https://instagram.com/explore/">explorar</a>`;
    expect(extractSiteSignals(html, "https://site.com").instagramHandle).toBeNull();
  });

  it("ignora e-mails de imagem e de ferramenta", () => {
    expect(extractEmails(`<img src="logo@2x.png"><a href="mailto:vendas@loja.com.br">fale</a> banned@sentry.io`))
      .toEqual(["vendas@loja.com.br"]);
  });
});

describe("instagramHandleFromUrl", () => {
  it("aceita perfil e rejeita paths reservados", () => {
    expect(instagramHandleFromUrl("https://www.instagram.com/ajtermas/")).toBe("ajtermas");
    expect(instagramHandleFromUrl("https://instagram.com/reel/abc")).toBeNull();
    expect(instagramHandleFromUrl("https://facebook.com/ajtermas")).toBeNull();
  });
});

describe("normalizePhoneBr", () => {
  it("formata telefone brasileiro e ignora número inválido", () => {
    expect(normalizePhoneBr("+55 49 99999-9999")).toBe("(49) 99999-9999");
    expect(normalizePhoneBr("4933334444")).toBe("(49) 3333-4444");
    expect(normalizePhoneBr("0000000000")).toBeNull();
    expect(normalizePhoneBr("123")).toBeNull();
  });

  it("extrai telefones sem confundir CNPJ com telefone", () => {
    const phones = extractPhones("<p>CNPJ 11.222.333/0001-81</p><p>(49) 3333-4444</p>");
    expect(phones).toEqual(["(49) 3333-4444"]);
  });
});

describe("isFreeMailDomain", () => {
  it("separa e-mail gratuito de domínio próprio", () => {
    expect(isFreeMailDomain("gmail.com")).toBe(true);
    expect(isFreeMailDomain("recanto.com.br")).toBe(false);
  });
});

describe("pickOfficialSite", () => {
  const links = [
    { text: "Pousada Recanto no Instagram", href: "https://instagram.com/recanto" },
    { text: "Pousada Recanto - TripAdvisor", href: "https://www.tripadvisor.com.br/pousada" },
    { text: "Pousada Recanto Lazer - site oficial", href: "https://www.recantolazer.com.br/" },
    { text: "Outra empresa qualquer", href: "https://outraempresa.com.br/" },
  ];

  it("escolhe o domínio que combina com o nome da empresa", () => {
    expect(pickOfficialSite(links, "Pousada Recanto Lazer")).toBe("https://www.recantolazer.com.br");
  });

  it("não devolve rede social nem diretório como site oficial", () => {
    expect(pickOfficialSite([
      { text: "Instagram", href: "https://instagram.com/recanto" },
      { text: "TripAdvisor", href: "https://www.tripadvisor.com.br/x" },
    ], "Pousada Recanto")).toBeNull();
  });
});
