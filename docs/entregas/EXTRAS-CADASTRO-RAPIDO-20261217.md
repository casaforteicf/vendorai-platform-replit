# EXTRAS-CADASTRO-RAPIDO-20261217 • v1 • 17/12/2026

Branch: `feat/extras-cadastrados-20261217`  
Base: `origin/main` @ `cccab7982`  
Status: implementado e validado tecnicamente (build + testes); PR e publicação pendentes no momento do commit.

## Objetivo

Facilitar a alocação de extras no modal **Extras por turno**:

- mostrar explicitamente os extras já cadastrados no banco para o turno/data;
- eliminar, na alocação por turno, o formulário longo de função/setor/turno;
- permitir cadastrar um extra novo apenas com o nome, usando setor, turno e horário do cabeçalho;
- deixar claro quando o banco está vazio ou não há extra disponível naquela data.

## O que mudou

- O seletor do turno passou a ser identificado como **Extras cadastrados disponíveis**.
- Mensagens de estado:
  - banco vazio: **Nenhum extra cadastrado no banco**;
  - banco com contatos, mas sem ninguém livre na data: **Nenhum extra disponível nesta data**;
  - com opções: **Escolher extra cadastrado**.
- Foi removido do bloco de cada turno o formulário com `PerfilExtra` (funções, setores, turnos e telefone).
- No lugar foi incluído **Cadastrar novo extra (só o nome)**:
  - o setor, o turno e o horário vêm do cabeçalho do grupo;
  - o contato é criado no banco como função `Extra`, com o grupo atual, disponibilidade de domingo a sábado e alocação imediata na data;
  - função/telefone podem ser completados depois na edição do contato.
- O cadastro completo no banco continua disponível, recolhido, com o rótulo **Cadastrar extra para reutilizar (perfil completo)**.
- Botões de data do calendário de extras receberam `aria-label` para acessibilidade e testes.
- O extra existente continua sendo adicionado pelo mecanismo atual de `bookings`/`vincular`, sem alterar serviço ou valor padrão do turno.

## Arquivos alterados

- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.extras.test.tsx` (novo)

Backend: não alterado. O estado continua usando `extraPeople[].bookings` e o schema existente da escala.

## Validação executada

| Comando | Resultado |
| --- | --- |
| `pnpm --dir artifacts/frontend exec vitest run ...` (8 arquivos de escalas e extras) | **48 testes aprovados** |
| Testes novos de extras | **2 aprovados**: listar extra cadastrado e alocar; cadastrar novo só com nome e alocar |
| `pnpm --dir artifacts/frontend run build` | **EXIT 0**, bundle budget aprovado |
| `pnpm --dir artifacts/frontend run typecheck` | vermelho por erros pré-existentes fora deste lote; sem ocorrências nos arquivos alterados |

## Observação sobre o banco

Na versão salva consultada, o banco de extras está vazio. Nesse caso a lista aparece vazia de propósito e o modal oferece o cadastro rápido por nome. Extras já existentes aparecem quando estão livres na data.

## Pendências

- PR, homologação e publicação.
- O cadastro rápido não substitui o cadastro completo para quem precisa definir várias funções/setores/turnos; esse caminho continua disponível no bloco recolhido.
- Se for necessário usar colaboradores fixos da escala como extras, isso exige uma regra adicional (não foi alterado neste lote).
