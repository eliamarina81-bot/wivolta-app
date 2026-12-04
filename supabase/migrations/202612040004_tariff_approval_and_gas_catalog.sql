-- Aprovação de importações e extensão do catálogo para gás natural.
-- Aplicada no projeto Supabase Wivolta em 2026-12-04.
alter table public.importacoes_precarios
 add column if not exists validado_por uuid references auth.users(id),
 add column if not exists oferta_id uuid,
 add column if not exists notas_validacao text;
alter table public.importacoes_precarios enable row level security;
revoke all on public.importacoes_precarios from anon, authenticated;
grant select, insert, update on public.importacoes_precarios to authenticated;
drop policy if exists "staff gere importacoes de precarios" on public.importacoes_precarios;
create policy "staff gere importacoes de precarios" on public.importacoes_precarios
 for all to authenticated using (public.wivolta_is_staff()) with check (public.wivolta_is_staff());
alter table public.ofertas_energia
 add column if not exists escalao_gas smallint,
 add column if not exists consumo_anual_min_kwh numeric(12,2),
 add column if not exists consumo_anual_max_kwh numeric(12,2),
 add column if not exists preco_gas_kwh numeric(12,6),
 add column if not exists preco_gas_kwh_com_iva numeric(12,6),
 add column if not exists termo_fixo_gas_dia_com_iva numeric(12,6),
 add column if not exists desconto_duracao text,
 add column if not exists debito_direto_obrigatorio boolean,
 add column if not exists fatura_eletronica_obrigatoria boolean,
 add column if not exists origem_importacao_id uuid references public.importacoes_precarios(id);
do $$ begin
 if not exists(select 1 from pg_constraint where conname='ofertas_energia_escalao_gas_chk') then
  alter table public.ofertas_energia add constraint ofertas_energia_escalao_gas_chk check (escalao_gas is null or escalao_gas between 1 and 4);
 end if;
end $$;
create index if not exists ofertas_energia_gas_escalao_idx on public.ofertas_energia
 (energia,escalao_gas,consumo_anual_min_kwh,consumo_anual_max_kwh) where energia in ('gas','dual');
create or replace function public.wivolta_aprovar_importacao_precario(p_importacao_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d jsonb; v_id uuid; v_energia text; v_ciclo text; v_estado text;
begin
 if not public.wivolta_is_staff() then raise exception 'Acesso reservado à equipa Wivolta.'; end if;
 select dados into d from public.importacoes_precarios where id=p_importacao_id and estado='aguarda_validacao' for update;
 if d is null then raise exception 'Importação não encontrada ou já processada.'; end if;
 v_energia:=case lower(coalesce(d->>'energia','')) when 'gas' then 'gas' when 'eletricidade' then 'eletricidade' when 'dual' then 'dual' else null end;
 if v_energia is null or nullif(trim(d->>'comercializador'),'') is null or nullif(trim(d->>'tarifa'),'') is null then raise exception 'Comercializadora, tarifa e tipo de energia são obrigatórios.'; end if;
 v_ciclo:=case when nullif(d->>'preco_ponta_sem_iva','') is not null or nullif(d->>'preco_ponta_com_iva','') is not null then 'tri-horario' when nullif(d->>'preco_fora_vazio_sem_iva','') is not null or nullif(d->>'preco_vazio_sem_iva','') is not null then 'bi-horario' else 'simples' end;
 v_estado:=case when nullif(d->>'validade_inicio','') is not null and nullif(d->>'validade_fim','') is not null and nullif(d->>'fonte_pagina','') is not null then 'ativo' else 'requer_validacao' end;
 insert into public.ofertas_energia
 (comercializador,plano,segmento,energia,modalidade,ciclo,potencia_min_kva,potencia_max_kva,preco_simples,preco_fora_vazio,preco_vazio,preco_cheias,preco_ponta,termo_fixo_dia,validade_inicio,validade_fim,iva_incluido,fonte_documental,estado,notas,escalao_gas,consumo_anual_min_kwh,consumo_anual_max_kwh,preco_gas_kwh,preco_gas_kwh_com_iva,termo_fixo_gas_dia_com_iva,desconto_condicoes,desconto_duracao,debito_direto_obrigatorio,fatura_eletronica_obrigatoria,origem_importacao_id)
 values
 (d->>'comercializador',d->>'tarifa',coalesce(nullif(d->>'segmento',''),'residencial'),v_energia,'fixa',v_ciclo,nullif(d->>'potencia_kva','')::numeric,nullif(d->>'potencia_kva','')::numeric,
 coalesce(nullif(d->>'preco_simples_sem_iva','')::numeric,nullif(d->>'preco_simples_com_iva','')::numeric),nullif(d->>'preco_fora_vazio_sem_iva','')::numeric,nullif(d->>'preco_vazio_sem_iva','')::numeric,nullif(d->>'preco_cheias_sem_iva','')::numeric,nullif(d->>'preco_ponta_sem_iva','')::numeric,
 coalesce(nullif(d->>'termo_fixo_eur_dia_sem_iva','')::numeric,nullif(d->>'termo_fixo_eur_dia_com_iva','')::numeric),nullif(d->>'validade_inicio','')::date,nullif(d->>'validade_fim','')::date,
 case when nullif(d->>'preco_simples_sem_iva','') is not null or nullif(d->>'preco_gas_kwh_sem_iva','') is not null then false when nullif(d->>'preco_simples_com_iva','') is not null or nullif(d->>'preco_gas_kwh_com_iva','') is not null then true else false end,
 coalesce(nullif(d->>'fonte_pagina',''),'Importação IA Wivolta'),v_estado,concat_ws(' | ',nullif(d->>'observacoes',''),nullif(d->>'fidelizacao','')),
 nullif(d->>'escalao_gas','')::smallint,nullif(d->>'consumo_anual_min_kwh','')::numeric,nullif(d->>'consumo_anual_max_kwh','')::numeric,nullif(d->>'preco_gas_kwh_sem_iva','')::numeric,nullif(d->>'preco_gas_kwh_com_iva','')::numeric,nullif(d->>'termo_fixo_eur_dia_com_iva','')::numeric,
 concat_ws(' | ',nullif(d->>'desconto',''),nullif(d->>'debito_direto',''),nullif(d->>'fatura_eletronica','')),nullif(d->>'duracao_desconto',''),
 case lower(coalesce(d->>'debito_direto','')) when 'sim' then true when 'não' then false when 'nao' then false else null end,
 case lower(coalesce(d->>'fatura_eletronica','')) when 'sim' then true when 'não' then false when 'nao' then false else null end,p_importacao_id)
 returning id into v_id;
 update public.importacoes_precarios set estado='validado',validado_em=now(),validado_por=auth.uid(),oferta_id=v_id where id=p_importacao_id;
 return jsonb_build_object('ok',true,'oferta_id',v_id,'estado_oferta',v_estado);
end $$;
revoke all on function public.wivolta_aprovar_importacao_precario(uuid) from public,anon;
grant execute on function public.wivolta_aprovar_importacao_precario(uuid) to authenticated;
