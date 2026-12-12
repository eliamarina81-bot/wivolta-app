"use strict";
// Regressão: «Ver ofertas de eletricidade» não fazia nada com a fatura
// fictícia bi-horário. Causas: período "Periodo: DD/MM/AAAA a DD/MM/AAAA"
// não reconhecido, aviso de erro escondido (hidden) e comparador dependente
// apenas da tabela Supabase ofertas_energia em vez do catálogo local.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const engine = require("../lib/real-tariff-comparison.cjs");
const catalog = require("../data/catalogo-ofertas.json");
const html = fs.readFileSync("index.html", "utf8");

function parseInvoice(text) {
  const inline = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).find(s => s.includes("function parseFaturaText("));
  const els = new Map();
  const ctx = {
    window: {},
    document: {
      addEventListener() {}, querySelectorAll: () => [],
      getElementById: id => {
        if (!els.has(id)) els.set(id, { id, value: "", textContent: "", style: {}, dataset: {}, classList: { add() {}, remove() {} }, addEventListener() {}, setAttribute() {} });
        return els.get(id);
      }
    },
    Intl, Number, Math, console
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("lib/invoice-reconciliation.js", "utf8"), ctx);
  ctx.window.WivoltaInvoiceReconciliation = ctx.WivoltaInvoiceReconciliation;
  vm.runInContext(inline, ctx);
  return ctx.parseFaturaText(text);
}

const FAKE_BI = [
  "Fatura de eletricidade - bi-horario",
  "Fornecedor: Energia Exemplo, S.A. (ficticio)",
  "Periodo: 01/11/2026 a 30/11/2026 (30 dias)",
  "Potencia contratada: 6,90 kVA",
  "Ciclo horario: Bi-horario diario",
  "Vazio: 120 kWh x 0,0900 EUR/kWh = 10,80 EUR",
  "Fora de vazio: 180 kWh x 0,1900 EUR/kWh = 34,20 EUR",
  "Termo de potencia: 30 dias x 0,3200 EUR/dia = 9,60 EUR",
  "TOTAL A PAGAR: 67,16 EUR"
].join("\n");

test("parser reconhece período genérico 'Periodo: DD/MM/AAAA a DD/MM/AAAA'", () => {
  const d = parseInvoice(FAKE_BI);
  assert.equal(d.periodo_inicio, "2026-11-01");
  assert.equal(d.periodo_fim, "2026-11-30");
  assert.equal(d.fora, "180");
  assert.equal(d.vazio, "120");
  assert.equal(d.potencia, "6.90");
});

test("fluxo fatura confirmada -> ofertas do catálogo ordenadas por custo", () => {
  const d = parseInvoice(FAKE_BI);
  const raw = {
    potencia: d.potencia, tarifa: d.tarifa, fora: d.fora, vazio: d.vazio,
    periodoInicio: d.periodo_inicio, periodoFim: d.periodo_fim,
    precoFora: String(d.preco_fora_vazio), precoVazio: String(d.preco_vazio)
  };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  assert.equal(exposed.status, "confirmed");
  exposed.snapshot.ivaIncluido = false;
  exposed.snapshot.tarifaAtual.ivaIncluido = false;
  const tariffs = engine.mapCatalogOffers(catalog, 6.9, "2026-12-12");
  assert.ok(tariffs.length >= 16, "catálogo mapeia ofertas residenciais prontas");
  const result = engine.compareConfirmedInvoice(exposed.snapshot, tariffs);
  assert.equal(result.status, "compared");
  assert.equal(result.days, 30);
  assert.ok(result.results.length >= 10, "ofertas bi-horário compatíveis");
  const totals = result.results.map(r => r.custos.total);
  assert.deepEqual(totals, [...totals].sort((a, b) => a - b), "ordenadas por custo estimado");
  assert.ok(result.results.every(r => r.tarifa.eletricidade.ciclo === "bi-horario"));
});

test("aviso do botão de ofertas nunca fica escondido e catálogo local é a fonte", () => {
  assert.match(html, /function mostrarHintComparacao\(texto\)\{[^}]*hint\.hidden=false/);
  const start = html.indexOf("function continuarParaComparacaoWivolta()");
  const flow = html.slice(start, html.indexOf("function transferirParaCalculadora", start));
  assert.doesNotMatch(flow, /hint\.textContent=/, "erros passam pelo helper visível");
  assert.match(html, /fetch\("\/data\/catalogo-ofertas\.json"/);
  assert.match(html, /engine\.mapCatalogOffers\(await resp\.json\(\)/);
});

test("uma só confirmação: botão Ver ofertas avança sem caixas (luz/gás/dual)", () => {
  // A caixa de confirmação está escondida; o botão é a única confirmação.
  assert.match(html, /<label hidden><input id="ocr-confirmar" type="checkbox">/);
  assert.match(html, /Ao carregares no botão, confirmas que os dados acima estão certos/);
  assert.doesNotMatch(html, /Confirma os dados de eletricidade apresentados|Confirma os dados do gás antes de comparar|precisam de confirmação antes de comparar/);
  // Simula o gate com bloqueios estruturais luz+gás e caixa por assinalar:
  // um clique em confirmarDadosUmaVez tem de desbloquear dual de uma vez.
  const inline = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .map(m => m[1]).find(s => s.includes("function parseFaturaText("));
  const els = new Map();
  const ctx = {
    window: { wivoltaInvoiceFileLoaded: true },
    document: {
      addEventListener() {}, querySelectorAll: () => [...els.values()],
      getElementById: id => {
        if (!els.has(id)) els.set(id, { id, value: "", textContent: "", checked: false, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, setAttribute() {}, scrollIntoView() {}, click() { this.clicked = true; }, dispatchEvent() {} });
        return els.get(id);
      }
    },
    Intl, Number, Math, console, Event: class {}
  };
  ctx.window.document = ctx.document;
  ctx.$ = id => ctx.document.getElementById(id);
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("lib/invoice-reconciliation.js", "utf8"), ctx);
  ctx.window.WivoltaInvoiceReconciliation = ctx.WivoltaInvoiceReconciliation;
  vm.runInContext(inline, ctx);
  ["ocr-confirmar","of-comparar","ocr-validacao","ocr-usar-autoswitch"].forEach(id=>ctx.document.getElementById(id));
  ctx.setupWivoltaConfirmationGate();
  ctx.window.wivoltaInvoiceStructuralBlockers = [
    { campo: "consumo_luz", scope: "electricidade", status: "pending" },
    { campo: "consumo_gas", scope: "gas", status: "pending" }
  ];
  ctx.window.wivoltaConfirmationGate.setHardBlockers(ctx.window.wivoltaInvoiceStructuralBlockers);
  assert.equal(ctx.window.wivoltaConfirmationGate.canProceedToCompare("dual"), false, "antes do clique está bloqueado");
  assert.equal(els.get("ocr-confirmar").checked, false, "caixa não assinalada pelo utilizador");
  assert.equal(ctx.confirmarDadosUmaVez(), true, "um clique confirma tudo");
  assert.equal(ctx.window.wivoltaConfirmationGate.canProceedToCompare("electricidade"), true);
  assert.equal(ctx.window.wivoltaConfirmationGate.canProceedToCompare("gas"), true);
  assert.equal(ctx.window.wivoltaConfirmationGate.canProceedToCompare("dual"), true);
});
