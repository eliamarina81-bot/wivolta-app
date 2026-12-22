"use strict";
// Regressão 2026-12-22: fatura Goldenergy luz+gás digitalizada (PDF imagem,
// sem texto) falhava no site público com tudo «não identificado». O texto
// abaixo é o OCR real (Tesseract por, render ~2200px + cinzento/contraste)
// das linhas relevantes, sem dados pessoais. Valores esperados lidos à mão:
// Goldenergy, 08/07/2023–07/08/2023, total 163,45 €, luz 5,75 kVA simples
// 307 kWh, gás escalão 3 com 622 kWh estimados. CPE/CUI mascarados: vazios.
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const sh = html.indexOf("function normCode(s){");
const eh = html.indexOf("function parseSimpleConsumptionRows(text){", sh);
const ep = html.indexOf("function mostrarCampos", eh);
assert.ok(sh >= 0 && eh > sh && ep > eh, "parser source available");
const ctx = vm.createContext({ console, Intl, Number, Math });
vm.runInContext(html.slice(sh, eh), ctx);
vm.runInContext(html.slice(eh, ep), ctx);

const ocr = [
  "o melhor Nº Comercial: 259 348 634",
  "da energia",
  "energy",
  "Ligue 800 100 072 utilizando a referência 123****",
  "Ou leia em leituras.goldenergy.pt",
  "Período de faturação 08/07/2023 a 07/08/2023",
  "Eletricidade Gás natural Débitos e Taxas e Pendentes",
  "44,80€ 80,29€ 38,36€",
  "CONSUMO MÉDIO MENSAL (kwh/mês)",
  "DADOS DO CONTRATO",
  "Energias Contratadas Gás Natural (Activo) + Eletricidade (Activo)",
  "Escalão 3 BP < (501 - 1000m3/ano) Potência Contratada: 5,75KVA/ Simples",
  "Detalhes da Fatura Início Fim Qtd. Unid. Preço(€) Valor(€) IVA(%)",
  "Termo Fixo 08/07/2023 07/08/2023 31DIA 0,1086 3,37 23",
  "Acesso às redes 08/07/2023 07/08/2023 31DIA 0,0656 2,03 6",
  "Consumo Gás Natural Escalão 3 BP < (501 - 1 000 m3/ano) estimado 08/07/2023 - 07/08/2023 622 KWH 0,1258 78,26 23",
  "Total de gás natural 80,29 €",
  "Potência Contratada 5,75 kVA 08/07/2023 07/08/2023 31DIA 0,5374 16,66 23",
  "Acesso às Redes Potência Contratada 5,75 kVA 08/07/2023 07/08/2023 31DIA 0,1495 4,63 23",
  "Consumo Eletricidade Vazio medido 08/07/2023 07/08/2023 66KWH 0,1511 9,97 23",
  "Desconto Tarifa Social -3,01 23",
  "Consumo Eletricidade Vazio medido 08/07/2023 07/08/2023 34KWH 0,1511 5,14 6",
  "Consumo Eletricidade Ponta medido 08/07/2023 07/08/2023 52KWH 0,1511 7,86 23",
  "Consumo Eletricidade Ponta medido 08/07/2023 07/08/2023 26KWH 0,1511 3,93 6",
  "Consumo Eletricidade Cheia medido 08/07/2023 07/08/2023 86KWH 0,1511 13,00 23",
  "Consumo Eletricidade Cheia medido 08/07/2023 07/08/2023 43KWH 0,1511 6,50 6",
  "Total de eletricidade 44,80 €",
  "Imposto Especial de Consumo Electricidade medido 08/07/2023 07/08/2023 307 KWH 0,001 0,31 23",
  "Total Gás Natural + Eletricidade 135,07€",
  "Total Faturado 163,45€",
  "Total do documento 163,45€"
].join("\n");

const d = ctx.parseFaturaText(ocr);
assert.equal(d.fornecedor, "Goldenergy", "fornecedor");
assert.equal(d.potencia, "5.75", "potência (não 3,75 do acesso às redes)");
assert.equal(d.tarifa, "simples", "tarifa");
assert.equal(d.periodo_inicio, "2023-07-08", "período início");
assert.equal(d.periodo_fim, "2023-08-07", "período fim");
assert.equal(d.total_fatura, "163.45", "total");
assert.equal(d.simples, "307", "consumo luz simples (66+34+52+26+86+43)");
assert.equal(d.gas, "622", "consumo gás estimado");
assert.equal(d.gas_escalao, 3, "escalão gás");
assert.equal(d.cpe, "", "CPE mascarado não é inventado");
assert.equal(d.cui, "", "CUI mascarado não é inventado");
assert.equal(d.preco_simples, 0.1511, "preço simples a partir de registos iguais");
assert.equal(d.preco_gas_kwh, 0.1258, "preço gás");
assert.equal(d.termo_fixo_dia, 0.5374, "termo potência €/dia (formato DIA)");
assert.equal(d.termo_fixo_gas_dia, 0.1086, "termo fixo gás €/dia (formato DIA)");

// OCR degradado real (ano colado ao consumo, unidade KV, potência $ ,75)
const degraded = [
  "leituras. goldenergy. Pt",
  "Período de faturação 08/07/2023 a 07/08/2023",
  "Escalão 3 BP < (501 - 1000m3/ano) Potência Contratada: $,75KVA/ Simples",
  "Consumo Gás Nateral Kncalho 3 BP < (50) - 1 000 m35/2n0) estimado 08/07/2025 - 07/08/2075 622 KV 01758 6.76",
  "Imposto Especial de Consumo Electricidade medido 08/07/2023 07/08/2023 307 KWH 0,001 0,31",
  "Total do documento 163,45€"
].join("\n");
const g = ctx.parseFaturaText(degraded);
assert.equal(g.fornecedor, "Goldenergy", "fornecedor OCR degradado");
assert.equal(g.potencia, "5.75", "potência OCR degradado");
assert.equal(g.gas, "622", "gás OCR degradado sem colar o ano");
assert.equal(g.gas_escalao, 3, "escalão OCR degradado");
assert.equal(g.total_fatura, "163.45", "total OCR degradado");

console.log("PASS — Goldenergy dual digitalizada: parser local lê campos essenciais.");
