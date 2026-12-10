const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../lib/comparison-engine.cjs");

test("simples soma energia e termo diário pelo período", () => {
  const r = engine.simple({ consumoKwh: 1000, potenciaKva: 6.9, dias: 30 },
    { precoSimples: 0.2, termoFixoDia: 0.5 });
  assert.equal(r.energia, 200);
  assert.equal(r.potencia, 15);
  assert.equal(r.total, 215);
});

test("bi-horário usa consumos reais de cada período", () => {
  const r = engine.biHourly({ consumoForaVazioKwh: 600, consumoVazioKwh: 400, potenciaKva: 6.9 },
    { precoForaVazio: 0.2, precoVazio: 0.1, termoFixoDia: 0 });
  assert.equal(r.energia, 160);
});

test("tri-horário usa ponta, cheias e vazio separadamente", () => {
  const r = engine.triHourly({ consumoPontaKwh: 100, consumoCheiasKwh: 500, consumoVazioKwh: 400, potenciaKva: 10.35 },
    { precoPonta: 0.3, precoCheias: 0.2, precoVazio: 0.1, termoFixoDia: 0 });
  assert.equal(r.energia, 170);
});

test("não aplica descontos anunciados automaticamente", () => {
  const r = engine.simple({ consumoKwh: 100, potenciaKva: 3.45 },
    { precoSimples: 0.2, termoFixoDia: 0, descontoPercentagem: 20 });
  assert.equal(r.total, 20);
  assert.equal(r.descontoAplicado, false);
});

test("rejeita preço simples em falta", () => {
  assert.throws(() => engine.simple({ consumoKwh: 100, potenciaKva: 3.45 },
    { termoFixoDia: 0 }), /preço simples inválido/);
});

test("rejeita potência fora do escalão", () => {
  assert.throws(() => engine.simple({ consumoKwh: 100, potenciaKva: 6.9 },
    { precoSimples: 0.2, termoFixoDia: 0, potenciaMaxKva: 5.75 }), /acima do escalão/);
});

test("comparação ordena ofertas elegíveis e exclui dados incompletos", () => {
  const rows = engine.compare({ consumoKwh: 1000, potenciaKva: 6.9 }, [
    { comercializador: "A", ciclo: "simples", precoSimples: 0.2, termoFixoDia: 0.2 },
    { comercializador: "B", ciclo: "simples", precoSimples: 0.1, termoFixoDia: 0.2 },
    { comercializador: "C", ciclo: "simples", termoFixoDia: 0.2 }
  ]);
  assert.deepEqual(rows.map(x => x.comercializador), ["B", "A"]);
});


test("limita a três comercializadores e escolhe a oferta mais barata de cada um", () => {
  const ranked = engine.compare({ consumoKwh: 1000, potenciaKva: 6.9 }, [
    { comercializador: "Fornecedor A", plano: "Plano caro", ciclo: "simples", precoSimples: 0.18, termoFixoDia: 0.2 },
    { comercializador: "Fornecedor A", plano: "Plano barato", ciclo: "simples", precoSimples: 0.12, termoFixoDia: 0.2 },
    { comercializador: "Fornecedor B", plano: "Plano B", ciclo: "simples", precoSimples: 0.13, termoFixoDia: 0.2 },
    { comercializador: "Fornecedor C", plano: "Plano C", ciclo: "simples", precoSimples: 0.14, termoFixoDia: 0.2 },
    { comercializador: "Fornecedor D", plano: "Plano D", ciclo: "simples", precoSimples: 0.15, termoFixoDia: 0.2 }
  ]);
  const top = engine.topThreeBySupplier(ranked, 3);
  assert.deepEqual(top.map(x => x.comercializador), ["Fornecedor A", "Fornecedor B", "Fornecedor C"]);
  assert.deepEqual(top.map(x => x.plano), ["Plano barato", "Plano B", "Plano C"]);
  assert.equal(new Set(top.map(x => x.comercializador)).size, 3);
});
