-- Wivolta: tarifas Repsol VIVA extraídas das fichas oficiais versão 20261203.
-- Importa apenas preços-base. O desconto condicional até 15% não é aplicado automaticamente.
-- IVA excluído; sem fidelização; oferta válida até 31/12/2026.
-- Migration preparada na branch de teste; não executar em produção sem revisão.

with potencias(kva,termo) as (
 values (1.15,.1923),(2.30,.2645),(3.45,.3318),(4.60,.4621),(5.75,.5364),
        (6.90,.6236),(10.35,.8854),(13.80,1.1772),(17.25,1.4891),(20.70,1.8409)
),
planos(plano,simples,fora_vazio,vazio,fonte) as (
 values
 ('Viva Eletricidade',.195000,.228362,.127911,'VIVA_Geral_E_20261203_HQ.pdf — V12, tabela de preços, p.2'),
 ('Viva Exclusiva Eletricidade',.185000,.217362,.119911,'VIVA_Exclusiva_E_20261203_HQ.pdf — V10, tabela de preços, p.2')
),
ciclos(ciclo) as (values ('simples'::text),('bi-horario'::text)),
ofertas as (
 select 'Repsol'::text comercializador,p.plano,'residencial'::text segmento,
 'eletricidade'::text energia,'fixa'::text modalidade,c.ciclo,k.kva potencia_min_kva,k.kva potencia_max_kva,
 case when c.ciclo='simples' then p.simples end preco_simples,
 case when c.ciclo='bi-horario' then p.fora_vazio end preco_fora_vazio,
 case when c.ciclo='bi-horario' then p.vazio end preco_vazio,k.termo termo_fixo_dia,
 0::numeric desconto_percentagem,
 'Preço base. Desconto condicional até 15% no termo de energia, sujeito a faturação eletrónica, débito direto e serviços adicionais; não aplicado automaticamente. Sem fidelização. IVA acresce.'::text desconto_condicoes,
 0::integer fidelizacao_meses,date '2026-12-03' validade_inicio,date '2026-12-31' validade_fim,
 false iva_incluido,p.fonte fonte_documental,'ativo'::text estado
 from potencias k cross join planos p cross join ciclos c
)
update public.ofertas_energia x
set preco_simples=v.preco_simples,preco_fora_vazio=v.preco_fora_vazio,preco_vazio=v.preco_vazio,
    termo_fixo_dia=v.termo_fixo_dia,validade_inicio=v.validade_inicio,validade_fim=v.validade_fim,
    fidelizacao_meses=0,estado='ativo',desconto_percentagem=0,
    desconto_condicoes=v.desconto_condicoes,iva_incluido=false,fonte_documental=v.fonte_documental
from ofertas v
where x.comercializador=v.comercializador and x.plano=v.plano and x.segmento=v.segmento
 and x.energia=v.energia and x.ciclo=v.ciclo and x.potencia_min_kva=v.potencia_min_kva
 and x.potencia_max_kva=v.potencia_max_kva and x.desconto_percentagem=0;

with potencias(kva,termo) as (
 values (1.15,.1923),(2.30,.2645),(3.45,.3318),(4.60,.4621),(5.75,.5364),
        (6.90,.6236),(10.35,.8854),(13.80,1.1772),(17.25,1.4891),(20.70,1.8409)
),
planos(plano,simples,fora_vazio,vazio,fonte) as (
 values
 ('Viva Eletricidade',.195000,.228362,.127911,'VIVA_Geral_E_20261203_HQ.pdf — V12, tabela de preços, p.2'),
 ('Viva Exclusiva Eletricidade',.185000,.217362,.119911,'VIVA_Exclusiva_E_20261203_HQ.pdf — V10, tabela de preços, p.2')
),
ciclos(ciclo) as (values ('simples'::text),('bi-horario'::text)),
ofertas as (
 select 'Repsol'::text comercializador,p.plano,'residencial'::text segmento,
 'eletricidade'::text energia,'fixa'::text modalidade,c.ciclo,k.kva potencia_min_kva,k.kva potencia_max_kva,
 case when c.ciclo='simples' then p.simples end preco_simples,
 case when c.ciclo='bi-horario' then p.fora_vazio end preco_fora_vazio,
 case when c.ciclo='bi-horario' then p.vazio end preco_vazio,k.termo termo_fixo_dia,
 0::numeric desconto_percentagem,
 'Preço base. Desconto condicional até 15% no termo de energia, sujeito a faturação eletrónica, débito direto e serviços adicionais; não aplicado automaticamente. Sem fidelização. IVA acresce.'::text desconto_condicoes,
 0::integer fidelizacao_meses,date '2026-12-03' validade_inicio,date '2026-12-31' validade_fim,
 false iva_incluido,p.fonte fonte_documental,'ativo'::text estado
 from potencias k cross join planos p cross join ciclos c
)
insert into public.ofertas_energia (
 comercializador,plano,segmento,energia,modalidade,ciclo,potencia_min_kva,potencia_max_kva,
 preco_simples,preco_fora_vazio,preco_vazio,termo_fixo_dia,desconto_percentagem,
 desconto_condicoes,fidelizacao_meses,validade_inicio,validade_fim,iva_incluido,fonte_documental,estado
)
select v.* from ofertas v
where not exists (
 select 1 from public.ofertas_energia x
 where x.comercializador=v.comercializador and x.plano=v.plano and x.segmento=v.segmento
  and x.energia=v.energia and x.ciclo=v.ciclo and x.potencia_min_kva=v.potencia_min_kva
  and x.potencia_max_kva=v.potencia_max_kva and x.desconto_percentagem=0
);
