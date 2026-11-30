# AB-22 — Ocupação por imagem (leitura e interpretação)

Atualização: 2026-11-30. Branch: `feat/ab-ocupacao-imagem`.

## 1. Objetivo

Fechar o teste obrigatório de importação da imagem de ocupação (oito registros):
a IA lê foto/print, devolve a tabela, o operador revisa e só então grava.
Zero impresso continua zero; célula ausente continua desconhecida.

## 2. Implementação

- `callOpenAIImageExtraction` no gateway existente (mesmo quota/key/log).
- `POST /ab/ocupacao/importar-imagem/previa`: lê a imagem, normaliza datas
  (DD/MM/AAAA → ISO), inteiros, duplicidade e divergência PAX+CHD≠total.
  **Não grava.**
- `POST /ab/ocupacao/importar-imagem`: grava com `origem='importacao'` e
  autoria; sem `sobrescrever=true` não toca em dia já lançado; campo nulo do
  documento não apaga valor confirmado.
- Tela `/hotelaria/restaurante/ocupacao/importar-imagem` com prévia editável,
  pendências, avisos e confirmação.

## 3. Regras

- Data sem ano explícito vira pendência (não inventa ano).
- Zero é zero; ausente é `null`.
- Negativo/ilegível vira `null` + pendência.
- Data duplicada é aviso e a segunda é descartada.
- Total divergente de PAX+CHD é aviso, não correção silenciosa.

## 4. Evidências

- Testes de normalização: **8/8** (oito datas, soma 753, zero, duplicidade,
  total divergente, data sem ano, negativo, payload inválido).
- Imagem de referência: `docs/evidencias/ocupacao-referencia.png`.
- Leitura real em produção e resultado registrados na sequência.

## 5. Pendências

- Confirmar a gravação real apenas em dia sem previsão aprovada.
- Os 37 PDFs de receita continuam ausentes.
