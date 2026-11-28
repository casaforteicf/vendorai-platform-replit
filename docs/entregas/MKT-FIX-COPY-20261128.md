# MKT-FIX — Overlay duplicado e qualidade da copy

Data: 2026-11-28
Branch: `feat/mkt-overlay-copy` (base `main` @ b4042720b)

## Problemas
1. O vídeo com texto gravado no MP4 (#3802) continuava recebendo o **overlay da prévia**
   (headline/apoio/CTA), gerando texto duplicado/sobreposto na revisão.
2. A copy gerada ainda abria com fórmulas fracas (“Descubra tudo sobre…”, “Tire suas
   dúvidas…”) em vez de benefício/oferta.

## Correções
- Prévia: para mídia **vídeo**, o overlay de texto do React não é renderizado — o que vale é
  o texto gravado no MP4 (via “Aplicar texto no vídeo”). Para imagem, overlay segue normal.
- Prompt da copy reforçado:
  - proíbe “Descubra”, “Tire suas dúvidas”, “Conheça”, “Saiba tudo” e repetição do tema;
  - exige benefício concreto na headline e razão para agir no apoio;
  - exemplo few-shot (hotel).

## Validação
- API build **EXIT 0**; frontend build **EXIT 0**.
- Testes: vendor-brain **51/51**; funil **7/7**.
