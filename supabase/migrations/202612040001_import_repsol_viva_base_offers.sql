-- Wivolta: importação verificada das tarifas Repsol VIVA (fichas versão 20261203).
-- Só preços-base entram no comparador. O desconto condicional até 15% fica registado,
-- mas não é aplicado automaticamente. IVA excluído; sem fidelização; validade até 31/12/2026.
-- Preparado na branch de teste; não executar em produção sem revisão.

with potencias(kva, termo) as (
  values (1.15,0.1923),(2.30,0.2645),(3.45,0.3318),(4.60,0.4621),(5.75,0.5364),
         (6.90,0.6236),(10.35,0.8854),(13.80,1.1772),(17.25,1.4891),(20.70,1.8409)
),
planos(plano, simples, fora_vazio, vazio, fonte) as (
  values
  ('Viva Eletricidade',0.195000,0.228362,0.127911,'VIVA_Geral_E_20261203_HQ.pdf — versão V12 20261203, tabela de preços, página 2'),
  ('Viva Exclusiva Eletricidade',0.185000,0.217362,0.119911,'VIVA_Exclusiva_E_20261203_HQ.pdf — versão V10 20261203, tabela de preços, página 2')
),
ciclos(ciclo) as (values ('simples'::text),('bi-horario'::text)),
ofertas as (
  select 'Repsol'::text comercializador, p.plano, 'residencial'::text segmento,
         'eletricidade'::text energia, 'fixa'::text modalidade, c.ciclo,
         k.kva potencia_min_kva, k.kva potencia_max_kva,
         case when c.ciclo='simples' then p.simples end preco_simples,
         case when c.ciclo='bi-horario' then p.fora_vazio end preco_fora_vazio,
         case when c.ciclo='bi-horario' then p.vazio end preco_vazio,
         k.termo termo_fixo_dia, 0::numeric desconto_percentagem,
         'Preço base. Desconto condicional até 15% no termo de energia, sujeito a faturação eletrónica, débito direto e serviços adicionais; não aplicado automaticamente. Sem fidelização. IVA acresce.'::text desconto_condicoes,
         0::integer fidelizacao_meses, date '2026-12-03' validade_inicio,
         date '2026-12-31' validade_fim, false iva_incluido, p.fonte fonte_documental,
         'ativo'::text estado
  from potencias k cross join planos p cross join ciclos c
)
insert into public.ofertas_energia (
  comercializador,plano,segmento,energia,modalidade,ciclo,potencia_min_kva,potencia_max_kva,
  preco_simples,preco_fora_vazio,preco_vazio,termo_fixo_dia,desconto_percentagem,
  desconto_condicoes,fidelizacao_meses,validade_inicio,validade_fim,iva_incluido,fonte_documental,estado
)
select o.* from ofertas o
where not exists (
  select 1 from public.ofertas_energia x
  where x.comercializador=o.comercializador and x.plano=o.plano
    and x.segmento=o.segmento and x.energia=o.energia and x.ciclo=o.ciclo
    and x.potencia_min_kva=o.potencia_min_kva and x.potencia_max_kva=o.potencia_max_kva
    and x.desconto_percentagem=0 and x.fonte_documental=o.fonte_documental
);

-- Atualiza apenas registos-base já existentes das mesmas fichas, sem ativar variantes de desconto.
update public.ofertas_energia o
set validade_inicio=date '2026-12-03', validade_fim=date '2026-12-31',
    fidelizacao_meses=0, estado='ativo',
    desconto_condicoes='Preço base. Desconto condicional até 15% não aplicado automaticamente; sujeito a faturação eletrónica, débito direto e serviços adicionais. Sem fidelização. IVA acresce.'
where o.comercializador='Repsol'
  and o.plano in ('Viva Eletricidade','Viva Exclusiva Eletricidade')
  and o.segmento='residencial' and o.energia='eletricidade'
  and o.desconto_percentagem=0
  and o.fonte_documental like '%20261203%';
