-- Wivolta: historico de segmento e preferencias/autorizações solares
-- Esta migration é versionada na branch de testes; não aplicar no projeto partilhado/produção nesta fase.

create table if not exists public.wivolta_segmento_cliente_historico (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid null references public.wivolta_pedidos_autoswitch(id) on delete set null,
  sessao_id uuid null,
  segmento_cliente text not null check (segmento_cliente in ('residencial','empresarial')),
  origem text not null check (origem in ('pos_leitura','formulario_acompanhamento','correcao_equipa')),
  registado_em timestamptz not null default now()
);

create index if not exists wivolta_segmento_hist_pedido_idx
  on public.wivolta_segmento_cliente_historico(pedido_id, registado_em desc);
create index if not exists wivolta_segmento_hist_sessao_idx
  on public.wivolta_segmento_cliente_historico(sessao_id, registado_em desc);

create table if not exists public.wivolta_interesse_solar (
  id uuid primary key default gen_random_uuid(),
  sessao_id uuid not null,
  pedido_id uuid null references public.wivolta_pedidos_autoswitch(id) on delete set null,
  interesse text not null check (interesse in ('sim','talvez','nao')),
  autorizacao_informacao boolean not null default false,
  autorizacao_comercial boolean not null default false,
  data_interesse timestamptz not null default now(),
  data_autorizacao_informacao timestamptz null,
  data_autorizacao_comercial timestamptz null,
  revogada_informacao_em timestamptz null,
  revogada_comercial_em timestamptz null,
  versao_texto_interesse text not null,
  versao_texto_informacao text null,
  versao_texto_comercial text null,
  metodo_interesse text not null default 'radio' check (metodo_interesse in ('radio','select')),
  metodo_autorizacao_informacao text null check (metodo_autorizacao_informacao is null or metodo_autorizacao_informacao in ('checkbox','botao')),
  metodo_autorizacao_comercial text null check (metodo_autorizacao_comercial is null or metodo_autorizacao_comercial in ('checkbox','botao')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wivolta_solar_info_requires_timestamp check (
    (autorizacao_informacao = false and data_autorizacao_informacao is null)
    or (autorizacao_informacao = true and data_autorizacao_informacao is not null)
  ),
  constraint wivolta_solar_commercial_requires_timestamp check (
    (autorizacao_comercial = false and data_autorizacao_comercial is null)
    or (autorizacao_comercial = true and data_autorizacao_comercial is not null)
  )
);

create index if not exists wivolta_solar_sessao_idx
  on public.wivolta_interesse_solar(sessao_id, created_at desc);
create index if not exists wivolta_solar_pedido_idx
  on public.wivolta_interesse_solar(pedido_id, created_at desc);

alter table public.wivolta_segmento_cliente_historico enable row level security;
alter table public.wivolta_interesse_solar enable row level security;

-- Sem políticas públicas: o browser não recebe acesso direto a estes registos.
-- Escritas/leitura deverão passar por endpoint server-side com validação e controlo de acesso.
revoke all on public.wivolta_segmento_cliente_historico from anon, authenticated;
revoke all on public.wivolta_interesse_solar from anon, authenticated;

create or replace function public.wivolta_registar_alteracao_segmento()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.wivolta_segmento_cliente_historico
      (pedido_id, segmento_cliente, origem, registado_em)
    values (new.id, new.segmento_cliente, 'formulario_acompanhamento', coalesce(new.created_at, now()));
  elsif new.segmento_cliente is distinct from old.segmento_cliente then
    insert into public.wivolta_segmento_cliente_historico
      (pedido_id, segmento_cliente, origem, registado_em)
    values (new.id, new.segmento_cliente, 'formulario_acompanhamento', now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_wivolta_segmento_historico on public.wivolta_pedidos_autoswitch;
create trigger trg_wivolta_segmento_historico
after insert or update of segmento_cliente on public.wivolta_pedidos_autoswitch
for each row execute function public.wivolta_registar_alteracao_segmento();
