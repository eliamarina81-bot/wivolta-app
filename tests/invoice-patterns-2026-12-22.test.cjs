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

test("linhas simples com sinal somam o líquido e o rótulo 'até 100 kWh' não é consumo", () => {
  const r = parse([
    "Cashback Power",
    "Potência Contratada 6,90 kVA Simples",
    "Período de faturação: 03/12/2020 a 02/01/2021",
    "Consumo em Simples 03/12/2020 a 31/12/2020 300,00 kWh 0,130000 € 39,00 €",
    "Consumo em Simples (até 100 kWh) 03/12/2020 a 31/12/2020 80,00 kWh 0,130000 € 10,40 €",
    "TOTAL A PAGAR 60,00 €",
  ]);
  assert.equal(r.fornecedor, "Cashback Power");
  assert.equal(r.simples, "380");
  assert.equal(r.preco_simples, 0.13);
});

test("acerto negativo entra no líquido com aviso; formato (kWh) € preço", () => {
  const r = parse([
    "MEO Energia",
    "Potência 17,25 kVA",
    "Período de faturação: 21/09/2021 a 20/10/2021",
    "Acerto do consumo em Simples 21/08/2021 20/09/2021 -100,00 (kWh) € 0,1508 € -15,08 23%",
    "Consumo de cliente em Simples 21/08/2021 20/10/2021 400,00 (kWh) € 0,1508 € 60,32 23%",
    "TOTAL A PAGAR 50,00 €",
  ]);
  assert.equal(r.simples, "300");
  assert.equal(r.preco_simples, 0.1508);
  assert.ok(r.warnings.some((w) => /acerto/i.test(w)));
});

test("quantidade sem unidade seguida de preço (Energia Simples)", () => {
  const r = parse([
    "info@energiasimples.pt",
    "Potência 6,90 kVA",
    "Período de faturação: 01/10/2021 a 11/10/2021",
    "Acerto do consumo em Simples 01/09/2021 30/09/2021 -10,00 0,200000 -2,00 €",
    "Consumo medido em Simples 01/10/2021 11/10/2021 60,00 0,200000 12,00 €",
    "TOTAL A PAGAR 12,00 €",
  ]);
  assert.equal(r.fornecedor, "Energia Simples");
  assert.equal(r.simples, "50");
});

test("potência em kW junto a tarifa/BTN; teto do produto nunca é a potência", () => {
  const audax = parse([
    "Audax",
    "Tarifa: BTN, 13,80 kW, Simples",
    "Período de faturação: 15/07/2023 a 14/08/2023",
    "Ativa Simples 752,00kWh X 0,220533 €/kWh",
    "TOTAL A PAGAR 178,22 €",
  ]);
  assert.equal(audax.potencia, "13.80");
  const plenitude = parse([
    "Plenitude",
    "PRODUTO: BTN <=20,7 Simples (de 3,45 até 20,7 kVA)",
    "POTÊNCIA: P1: 5,750 kW",
    "Período de faturação: 11/03/2023 a 10/04/2023",
    "Consumo Simples 327,00 kWh",
    "Preço tarifas acesso às redes:",
    "Simple (11/03/2023 - 10/04/2023): 327 kWh * -0,095800 €/kWh (23% IVA) -31,3266 €",
    "Preço da energia:",
    "Simple (11/03/2023 - 10/04/2023): 327 kWh * 0,229537 €/kWh (23% IVA) 75,0586 €",
    "TOTAL A PAGAR 67,32 €",
  ]);
  assert.equal(plenitude.potencia, "5.75");
  assert.equal(plenitude.preco_simples, 0.133737, "energia + acesso, não o bruto");
  assert.ok(plenitude.warnings.some((w) => /kW/.test(w)));
});

test("gás Termo de Energia soma linhas faturadas e valida com IEC; m³ do cálculo", () => {
  const r = parse([
    "Endesa",
    "B Gás",
    "Escalão 2 de BP",
    "Período de faturação: 06/09/2021 a 05/10/2021",
    "Termo de Energia (Real) 23 kWh 0,068200 € 1,57 €",
    "Termo de Energia (Real) 1.021 kWh 0,064300 € 65,65 €",
    "Termo de Energia (Estimado) 117 kWh 0,064300 € 7,52 €",
    "Imposto Especial Consumo GN 1.161 kWh 0,001000 € 1,16 €",
    "Consumo 95 (m³) X PCS 11,23 = 1.067 kWh",
    "Consumo 94 (kWh) / PCS 11,23 = 8 m³",
    "TOTAL A PAGAR 81,94 €",
  ]);
  assert.equal(r.gas, "1161");
  assert.equal(r.gas_m3, 103);
  assert.equal(r.preco_gas_kwh, 0.0682);
});

test("Galp dual simples: líquido de acerto, gás escalão, total por equação", () => {
  const r = parse([
    "Galp",
    "Tarifa Contratada 6,9kVA Simples",
    "Período de faturação: 19/12/2022 a 19/01/2023",
    "Energia Simples 200 kWh 0,2023 €/kWh 40,46 €",
    "Energia Simples 205 kWh 0,2023 €/kWh 41,47 €",
    "ACERTO DE VALORES FATURADOS ANTERIORMENTE",
    "Energia Simples 47 kWh 0,2023 €/kWh 9,51 €",
    "TOTAL DE ACERTOS 9,51 €",
    "Gás Natural",
    "Energia Escalão 2 337 kWh 0,1595 €/kWh 53,75 €",
    "VALOR TOTAL DESTA FATURA 127,06 € + 25,68 € = 152,74 €",
    "Informação complementar",
    "Energia Simples 405 kWh 0,0500 €/kWh 20,25 €",
  ]);
  assert.equal(r.tarifa, "simples");
  assert.equal(r.simples, "358");
  assert.equal(r.gas, "337");
  assert.equal(r.preco_gas_kwh, 0.1595);
  assert.equal(r.total_fatura, "152.74");
});

test("Repsol: período com ~, total do banco e gás estimado da secção", () => {
  const r = parse([
    "Repsol",
    "Potência 4,60 kVA",
    "Resumo Período Faturação: 2023-10-22 ~ 2023-11-21",
    "Valor a enviar ao banco:",
    "42,15€",
    "Termo de Energia Real 22/10 a 21/11 160 kWh x 0,134256 €/kWh 21,48",
    "Gás (Consumo)",
    "Termo de Energia Estimado 21/10 a 20/11 200 kWh x 0,110218 €/kWh 22,04",
  ]);
  assert.equal(r.periodo_inicio, "2023-10-22");
  assert.equal(r.periodo_fim, "2023-11-21");
  assert.equal(r.total_fatura, "42.15");
  assert.equal(r.gas, "200");
});

test("EDP: blocos principal + nota somam; nota de rodapé não é preço; Total*", () => {
  const r = parse([
    "EDP",
    "Potência 6,90 kVA",
    "Quanto tenho",
    "A B C D a pagar?",
    "115,29 €",
    "Consumo real",
    "Simples",
    "16 out a 14 nov 2021 100 kWh 0,1445 € 14,45 €",
    "Consumo real",
    "Simples",
    "15 out a 15 out 2021 4 kWh 0,1445 € 0,58 €",
    "GÁS NATURAL",
    "Consumo real (escalão 2) 963 kWh 1 0,0567 € 54,60 €",
    "Consumo real (escalão 2) 23 kWh 1 0,0567 € 1,30 €",
  ]);
  assert.equal(r.simples, "104");
  assert.equal(r.gas, "986");
  assert.equal(r.preco_simples, 0.1445);
  assert.equal(r.preco_gas_kwh, 0.0567);
  assert.equal(r.total_fatura, "115.29");
  const gasOnly = parse([
    "EDP",
    "Período de faturação: 05/03/2023 a 04/04/2023",
    "Consumo real (escalão 4) 1487 kWh 0,0525 € 78,07 €",
    "Total* 115,96 €",
  ]);
  assert.equal(gasOnly.total_fatura, "115.96");
});

test("preço implausível nunca é mostrado como preço", () => {
  const r = parse([
    "EDP",
    "Potência 6,90 kVA",
    "Período de faturação: 01/01/2024 a 31/01/2024",
    "Consumo real",
    "Simples",
    "1 jan a 31 jan 2024 100 kWh 1 € 100,00 €",
    "TOTAL A PAGAR 120,00 €",
  ]);
  assert.equal(r.preco_simples, null);
});
