# HOTELCRM-2027 · Cotação de hospedagem

Atualizado em 08/12/2026. Branch local `hotelcrm-2027-cotacao`.

## Implementação parcial

O modal compartilhado pelo CRM e pela tela de propostas usa o perfil comercial do tenant para exibir o formulário de Hotelaria. O ajuste dá nome próprio à cotação, destaca acomodação e regime, esclarece a mensagem pública e exige validade ao concluir a cotação. O rascunho segue disponível sem validade. Os demais perfis comerciais continuam usando seus campos existentes.

Arquivo funcional alterado: `artifacts/frontend/src/pages/Propostas.tsx`.

## Pendências

Formulário estruturado de ocupação e datas, consulta de disponibilidade, catálogo editável por hotel, 28 tarifas de 2027 em rascunho, opções de agência/excursão/evento, parcelamento, revisão de PDF/WhatsApp e validação do isolamento em produção.

## Validação e publicação

`git diff --check` executado com sucesso. A instalação offline do pnpm falhou por ausência de metadados de dependência no cache, portanto build e testes de frontend não foram executados. A Contabo respondeu com saúde de produção OK. O operador informou `LOT_NOT_REGISTERED` e `BUILD=BLOCKED`. Sem PR, build, homologação ou publicação. O registro de um lote publicável depende de um commit remoto que contenha a versão completa e validável.
