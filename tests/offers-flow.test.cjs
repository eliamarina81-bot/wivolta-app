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

test("dual EDP da Élia: ofertas de luz e gás do catálogo sem preços atuais", () => {
  const raw = { periodoInicio: "2021-10-16", periodoFim: "2021-11-15", potencia: "6.9",
    tarifa: "Tri-horário", simples: "144", ponta: "44", cheias: "62", vazio: "42",
    gas: "986", gasEscalao: "3", anualSimples: "889" };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  assert.equal(exposed.snapshot.eletricidade.ciclo, "tri-horario");
  assert.equal(exposed.snapshot.gas.consumoKwh, 986);
  exposed.snapshot.ivaIncluido = false;
  exposed.snapshot.tarifaAtual.ivaIncluido = false;
  const tariffs = engine.mapCatalogOffers(catalog, 6.9, "2026-12-12", exposed.snapshot.gas.escalao);
  const result = engine.compareConfirmedInvoice(exposed.snapshot, tariffs);
  assert.equal(result.status, "compared");
  const luz = result.results.filter(r => r.grupo === "electricidade");
  const gas = result.results.filter(r => r.grupo === "gas");
  assert.ok(luz.length >= 10, "ofertas de eletricidade mesmo sem preços atuais");
  assert.ok(gas.length >= 5, "ofertas de gás separadas");
  assert.ok(luz.every(r => r.dias === 31 && r.custoAtual === null && r.diferenca === null));
  assert.ok(luz[0].custos.total <= luz[luz.length - 1].custos.total, "ordenadas por custo");
  assert.ok(gas[0].custos.total <= gas[gas.length - 1].custos.total);
  assert.ok(result.results.some(r => (r.tarifa.etiquetas || []).length), "etiquetas simples do catálogo");
  assert.ok(result.results.every(r => r.tarifa.precosAtualizados === catalog.lastReviewed));
});

test("gás só em m³ converte para kWh aproximado e compara", () => {
  const raw = { periodoInicio: "2026-11-01", periodoFim: "2026-11-30", gasM3: "85", ivaIncluido: "Não" };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  assert.equal(exposed.snapshot.gas.consumoKwh, 988.55); // 85 x 11,63
  assert.equal(exposed.snapshot.gas.convertidoM3, true);
  assert.equal(exposed.snapshot.gas.conversaoAproximada, true);
  assert.ok(exposed.snapshot.gas.escalao >= 1 && exposed.snapshot.gas.escalao <= 4);
  const tariffs = engine.mapCatalogOffers(catalog, null, "2026-12-12", exposed.snapshot.gas.escalao);
  const result = engine.compareConfirmedInvoice(exposed.snapshot, tariffs);
  assert.equal(result.status, "compared");
  assert.ok(result.results.length >= 5 && result.results.every(r => r.grupo === "gas"));
  // PCS da fatura tem prioridade sobre o fator padrão
  assert.equal(engine.converterGasM3ParaKwh(18, 11.11).kwh, 199.98);
});

test("ideias espanholas: WhatsApp, frase de confiança e valores sem IVA", () => {
  assert.match(html, /id="wivolta-whatsapp-fatura" href="https:\/\/wa\.me\/351913629339\?text=/);
  assert.match(html, /Enviar fatura por WhatsApp/);
  assert.match(html, /Se já estiveres numa boa tarifa, dizemos-te para não mudares\. Sem registo, decisão sempre tua\./);
  assert.match(html, /valores sem IVA/);
  assert.doesNotMatch(html, /Não convertemos m³|não converte m³ automaticamente/);
});

test("assistente Wivolta guiado, sem custos nem dados para fora", () => {
  assert.match(html, /id="wivolta-assistente-botao"[^>]*>Precisas de ajuda\?</);
  assert.match(html, /Assistente Wivolta/);
  assert.match(html, /Falar com uma pessoa no WhatsApp/);
  assert.match(html, /wa\.me\/351913629339\?text=Ol%C3%A1%2C%20preciso%20de%20ajuda/);
  for (const q of ["É grátis?", "Obriga-me a mudar?", "Quanto tempo demora?", "Que fatura envio?", "Painéis solares?"])
    assert.ok(html.includes(q), q);
  assert.match(html, /aria-expanded/);
  assert.match(html, /Escape/);
});

test("EDP dual: CPE/CUI/NIF/titular extraídos mesmo sem etiqueta colada ao código", () => {
  const d = parseInvoice([
    "EDP Comercial", "Titular: Maria Exemplo Silva", "NIF: 503504564",
    "Dados da instalação PT0002000012345678AB e PT1002000012345678CD",
    "Contacto: maria.exemplo@email.pt Telemóvel 912345678",
    "Periodo: 16/10/2021 a 15/11/2021", "Potencia contratada: 6,90 kVA",
    "Eletricidade 144 kWh", "Gás natural 986 kWh", "TOTAL A PAGAR: 115,29 EUR"
  ].join("\n"));
  assert.equal(d.cpe, "PT0002000012345678AB");
  assert.equal(d.cui, "PT1002000012345678CD");
  assert.equal(d.nif, "503504564");
  assert.match(d.titular, /Maria Exemplo Silva/);
  assert.equal(d.email, "maria.exemplo@email.pt");
  assert.equal(d.telemovel, "912345678");
  assert.equal(String(d.gas_kwh), "986");
});

test("gás pré-preenchido da fatura, comparadores colapsados, sem lista de zeros", () => {
  assert.match(html, /<details id="comparar-sem-fatura">/);
  assert.match(html, /<details id="comparador-gas-details">/);
  assert.doesNotMatch(html, /Tarifas pendentes\/inativas/);
  assert.match(html, /preencherComparadorGasAPartirDaFatura\(\);preencherAdesaoAPartirDaFatura\(d\)/);
  assert.match(html, /m3El\.value=periodoM3!==null/);
  assert.match(html, /data-prefill-hint="wa-contract-cpe"[^>]*data-missing="Não encontrámos o CPE/);
  assert.match(html, /Os dados lidos da tua fatura já vêm preenchidos/);
  // estimativa: 986 kWh/31 dias -> anualizado e escalão estimado
  const annual = Math.round(986 * 365 / 31);
  assert.equal(annual, 11609);
  const m3 = annual / 11.63;
  assert.equal(m3 <= 220 ? 1 : m3 <= 500 ? 2 : m3 <= 1000 ? 3 : 4, 3);
  const tariffs = engine.mapCatalogOffers(catalog, 6.9, "2026-12-12", 3).filter(t => t.tipo === "gas");
  assert.ok(tariffs.length >= 10, "ofertas de gás do catálogo para escalão estimado");
});

test("assistente não tapa campos: pequeno, safe-area e esconde ao escrever", () => {
  assert.match(html, /#wivolta-assistente-botao\{[^}]*env\(safe-area-inset-bottom/);
  assert.match(html, /focusin[\s\S]{0,200}botao\.style\.visibility="hidden"/);
  assert.match(html, /body\{padding-bottom:64px\}/);
});

test("top 3 por secção com Ver mais/Ver menos e sem título duplicado", () => {
  assert.match(html, /const TOP=3/);
  assert.match(html, /data-grupo-extra/);
  assert.match(html, /Ver mais ofertas \(/);
  assert.match(html, /"Ver menos"/);
  assert.match(html, /data-gas-extra/);
  // título da secção existe uma vez; render já não repete <h3>As tuas ofertas</h3>
  assert.equal((html.match(/As tuas ofertas/g) || []).length, 1);
});

test("pré-publicação: comparador manual eletricidade acessível, top3 real, sem duplicados/formal", () => {
  // simulador (com Comparar sem fatura) visível em eletricidade/dual; só gás o esconde
  assert.match(html, /#simulador\{display:block!important\}/);
  assert.match(html, /body\.wivolta-gas-mode #simulador\{display:none!important\}/);
  assert.match(html, /<details id="comparar-sem-fatura"><summary[^>]*>Comparar sem fatura \(opcional\)/);
  // manual eletricidade usa catálogo local e limita a 3 visíveis + Ver mais
  assert.match(html, /data-of-extra hidden/);
  assert.match(html, /data-of-ver-mais/);
  const tariffs = engine.mapCatalogOffers(catalog, 3.45, "2026-12-12", null)
    .filter(t => t.tipo === "electricidade" && t.eletricidade.ciclo === "simples");
  assert.ok(tariffs.length > 3, "catálogo tem ofertas simples 3,45 kVA para top3+ver mais");
  // hidden ganha ao display:flex dos cartões (gás manual mostrava 16)
  assert.match(html, /\[hidden\]\{display:none!important\}/);
  assert.match(html, /data-gas-extra hidden/);
  // um só Limpar leitura, dentro da área de resultados (escondida até haver leitura)
  assert.equal((html.match(/Limpar leitura/g) || []).length, 1);
  assert.ok(html.indexOf('id="ocr-resultados"') < html.indexOf("Limpar leitura"));
  // aviso m³ só gás/dual, tratamento informal
  assert.match(html, /id="wivolta-m3-note" hidden/);
  assert.match(html, /m3Note\.hidden=mode==="electricidade"/);
  assert.doesNotMatch(html, /Confirme sempre|Indique o consumo|Pode completar/);
  assert.match(html, /Confirma sempre os valores/);
});


test("poupança grande por mês, por ordem decrescente, com selo Maior poupança", () => {
  const d = parseInvoice(FAKE_BI);
  assert.equal(d.termo_fixo_dia, 0.32, "extrai termo de potência €/dia");
  const raw = { potencia: d.potencia, tarifa: d.tarifa, fora: d.fora, vazio: d.vazio,
    periodoInicio: d.periodo_inicio, periodoFim: d.periodo_fim,
    precoFora: String(d.preco_fora_vazio), precoVazio: String(d.preco_vazio),
    termoEletricidade: String(d.termo_fixo_dia), custoAtualComponentes: d.custo_atual_componentes };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  exposed.snapshot.ivaIncluido = false; exposed.snapshot.tarifaAtual.ivaIncluido = false;
  const result = engine.compareConfirmedInvoice(exposed.snapshot,
    engine.mapCatalogOffers(catalog, 6.9, "2026-12-12"));
  const luz = result.results.filter(r => r.grupo === "electricidade");
  assert.ok(luz.length >= 3);
  // custo atual: 180x0,19 + 120x0,09 + 30x0,32 = 54,60 € sem IVA
  assert.equal(luz[0].custoAtual.total, 54.6);
  const poupancas = luz.map(r => r.poupancaMes);
  assert.deepEqual(poupancas, [...poupancas].sort((a, b) => b - a), "ordem decrescente de poupança");
  assert.equal(luz[0].maiorPoupanca, luz[0].compensa);
  assert.ok(luz.slice(1).every(r => !r.maiorPoupanca), "só a primeira tem selo");
  for (const r of luz) {
    assert.ok(Math.abs(r.poupancaAno - r.poupancaMes * 12) < 0.15, "anual coerente com mensal");
    assert.equal(r.compensa, r.diferenca > 0);
  }
  console.log("POUPANCA_BI_TOP3", luz.slice(0, 3).map(r =>
    `${r.tarifa.comercializador} ${r.tarifa.plano}: Poupas ${r.poupancaMes} €/mês (${r.poupancaAno} €/ano)`).join(" | "));
});

test("parser preços atuais: linhas comuns PT (Termo de Energia, Ativa Simples, gás)", () => {
  const endesa = parseInvoice([
    "Endesa", "Periodo: 01/11/2026 a 30/11/2026", "Potencia contratada: 6,90 kVA",
    "LUZ Fatura: FAC 1", "Termo de Energia (Real) 459 kWh 0,170402 €",
    "Termo de Energia (Estimado) 96 kWh 0,170402 €",
    "Termo Fixo 30 dias x 0,4000 €/dia",
    "GÁS Fatura: FAC 2", "Termo de Energia (Real) 771 kWh 0,059000 €",
    "Termo Fixo (Escalão 3) 30 dias x 0,2350 €/dia"
  ].join("\n"));
  assert.equal(endesa.preco_simples, 0.170402);
  assert.equal(endesa.preco_gas_kwh, 0.059);
  assert.equal(endesa.termo_fixo_dia, 0.4);
  assert.equal(endesa.termo_fixo_gas_dia, 0.235);
  const ativa = parseInvoice([
    "Periodo: 01/11/2026 a 30/11/2026", "Potencia contratada: 3,45 kVA",
    "Ativa Simples 752,00kWh X 0,220533 €/kWh",
    "Potência contratada 3,45 kVA 30 dias x 0,1800 €/dia"
  ].join("\n"));
  assert.equal(ativa.preco_simples, 0.220533);
  assert.equal(ativa.simples, "752");
  assert.equal(ativa.termo_fixo_dia, 0.18);
  const vazio = parseInvoice([
    "Periodo: 01/11/2026 a 30/11/2026", "Potencia contratada: 6,90 kVA",
    "Consumo Eletricidade Vazio medido 45KWH 0,1728 €",
    "Energia Simples 50 kWh 0,2023 €/kWh"
  ].join("\n"));
  assert.equal(vazio.preco_vazio, 0.1728);
});

test("dual fictícia: componentes estimam custo atual e poupança por grupo", () => {
  const d = parseInvoice([
    "Fatura dual eletricidade + gas - desconto 10%",
    "Periodo: 01/11/2026 a 30/11/2026 (30 dias)", "Potencia contratada: 4,60 kVA",
    "Ciclo horario: Simples",
    "Eletricidade: 200 kWh x 0,1700 EUR/kWh = 34,00 EUR",
    "Gas: 300 kWh x 0,0700 EUR/kWh = 21,00 EUR",
    "Desconto energia 10%: -5,50 EUR",
    "Termos fixos (eletricidade + gas): 30 dias = 9,90 EUR",
    "TOTAL A PAGAR: 73,06 EUR"
  ].join("\n"));
  assert.ok(d.custo_atual_componentes.eletricidade.total > 0);
  assert.ok(d.custo_atual_componentes.gas.total > 0);
  const soma = d.custo_atual_componentes.eletricidade.total + d.custo_atual_componentes.gas.total;
  assert.ok(Math.abs(soma - 59.4) < 0.02, "componentes somam o subtotal sem IVA: " + soma);
  const raw = { potencia: d.potencia, tarifa: d.tarifa, simples: d.simples, gas: d.gas, gasEscalao: "2",
    periodoInicio: d.periodo_inicio, periodoFim: d.periodo_fim,
    precoSimples: String(d.preco_simples), precoGas: String(d.preco_gas_kwh),
    custoAtualComponentes: d.custo_atual_componentes };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  exposed.snapshot.ivaIncluido = false; exposed.snapshot.tarifaAtual.ivaIncluido = false;
  const result = engine.compareConfirmedInvoice(exposed.snapshot,
    engine.mapCatalogOffers(catalog, 4.6, "2026-12-12", 2));
  for (const g of ["electricidade", "gas"]) {
    const rows = result.results.filter(r => r.grupo === g);
    if (!rows.length) continue;
    assert.ok(rows[0].custoAtual, g + " tem custo atual estimado");
    assert.ok(rows[0].poupancaMes !== null, g + " mostra poupança mensal");
  }
  console.log("POUPANCA_DUAL", result.results.slice(0, 4).map(r =>
    `${r.grupo} ${r.tarifa.comercializador} ${r.tarifa.plano}: ${r.poupancaMes} €/mês`).join(" | "));
});

test("nenhuma oferta compensa: frase de confiança, sem poupança inventada", () => {
  const raw = { periodoInicio: "2026-11-01", periodoFim: "2026-11-30", potencia: "3.45",
    tarifa: "Simples", simples: "180", precoSimples: "0.05", termoEletricidade: "0.05", ivaIncluido: "Não" };
  const exposed = engine.exposeConfirmedInvoiceSnapshot(raw, true);
  const result = engine.compareConfirmedInvoice(exposed.snapshot,
    engine.mapCatalogOffers(catalog, 3.45, "2026-12-12"));
  assert.ok(result.results.length);
  assert.ok(result.results.every(r => !r.compensa && !r.maiorPoupanca));
  assert.ok(result.warnings.some(w => /dizemos-te para não mudares/.test(w.message)));
});
