-- Importação de preçários por IA: guardar apenas após confirmação humana.
create table if not exists public.importacoes_precarios (
 id uuid primary key default gen_random_uuid(),
 dados jsonb not null,
 estado text not null default 'aguarda_validacao' check (estado in ('aguarda_validacao','validado','rejeitado')),
 origem text not null default 'upload_manual',
 created_at timestamptz not null default now(),
 validado_em timestamptz,
 notas_validacao text
);
create index if not exists importacoes_precarios_estado_created_idx
 on public.importacoes_precarios (estado, created_at desc);
alter table public.importacoes_precarios enable row level security;
revoke all on public.importacoes_precarios from anon, authenticated;
