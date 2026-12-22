const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const context = vm.createContext({ console, window: {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "lib", "invoice-reconciliation.js"), "utf8"), context);
const start = html.indexOf("function normCode(s){");
const end = html.indexOf("function mostrarCampos", start);
assert.ok(start >= 0 && end > start);
vm.runInContext(html.slice(start, end), context);
const parse = (lines) => context.parseFaturaText(lines.join("\n"));

// Padrões gerais encontrados em 8 exemplos públicos novos (2026-12-22):
// Plenitude gás, Iberdrola, EDA, EEM, Luzboa, Goldenergy gás, Repsol gás,
// EDP Serviço Universal. Linhas sintéticas, sem dados pessoais.

test("consumo medido (kWh) datas quantidade preço valor (EDP Universal)", () => {
  const r = parse([
    "edp serviço universal",
    "Período de faturação 2018-02-14 a 2018-03-13",
    "Tarifa Contratada - BTN-Simples 3,45 até 20,7 kVA",
    "Potência Contratada - 6,9 kVA",
    "Consumo medido (kWh) 2018-02-14 2018-03-13 211 0,1646 34,73 23",
    "Potência Contratada 6,9 kVA (dias) 28 0,3072 8,60 23",
    "Total faturado 56,66",
  ]);
  assert.equal(r.simples, "211");
  assert.equal(r.preco_simples, 0.1646);
  assert.equal(r.periodo_inicio, "2018-02-14");
  assert.equal(r.total_fatura, "56.66");
});

test("consumo estimado Horas Cheias + faturação de/até (EEM Madeira)", () => {
  const r = parse([
    "EMPRESA DE ELECTRICIDADE DA MADEIRA, S.A",
    "Faturação (Euros) de 2018/03/02 até 2018/04/02",
    "BTN 3,45 a 20,7 kVA Simples Final",
    "Consumo estimado de 2018/03/02 a 2018/04/02 Horas Cheias (kWh) 48,00 0,1629 7,82 22",
    "Potência Contratada (6,90 kVA) de 2018/03/02 até 2018/04/02 32 dias 0,3040 9,73 22",
    "Total Faturado € 24,56",
  ]);
  assert.equal(r.fornecedor, "EEM");
  assert.equal(r.simples, "48");
  assert.equal(r.preco_simples, 0.1629);
  assert.equal(r.termo_fixo_dia, 0.304);
  assert.equal(r.periodo_inicio, "2018-03-02");
});

test("En. act. simples estimada, decimal OCR perdido (EDA Açores)", () => {
  const r = parse([
    "EDA Electricidade dos Açores, S.A.",
    "Período da Facturação: 2013-09-26 a 2013-10-28",
    "TARIFA: Simples de 3,45 a 20,7 kVA",
    "En. act. simples (estimada) 13-09-26 13-10-28 68 0,1426 970 16",
    "Potência Contratada (3,45 kVA) 13-09-26 13-10-28 33 0,1891 624 16",
    "MONTANTE € 20,99",
  ]);
  assert.equal(r.fornecedor, "EDA");
  assert.equal(r.tarifa, "simples");
  assert.equal(r.simples, "68");
  assert.equal(r.preco_simples, 0.1426);
  assert.equal(r.potencia, "3.45");
});

test("gás Termo de Energia com rótulo e valor em linhas separadas (Plenitude)", () => {
  const r = parse([
    "DETALHE DA FATURAÇÃO",
    "Termo Fixo",
    "(25/10/2025 - 26/12/2025): 63 dias * 0,089700 €/dia (6% IVA) 5,65 €",
    "Termo de Energia ACESSO ÀS REDES",
    "(25/10/2025 - 26/12/2025): 339,0000 kWh * 0,03902000 €/kWh (23% IVA) 13,23 €",
    "Termo de Energia",
    "(25/10/2025 - 26/12/2025): 339,0000 kWh * 0,07440700 €/kWh (23% IVA) 25,22 €",
    "TOTAL ENERGIA E TERMO FIXO 40,32 €",
    "Taxa de Ocupação do Subsolo (25/10/2025 - 26/12/2025): 63 dias * 0,00921419 €/dia 0,58 €",
  ]);
  assert.equal(r.gas, "339");
  assert.equal(r.termo_fixo_gas_dia, 0.0897);
  assert.equal(r.periodo_inicio, "2025-10-25");
  assert.equal(r.periodo_fim, "2025-12-26");
});

test("gás (Consumo) Real quantidade KWhxpreço não troca qtd por preço (Repsol)", () => {
  const r = parse([
    "REPSOL",
    "Escalão 1 Consumo de Gás",
    "Gás (Consumo) Real 26/01 a 23/02 56 KWhx0,062520 kWh",
    "TOTAL 9,27€",
  ]);
  assert.equal(r.gas, "56");
  assert.equal(r.preco_gas_kwh, 0.06252);
  assert.equal(r.gas_escalao, 1);
});

test("gás antigo só gás: período dd-mm-yy, total facturado, sem simples duplicado", () => {
  const r = parse([
    "GOLD ENERGY Comercializadora de Energia, S.A.",
    "Período de facturação 29-12-11 a 26-01-12",
    "Consumo Gás Natural Medido 24-12-11 31-12-11 9 kWh 0,056593 0,51",
    "Consumo Gás Natural Estimado 20-01-12 26-01-12 91 kWh 0,0587209 5,34",
    "Termo Fixo 01-01-12 31-01-12 1 Un 5,50 5,50",
    "Total Facturado 15,47",
  ]);
  assert.equal(r.periodo_inicio, "2011-12-29");
  assert.equal(r.total_fatura, "15.47");
  assert.equal(r.simples, "");
});

test("preço simples soma acesso às redes discriminado (Luzboa)", () => {
  const r = parse([
    "Imagem adaptada da LuzBoa",
    "4,6 kVA - Potência Contratada 21/10/2024 20/11/2024 31,00 dias 0,120000 3,72€ 23%",
    "Consumo em Simples (até 100 kWh) 21/10/2024 20/11/2024 103,33 kWh 0,125700 12,99€ 6%",
    "Consumo em Simples 21/10/2024 20/11/2024 84,67 kWh 0,125700 10,64€ 23%",
    "Acesso às redes em Simples (até 100 kWh) 21/10/2024 20/11/2024 103,33 kWh 0,062500 6,46€ 6%",
    "Acesso às redes em Simples 21/10/2024 20/11/2024 84,67 kWh 0,062500 5,29€ 23%",
  ]);
  assert.equal(r.simples, "188");
  assert.equal(r.preco_simples, 0.1882);
});

test("período da fatura com hífen (Iberdrola) sem inventar repartição tri-horária", () => {
  const r = parse([
    "IBERDROLA",
    "Período da fatura: 11/01/2018 - 09/02/2018",
    "Potência contratada: 6,9 kVA",
    "Ciclo horário: Diário",
    "Energia Consumida Estimada 465 kWh x €/kWh 78,26 €",
    "TOTAL A PAGAR 98,09 €",
    "Data de Leitura Tipo PONTA CHEIA VAZIO",
  ]);
  assert.equal(r.fornecedor, "Iberdrola");
  assert.equal(r.periodo_inicio, "2018-01-11");
  assert.equal(r.periodo_fim, "2018-02-09");
  assert.equal(r.total_fatura, "98.09");
});
