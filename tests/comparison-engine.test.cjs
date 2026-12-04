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
  assert.equal(r.energia, 160);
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
