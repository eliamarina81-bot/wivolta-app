"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8")+"<script>"+fs.readFileSync(path.join(root,"lib/app-main.js"),"utf8")+"</script>";
const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "fatura-sintetica-dual.txt"), "utf8");
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "fatura-sintetica-dual.golden.json"), "utf8"));
const pageMarker = /=== PÁGINA (\d+) — (ELETRICIDADE|GÁS NATURAL) ===/g;
const pages = [];
let match;
const markers = [...fixture.matchAll(pageMarker)];
for (let i = 0; i < markers.length; i++) {
  const start = markers[i].index + markers[i][0].length;
  const end = i + 1 < markers.length ? markers[i + 1].index : fixture.length;
  pages.push({ page: Number(markers[i][1]), section: markers[i][2], text: fixture.slice(start, end).trim() });
}

const context = vm.createContext({ console, Intl, Number, Math });
const helperStart = html.indexOf("function normCode(s){");
const helperEnd = html.indexOf("function parseSimpleConsumptionRows(text){", helperStart);
const parserEnd = html.indexOf("function mostrarCampos", helperEnd);
assert.ok(helperStart >= 0 && helperEnd > helperStart && parserEnd > helperEnd, "helpers e parser reais existem no index.html");
vm.runInContext(html.slice(helperStart, helperEnd), context);
vm.runInContext(html.slice(helperEnd, parserEnd), context);

test("fixture dual: as duas páginas são preservadas e a página de gás não é descartada", () => {
  assert.equal(pages.length, 2);
  assert.equal(pages[0].section, "ELETRICIDADE");
  assert.equal(pages[1].section, "GÁS NATURAL");
  const completeText = pages.map(p => p.text).join("\n\n[QUEBRA DE PÁGINA]\n\n");
  assert.ok(completeText.includes("Volume de gás: 12 m3"));
  assert.ok(completeText.includes("NOTA: esta página não indica consumo em kWh"));
  assert.ok(completeText.includes("[QUEBRA DE PÁGINA]"));
});

test("fixture dual: parser local separa eletricidade e gás sem converter m³", () => {
  const electricity = context.parseFaturaText(pages[0].text);
  const gas = context.extractNaturalGasDetails(pages[1].text);
  assert.equal(electricity.potencia, golden.eletricidade.potencia_kva);
  assert.equal(electricity.simples, golden.eletricidade.consumo_faturado_kwh);
  assert.equal(electricity.tarifa, golden.eletricidade.tipo_tarifa);
  assert.equal(gas.gas_m3, golden.gas.consumo_faturado_m3);
  assert.equal(gas.gas_kwh, golden.gas.consumo_kwh);
  assert.equal(gas.gas_pcs_kwh_m3, golden.gas.pcs_kwh_m3);
  assert.equal(gas.gas_escalao, golden.gas.escalao);
});

test("fixture dual: consumo elétrico e volume de gás não são somados nem duplicados", () => {
  const electricity = context.parseFaturaText(pages[0].text);
  const gas = context.extractNaturalGasDetails(pages[1].text);
  assert.equal(Number(electricity.simples), 187);
  assert.equal(gas.gas_m3, 12);
  assert.notEqual(Number(electricity.simples), Number(electricity.simples) + Number(gas.gas_m3));
  assert.equal(gas.gas_kwh, null, "sem PCS e kWh explícito, a conversão tem de ficar pendente");
});

test("pipeline real lê localmente primeiro; IA externa só com consentimento", () => {
  assert.match(html, /for\(let p=1;p<=pages;p\+\+\)/);
  assert.match(html, /pageTexts\[p-1\]=pageText/);
  assert.match(html,/id="ocr-openai-consent"/);
  assert.match(html,/window\.wivoltaNeedsAiReview=shouldOfferSecondaryOpenRouterReading\(localSummary\)/,"IA oferecida só quando leitura local falha");
});
