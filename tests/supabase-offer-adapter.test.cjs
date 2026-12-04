const test = require("node:test");
const assert = require("node:assert/strict");
const { mapSupabaseOffer, separateOffers } = require("../lib/supabase-offer-adapter.cjs");

const validSimple = {
  comercializador: "Fornecedor A", plano: "Plano Base", estado: "ativo",
  energia: "eletricidade", ciclo: "simples", segmento: "residencial",
  termo_fixo_dia: 0.3, preco_simples: 0.2, desconto_percentagem: 15,
  desconto_condicoes: "Débito direto e fatura eletrónica", fidelizacao_meses: 0,
  validade_inicio: "2026-01-01", validade_fim: "2026-12-31",
  iva_incluido: false, fonte_documental: "ficha.pdf"
};

test("mapeia colunas reais Supabase para o contrato do motor", () => {
  const o = mapSupabaseOffer(validSimple, "2026-12-04");
  assert.equal(o.status, "ready");
  assert.equal(o.precoSimples, 0.2);
  assert.equal(o.termoFixoDia, 0.3);
  assert.equal(o.ivaIncluido, false);
  assert.equal(o.descontoAplicado, false);
  assert.equal(o.temFidelizacao, false);
});

test("não ativa ofertas que não estejam com estado ativo", () => {
  const o = mapSupabaseOffer({ ...validSimple, estado: "requer_validacao" }, "2026-12-04");
  assert.equal(o.status, "pending_validation");
  assert.equal(o.elegivelParaRanking, false);
});

test("oferta sem preço ou termo diário fica pendente, nunca a zero euros", () => {
  const o = mapSupabaseOffer({ ...validSimple, preco_simples: null, termo_fixo_dia: null }, "2026-12-04");
  assert.equal(o.status, "pending_validation");
  assert.equal(o.elegivelParaRanking, false);
  assert.ok(o.pendingReasons.length >= 2);
});

test("valida os três preços bi-horários", () => {
  const o = mapSupabaseOffer({ ...validSimple, ciclo: "bi-horario", preco_simples: null, preco_fora_vazio: 0.2, preco_vazio: 0.1 }, "2026-12-04");
  assert.equal(o.status, "ready");
  assert.equal(o.precoForaVazio, 0.2);
  assert.equal(o.precoVazio, 0.1);
});

test("valida os três preços tri-horários", () => {
  const o = mapSupabaseOffer({ ...validSimple, ciclo: "tri-horario", preco_simples: null, preco_ponta: 0.3, preco_cheias: 0.2, preco_vazio: 0.1 }, "2026-12-04");
  assert.equal(o.status, "ready");
  assert.equal(o.precoPonta, 0.3);
  assert.equal(o.precoCheias, 0.2);
  assert.equal(o.precoVazio, 0.1);
});

test("exclui ofertas fora da validade", () => {
  const o = mapSupabaseOffer({ ...validSimple, validade_fim: "2026-12-03" }, "2026-12-04");
  assert.equal(o.status, "pending_validation");
});

test("separa prontas e pendentes e preserva alertas comerciais", () => {
  const rows = separateOffers([
    validSimple,
    { ...validSimple, comercializador: "Fornecedor B", estado: "requer_validacao", fidelizacao_meses: 12, servicos_obrigatorios: "Assistência Casa" }
  ], "2026-12-04");
  assert.equal(rows.ready.length, 1);
  assert.equal(rows.pending.length, 1);
  assert.equal(rows.pending[0].temFidelizacao, true);
  assert.equal(rows.pending[0].servicosObrigatorios, "Assistência Casa");
  assert.equal(rows.ready[0].descontoAplicado, false);
});
