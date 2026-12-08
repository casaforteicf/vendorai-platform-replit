create table if not exists ab_cotacao_fornecedor_itens (
  id text primary key,
  tenant_id text not null references tenants(id) on delete cascade,
  cotacao_id text not null,
  fornecedor_id text not null,
  item_id text not null,
  preco_unitario numeric(15,4) not null,
  quantidade numeric(15,4) not null,
  total numeric(15,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ab_cotacao_fornecedor_itens_tenant_uq unique (tenant_id, id),
  constraint ab_cotacao_fornecedor_itens_chave_uq unique (tenant_id, cotacao_id, fornecedor_id, item_id)
);
create index if not exists ab_cotacao_fornecedor_itens_cot_idx on ab_cotacao_fornecedor_itens (tenant_id, cotacao_id, fornecedor_id);
