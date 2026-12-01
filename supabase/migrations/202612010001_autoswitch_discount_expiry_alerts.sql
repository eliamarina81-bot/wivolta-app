-- Wivolta AutoSwitch: alertas internos de fim de desconto.
-- Não executa mudanças de fornecedor nem envia mensagens ao cliente.
-- Regista alertas para validação humana no painel de administração.

create or replace function public.wivolta_processar_alertas_fim_desconto()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  r record;
  v_created integer := 0;
begin
  for r in
    select p.id, p.nome, p.energia, p.comercializador_atual,
           p.fim_desconto, p.proxima_revisao_em
    from public.wivolta_pedidos_autoswitch p
    where p.estado_acompanhamento = 'ativo'
      and p.consentimento_acompanhamento = true
      and p.consentimento_rgpd = true
      and p.fim_desconto between current_date and (current_date + 15)
      and coalesce(p.pausado_em, 'infinity'::timestamptz) > now()
    order by p.fim_desconto
  loop
    if not exists (
      select 1
      from public.wivolta_autoswitch_revisoes x
      where x.pedido_id = r.id
        and x.tipo = 'fim_desconto_15_dias'
        and x.dados_snapshot ->> 'fim_desconto' = r.fim_desconto::text
    ) then
      insert into public.wivolta_autoswitch_revisoes
        (pedido_id, proxima_revisao, notas, estado, tipo, motivo,
         dados_snapshot, analisada_em)
      values
        (r.id, r.fim_desconto,
         'Alerta interno: o desconto termina nos próximos 15 dias. Confirmar condições atuais e contactar o cliente.',
         'alerta_pendente',
         'fim_desconto_15_dias',
         'O desconto do contrato termina em ' || r.fim_desconto::text ||
           '. Rever a fatura e as condições antes de apresentar alternativas.',
         jsonb_build_object(
           'energia', r.energia,
           'comercializador_atual', r.comercializador_atual,
           'fim_desconto', r.fim_desconto,
           'dias_ate_fim_desconto', (r.fim_desconto - current_date)
         ),
         now());
      v_created := v_created + 1;
    end if;
  end loop;

  return jsonb_build_object('alertas_criados', v_created, 'executado_em', now());
end;
$function$;

revoke all on function public.wivolta_processar_alertas_fim_desconto() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'wivolta-alertas-fim-desconto-diario'
  ) then
    perform cron.schedule(
      'wivolta-alertas-fim-desconto-diario',
      '20 8 * * *',
      'select public.wivolta_processar_alertas_fim_desconto();'
    );
  end if;
end;
$$;
