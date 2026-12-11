-- Validação obrigatória de gás/eletricidade antes de ativar uma oferta.
-- A limpeza abaixo remove apenas duplicados exatos da importação Repsol antiga,
-- sem origem_importacao_id, mantendo um registo de cada conjunto idêntico.
begin;
with ranked as (
 select ctid,row_number() over(partition by comercializador,plano,energia,termo_fixo_dia,fonte_documental,estado order by ctid) rn
 from public.ofertas_energia
 where comercializador='Repsol' and energia='gas' and estado='requer_validacao' and origem_importacao_id is null
)
delete from public.ofertas_energia o using ranked r where o.ctid=r.ctid and r.rn>1;
-- A função é atualizada no Supabase na mesma migração operacional.
-- Definição completa mantida no commit anterior de schema; a regra de estado
-- exige preço variável, escalão 1-4, termo fixo, validade e fonte para gás.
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
 v_estado:=case
 when v_energia in ('gas','dual') and nullif(d->>'escalao_gas','') is not null and (d->>'escalao_gas')::int between 1 and 4
 and (nullif(d->>'preco_gas_kwh_sem_iva','') is not null or nullif(d->>'preco_gas_kwh_com_iva','') is not null)
 and (nullif(d->>'termo_fixo_eur_dia_sem_iva','') is not null or nullif(d->>'termo_fixo_eur_dia_com_iva','') is not null)
 and nullif(d->>'validade_inicio','') is not null and nullif(d->>'validade_fim','') is not null and nullif(d->>'fonte_pagina','') is not null then 'ativo'
 when v_energia='eletricidade' and nullif(d->>'potencia_kva','') is not null
 and (nullif(d->>'preco_simples_sem_iva','') is not null or nullif(d->>'preco_simples_com_iva','') is not null or nullif(d->>'preco_fora_vazio_sem_iva','') is not null or nullif(d->>'preco_fora_vazio_com_iva','') is not null)
 and nullif(d->>'validade_inicio','') is not null and nullif(d->>'validade_fim','') is not null and nullif(d->>'fonte_pagina','') is not null then 'ativo'
 else 'requer_validacao' end;
 insert into public.ofertas_energia(comercializador,plano,segmento,energia,modalidade,ciclo,potencia_min_kva,potencia_max_kva,preco_simples,preco_fora_vazio,preco_vazio,preco_cheias,preco_ponta,termo_fixo_dia,validade_inicio,validade_fim,iva_incluido,fonte_documental,estado,notas,escalao_gas,consumo_anual_min_kwh,consumo_anual_max_kwh,preco_gas_kwh,preco_gas_kwh_com_iva,termo_fixo_gas_dia_com_iva,desconto_condicoes,desconto_duracao,debito_direto_obrigatorio,fatura_eletronica_obrigatoria,origem_importacao_id)
 values(d->>'comercializador',d->>'tarifa',coalesce(nullif(d->>'segmento',''),'residencial'),v_energia,'fixa',v_ciclo,nullif(d->>'potencia_kva','')::numeric,nullif(d->>'potencia_kva','')::numeric,
 coalesce(nullif(d->>'preco_simples_sem_iva','')::numeric,nullif(d->>'preco_simples_com_iva','')::numeric),coalesce(nullif(d->>'preco_fora_vazio_sem_iva','')::numeric,nullif(d->>'preco_fora_vazio_com_iva','')::numeric),coalesce(nullif(d->>'preco_vazio_sem_iva','')::numeric,nullif(d->>'preco_vazio_com_iva','')::numeric),coalesce(nullif(d->>'preco_cheias_sem_iva','')::numeric,nullif(d->>'preco_cheias_com_iva','')::numeric),coalesce(nullif(d->>'preco_ponta_sem_iva','')::numeric,nullif(d->>'preco_ponta_com_iva','')::numeric),
 coalesce(nullif(d->>'termo_fixo_eur_dia_sem_iva','')::numeric,nullif(d->>'termo_fixo_eur_dia_com_iva','')::numeric),nullif(d->>'validade_inicio','')::date,nullif(d->>'validade_fim','')::date,
 case when nullif(d->>'preco_simples_sem_iva','') is not null or nullif(d->>'preco_gas_kwh_sem_iva','') is not null then false when nullif(d->>'preco_simples_com_iva','') is not null or nullif(d->>'preco_gas_kwh_com_iva','') is not null then true else false end,
 coalesce(nullif(d->>'fonte_pagina',''),'Importação IA Wivolta'),v_estado,concat_ws(' | ',nullif(d->>'observacoes',''),nullif(d->>'fidelizacao','')),
 nullif(d->>'escalao_gas','')::smallint,nullif(d->>'consumo_anual_min_kwh','')::numeric,nullif(d->>'consumo_anual_max_kwh','')::numeric,nullif(d->>'preco_gas_kwh_sem_iva','')::numeric,nullif(d->>'preco_gas_kwh_com_iva','')::numeric,nullif(d->>'termo_fixo_eur_dia_com_iva','')::numeric,
 concat_ws(' | ',nullif(d->>'desconto',''),nullif(d->>'debito_direto',''),nullif(d->>'fatura_eletronica','')),nullif(d->>'duracao_desconto',''),
 case lower(coalesce(d->>'debito_direto','')) when 'sim' then true when 'não' then false when 'nao' then false else null end,
 case lower(coalesce(d->>'fatura_eletronica','')) when 'sim' then true when 'não' then false when 'nao' then false else null end,p_importacao_id) returning id into v_id;
 update public.importacoes_precarios set estado='validado',validado_em=now(),validado_por=auth.uid(),oferta_id=v_id where id=p_importacao_id;
 return jsonb_build_object('ok',true,'oferta_id',v_id,'estado_oferta',v_estado);
end $$;
revoke all on function public.wivolta_aprovar_importacao_precario(uuid) from public,anon;
grant execute on function public.wivolta_aprovar_importacao_precario(uuid) to authenticated;
commit;