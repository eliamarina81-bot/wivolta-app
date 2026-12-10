const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync(require("node:path").join(__dirname, "..", "index.html"), "utf8");
const fixtureFile = JSON.parse(fs.readFileSync(require("node:path").join(__dirname, "fixtures", "invoice-reader-fixtures.json"), "utf8"));
const fixtures = Object.fromEntries(fixtureFile.fixtures.map(item => [item.id, item]));

const context = vm.createContext({ console });

// Carrega os extratores reais de identificação, titular e morada do próprio index.html.
const helperStart = html.indexOf("function normCode(s){");
const helperEnd = html.indexOf("function parseSimpleConsumptionRows(text){", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "Helpers de fatura encontrados");
vm.runInContext(html.slice(helperStart, helperEnd), context);


const simpleParserStart = html.indexOf("function parseSimpleConsumptionRows(text){");
const meterParserStart = html.indexOf("function parseMeterReadingTable(text){");
const parserStart = simpleParserStart >= 0 ? simpleParserStart : (meterParserStart >= 0 ? meterParserStart : html.indexOf("function parseHourlyConsumptionTable(text){"));
const parserEnd = html.indexOf("function mostrarCampos", parserStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart, "Parser de faturas encontrado no index.html");
vm.runInContext(html.slice(parserStart, parserEnd), context);

test("Galp real: soma apenas energia simples da comercialização, mesmo com quebras de linha", () => {
  const f = fixtures["galp-simple-commercial-public-structure"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.fornecedor, "Galp");
  assert.equal(result.titular, "Cliente Exemplo");
  assert.equal(result.morada, "Rua Exemplo 56 2305-625 Sabacheira");
  assert.equal(result.simples, "371");
  assert.equal(result.fora, "");
  assert.equal(result.vazio, "");
  const structured = context.extractStructuredConsumptions(f.text);
  assert.equal(structured.totalKwh, 371);
  assert.equal(structured.ciclo, "simples");
  assert.equal(structured.canCompare, false);
  assert.equal(structured.needsManualConfirmation, false);
});

test("Galp: lê a secção Comercialização quando os kWh aparecem na linha seguinte e ignora repetições posteriores", () => {
  const text = [
    "Galp",
    "Comercialização",
    "Energia Simples (medida)",
    "200 kWh 0,10330000 €/kWh",
    "Energia Simples (medida)",
    "171 kWh 0,10330000 €/kWh",
    "Tarifas de Acesso",
    "Energia Simples (medida) 200 kWh",
    "Energia Simples (medida) 171 kWh",
    "Taxas e Impostos",
    "ISPE 371 kWh"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "Galp");
  assert.equal(result.simples, "371");
});
test("Motor comum: exclui acesso às redes e impostos sem depender do fornecedor", () => {
  const text = "Comercialização\nEnergia Simples (medida) 200 kWh\nEnergia Simples (medida) 171 kWh\nAcesso às Redes\nEnergia Simples (medida) 200 kWh\nEnergia Simples (medida) 171 kWh\nImpostos e Taxas\nISPE 371 kWh";
  const result = context.extractStructuredConsumptions(text);
  assert.equal(result.totalKwh, 371);
  assert.equal(result.ciclo, "simples");
});

test("Motor comum: não inventa consumo quando há valores simples ambíguos", () => {
  const text = "Energia simples 200 kWh\nEnergia simples 171 kWh";
  const result = context.extractStructuredConsumptions(text);
  assert.equal(result.totalKwh, null);
  assert.ok(result.needsManualConfirmation);
});

test("EDP público: separa os três períodos sem criar consumo simples", () => {
  const f = fixtures["edp-tri-publico-2025"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "tri-horário");
  assert.equal(result.vazio, f.expected.vazio);
  assert.equal(result.ponta, f.expected.ponta);
  assert.equal(result.cheias, f.expected.cheias);
  assert.equal(result.simples, "");
});

test("Iberdrola público: soma subperíodos explicitamente simples", () => {
  const f = fixtures["iberdrola-simple-public-2025"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "simples");
  assert.equal(result.simples, f.expected.simples);
  assert.equal(result.fora, "");
  assert.equal(result.vazio, "");
});

test("Goldenergy público: extrai leituras tri-horárias e ignora parcelas faturadas", () => {
  const f = fixtures["goldenergy-tri-publico-2025"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "tri-horário");
  assert.equal(result.vazio, f.expected.vazio);
  assert.equal(result.ponta, f.expected.ponta);
  assert.equal(result.cheias, f.expected.cheias);
  assert.equal(result.simples, "");
});


test("Goldenergy: não infere ciclo horário a partir de palavras dispersas na fatura", () => {
  const text = [
    "Goldenergy",
    "Potência contratada 4,6 kVA",
    "Tarifa simples",
    "Histórico de consumo",
    "Ponta 2 kWh",
    "Cheias 4 kWh",
    "Vazio 9 kWh"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.tarifa, "simples");
  assert.equal(result.simples, "");
});

test("Goldenergy: reconhece tri-horário quando os três períodos aparecem juntos na tabela", () => {
  const text = [
    "Goldenergy",
    "Potência contratada 4,6 kVA",
    "Períodos horários",
    "Ponta",
    "Cheias",
    "Vazio"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.tarifa, "tri-horário");
});

test("Goldenergy: conflito entre tarifa declarada simples e leituras por período exige confirmação", () => {
  const text = [
    "Goldenergy",
    "Potência: 4,6 kVA/Simples",
    "Vazio 28/01/2025 273 Real 01/02/2025 275 Real 2",
    "Ponta 28/01/2025 259 Real 01/02/2025 263 Real 4",
    "Cheia 28/01/2025 613 Real 01/02/2025 622 Real 9",
    "Vazio 01/02/2025 275 Real 28/02/2025 313 Estimado 38",
    "Ponta 01/02/2025 263 Real 28/02/2025 302 Estimado 39",
    "Cheia 01/02/2025 622 Real 28/02/2025 705 Estimado 83",
    "Consumo Eletricidade Vazio medido 2 kWh",
    "Consumo Eletricidade Ponta medido 4 kWh",
    "Consumo Eletricidade Cheia medido 9 kWh",
    "Consumo Eletricidade Vazio estimado 38 kWh",
    "Consumo Eletricidade Ponta estimado 39 kWh",
    "Consumo Eletricidade Cheia estimado 83 kWh"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.tarifa, "simples/por confirmar");
  assert.equal(result.simples, "");
  assert.equal(result.vazio, "");
  assert.ok(result.warnings.some(w => /diverge dos períodos detetados/.test(w)));
  assert.ok(result.warnings.some(w => /estimados/.test(w)));
});


test("Goldenergy oficial: agrega gás medido e estimado sem duplicar impostos e mantém conflito de ciclo por confirmar", () => {
  const text = [
    "Goldenergy",
    "Potência 4,6 kVA/Simples",
    "Vazio 28/01/2025 273 Real 01/02/2025 275 Real 2",
    "Ponta 28/01/2025 259 Real 01/02/2025 263 Real 4",
    "Cheia 28/01/2025 613 Real 01/02/2025 622 Real 9",
    "Consumo Gás Natural Escalão 1 BP medido 34 KWH",
    "Consumo Gás Natural Escalão 1 BP estimado 101 KWH",
    "Imposto Especial de Consumo GN medido 34 KWH",
    "Imposto Especial de Consumo GN estimado 101 KWH"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "Goldenergy");
  assert.equal(result.potencia, "4.6");
  assert.equal(result.tarifa, "simples/por confirmar");
  assert.equal(result.simples, "");
  assert.equal(result.vazio, "");
  assert.equal(result.ponta, "");
  assert.equal(result.cheias, "");
  assert.equal(result.gas, "135");
  assert.ok(result.warnings.some(w => /diverge dos períodos detetados/.test(w)));
});

test("Gás: soma medido e estimado uma única vez e ignora a repetição fiscal", () => {
  const text = [
    "Gás Natural",
    "Consumo Gás Natural Escalão 1 BP medido 34 KWH",
    "Consumo Gás Natural Escalão 1 BP estimado 101 KWH",
    "Imposto Especial de Consumo GN medido 34 KWH",
    "Imposto Especial de Consumo GN estimado 101 KWH"
  ].join("\n");
  const result = context.extractNaturalGasDetails(text);
  assert.equal(result.gas_kwh, 135);
  assert.equal(result.gas_escalao, 1);
});
test("Gás: não converte m³ em kWh sem PCS explícito", () => {
  const result = context.extractNaturalGasDetails("Gás Natural\nVolume de gás 18 m3");
  assert.equal(result.gas_m3, 18);
  assert.equal(result.gas_pcs_kwh_m3, null);
  assert.equal(result.gas_kwh, null);
});
test("Endesa BTE público: reconhece períodos mas não adivinha consumos", () => {
  const f = fixtures["endesa-bte-public-ambiguous"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "tri-horário");
  assert.equal(result.ponta, "");
  assert.equal(result.cheias, "");
  assert.equal(result.vazio, "");
});

test("Bi-horário: identifica fora de vazio e vazio", () => {
  const f = fixtures["synthetic-bi-hourly"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "bi-horário");
  assert.equal(result.fora, f.expected.fora);
  assert.equal(result.vazio, f.expected.vazio);
});

test("Simples: lê consumo normal estimado quando não há tabela horária", () => {
  const f = fixtures["synthetic-simple"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.simples, f.expected.simples);
  assert.equal(result.tarifa, "simples");
});

test("Tabela tri-horária ambígua: não escolhe números à sorte", () => {
  const f = fixtures["synthetic-tri-ambiguous"];
  assert.equal(context.parseHourlyConsumptionTable(f.text), null);
});

test("PDF.js: recompõe texto pela posição x/y e mantém a ordem das colunas", async () => {
  const start = html.indexOf("function extrairTextoPdf(page){");
  const end = html.indexOf("async function processarFatura", start);
  assert.ok(start >= 0 && end > start, "Função extrairTextoPdf encontrada");
  vm.runInContext(html.slice(start, end), context);
  const items = [
    { str: "Total de consumos", width: 80, height: 10, transform: [1,0,0,10,10,100] },
    { str: "kWh", width: 18, height: 10, transform: [1,0,0,10,95,100] },
    { str: "56", width: 12, height: 10, transform: [1,0,0,10,120,100] },
    { str: "24", width: 12, height: 10, transform: [1,0,0,10,145,100] },
    { str: "60", width: 12, height: 10, transform: [1,0,0,10,170,100] },
    { str: "Data", width: 20, height: 10, transform: [1,0,0,10,10,80] }
  ];
  const output = await context.extrairTextoPdf({ getTextContent: async () => ({ items }) });
  assert.match(output, /Total de consumos kWh 56 24 60/);
  assert.match(output, /Data/);
  assert.ok(output.indexOf("Total de consumos") < output.indexOf("Data"));
});

test("Inicialização do leitor: não chama integrações Gemini nem funções inexistentes", () => {
  assert.ok(html.includes("function setupWivoltaConfirmationGate("));
  assert.match(html,/DOMContentLoaded["\']\s*,\s*\(\)\s*=>\s*\{\s*setupWivoltaConfirmationGate\(\);\s*verificarDisponibilidadeIA\(\);/);
  assert.ok(!html.includes("setupWivoltaGeminiPanel("));
  assert.ok(!html.includes("initOptionalGeminiUi({localSummary:window.wivoltaLocalInvoiceSummary"));
});

test("Comparador: exclui campanhas sem validade, fonte ou preço-base sem desconto", () => {
  assert.ok(!html.includes('.eq("desconto_percentagem",0)'));
  assert.ok(html.includes("descontoPercentagem>0"));
  assert.ok(html.includes("WivoltaSupabaseOfferAdapter.separateOffers"));
  assert.ok(html.includes("pendingReasons"));
});


test("Gate de comparação: exige confirmação manual mas não bloqueia por Tarifa Social ou fidelização", () => {
  const gateStart = html.indexOf("function createWivoltaConfirmationGate(");
  const gateEnd = html.indexOf("let wivoltaConfirmationGate=null;", gateStart);
  assert.ok(gateStart >= 0 && gateEnd > gateStart, "Gate de confirmação encontrado");
  const values = {
    "ocr-fornecedor": "Goldenergy",
    "ocr-tarifa-social": "",
    "ocr-fidelizacao": "",
    "ocr-confirmar": ""
  };
  const checkbox = { checked: false };
  const button = { disabled: false, setAttribute() {} };
  const status = { textContent: "" };
  const gateContext = vm.createContext({
    window: {},
    $: id => values[id] === undefined ? { value: "" } : { value: values[id] }
  });
  vm.runInContext(html.slice(gateStart, gateEnd), gateContext);
  const gate = gateContext.createWivoltaConfirmationGate({
    confirmCheckboxEl: checkbox,
    compareButtonEl: button,
    statusEl: status
  });
  assert.equal(gate.isComparisonAllowed(), false);
  assert.equal(gate.canProceedToCompare(), false);

  values["ocr-tarifa-social"] = "confirmada-nao";
  values["ocr-fidelizacao"] = "confirmada-nao";
  checkbox.checked = true;
  assert.equal(gate.confirmManually(), true);
  assert.equal(gate.isComparisonAllowed(), true);
  assert.equal(gate.canProceedToCompare(), true);

  values["ocr-tarifa-social"] = "sim";
  values["ocr-fidelizacao"] = "sim";
  checkbox.checked = true;
  assert.equal(gate.confirmManually(), true);
  assert.equal(gate.isComparisonAllowed(), true);
  assert.equal(gate.canProceedToCompare(), true);
});


test("Goldenergy oficial: deteta Tarifa Social sem presumir ausência de fidelização", () => {
  const start = html.indexOf("function detectarCondicoesContrato(text){");
  const end = html.indexOf("function mostrarCampos", start);
  assert.ok(start >= 0 && end > start, "Detetor de condições encontrado");
  const detectorContext = vm.createContext({});
  vm.runInContext(html.slice(start, end), detectorContext);
  const detected = detectorContext.detectarCondicoesContrato([
    "Encargo Tarifa Social (DL 104/2023, 17/11) medido",
    "Encargo Tarifa Social (DL 104/2023, 17/11) estimado"
  ].join("\n"));
  assert.equal(detected.tarifaSocial, true);
  assert.equal(detected.fidelizacao, false);
  const unknown = detectorContext.detectarCondicoesContrato("Condições específicas do serviço");
  assert.equal(unknown.tarifaSocial, false);
  assert.equal(unknown.fidelizacao, false);
});


test("Isolamento entre faturas: limpa imagens, texto, campos e autorização OpenAI", () => {
  const start = html.indexOf("function resetInvoiceSession(){");
  const end = html.indexOf("async function processarFatura", start);
  assert.ok(start >= 0 && end > start, "Reset de sessão de fatura encontrado");
  const values = new Map();
  const ids = [
    "ocr-fornecedor","ocr-titular","ocr-morada","ocr-nif","ocr-cpe","ocr-cui",
    "ocr-potencia","ocr-tarifa","ocr-simples","ocr-fora","ocr-vazio","ocr-cheias",
    "ocr-ponta","ocr-gas","ocr-periodo-inicio","ocr-periodo-fim","ocr-total-fatura","ocr-preco-simples","ocr-preco-fora","ocr-preco-vazio","ocr-preco-cheias","ocr-preco-ponta","ocr-preco-gas","ocr-termo-eletricidade","ocr-termo-gas","ocr-iva-incluido","ocr-fim-desconto","ocr-fim-fidelizacao","ocr-fidelizacao-condicoes","ocr-anual-simples","ocr-anual-fora","ocr-anual-vazio","ocr-anual-cheias","ocr-anual-ponta","ocr-anual-gas","ocr-texto","ocr-tarifa-social","ocr-fidelizacao",
    "ocr-confirmar","ocr-openai-consent","ocr-openai-consent-record","ocr-openai-status",
    "ocr-openai-button","ocr-resultados","ocr-validacao"
  ];
  for (const id of ids) values.set(id, {
    value: "DADO_ANTERIOR",
    checked: true,
    textContent: "Estado anterior",
    disabled: true,
    classList: { add(name) { this.added = name; } }
  });
  const resetContext = vm.createContext({
    window: { wivoltaOcrImages: ["imagem-antiga"], wivoltaOcrText: "texto antigo" },
    $: id => values.get(id) || null
  });
  vm.runInContext(html.slice(start, end), resetContext);
  resetContext.resetInvoiceSession();
  assert.deepEqual(Array.from(resetContext.window.wivoltaOcrImages), []);
  assert.equal(resetContext.window.wivoltaOcrText, "");
  for (const id of ["ocr-fornecedor","ocr-titular","ocr-morada","ocr-nif","ocr-cpe","ocr-cui",
    "ocr-potencia","ocr-tarifa","ocr-simples","ocr-fora","ocr-vazio","ocr-cheias",
    "ocr-ponta","ocr-gas","ocr-periodo-inicio","ocr-periodo-fim","ocr-total-fatura","ocr-preco-simples","ocr-preco-fora","ocr-preco-vazio","ocr-preco-cheias","ocr-preco-ponta","ocr-preco-gas","ocr-termo-eletricidade","ocr-termo-gas","ocr-iva-incluido","ocr-fim-desconto","ocr-fim-fidelizacao","ocr-fidelizacao-condicoes","ocr-anual-simples","ocr-anual-fora","ocr-anual-vazio","ocr-anual-cheias","ocr-anual-ponta","ocr-anual-gas","ocr-texto"]) assert.equal(values.get(id).value, "");
  assert.equal(values.get("ocr-tarifa-social").value, "");
  assert.equal(values.get("ocr-fidelizacao").value, "");
  assert.equal(values.get("ocr-confirmar").checked, false);
  assert.equal(values.get("ocr-openai-consent").checked, false);
  assert.match(values.get("ocr-openai-consent-record").textContent, /nova autorização para cada fatura/);
  assert.equal(values.get("ocr-openai-button").disabled, true, "mantém a IA bloqueada até nova autorização para a fatura seguinte");
  assert.equal(values.get("ocr-resultados").classList.added, "hidden");
});

test("Nova fatura e Limpar leitura chamam o reset integral da sessão", () => {
  assert.match(html, /async function processarFatura\(event\)\{[\s\S]*?resetInvoiceSession\(\);/);
  assert.match(html, /function limparLeitura\(\)\{\s*resetInvoiceSession\(\);/);
});


test("Leitura assíncrona antiga não pode substituir uma fatura mais recente", () => {
  assert.match(html, /window\.wivoltaInvoiceSessionId=window\.crypto\?\.randomUUID\?window\.crypto\.randomUUID\(\):\(/);
  assert.match(html, /const sessionId=window\.wivoltaInvoiceSessionId/);
  assert.match(html, /if\(sessionId!==window\.wivoltaInvoiceSessionId\)return/);
  assert.match(html, /catch\(e\)\{[\s\S]*?if\(sessionId!==window\.wivoltaInvoiceSessionId\)return/);
  assert.match(html, /finally\{\s*if\(worker\)\{try\{await withInvoiceTimeout\(worker\.terminate\(\),5000/);
});


test("Matriz completa de fixtures: todas as transcrições são processadas sem exceções", () => {
  for (const fixture of fixtureFile.fixtures) {
    assert.doesNotThrow(() => context.parseFaturaText(fixture.text), fixture.id);
    const result = context.parseFaturaText(fixture.text);
    if (fixture.supplier && fixture.supplier !== "Exemplo fictício" && fixture.text.toLowerCase().includes(fixture.supplier.toLowerCase())) {
      assert.equal(result.fornecedor.toLowerCase(), fixture.supplier.toLowerCase(), fixture.id + ": fornecedor");
    }
    if (fixture.expected) {
      for (const [field, expected] of Object.entries(fixture.expected)) {
        if (expected !== "") assert.equal(result[field], expected, fixture.id + ": " + field);
        else if (["simples","fora","vazio","cheias","ponta"].includes(field)) {
          assert.equal(result[field], "", fixture.id + ": não inventar " + field);
        }
      }
    }
  }
});

test("Goldenergy: leitura oficial não soma leituras do contador com consumos faturados", () => {
  const f = fixtures["goldenergy-tri-publico-2025"];
  const result = context.parseFaturaText(f.text);
  assert.deepEqual(
    [result.vazio, result.ponta, result.cheias, result.simples],
    ["102", "9", "90", ""]
  );
  assert.equal(result.tarifa, "tri-horário");
});


test("MEO PDF real anonimizado: soma linhas de eletricidade simples e não confunde redes, IVA ou histórico", () => {
  const text = [
    "MEO Energia",
    "Período de faturação: 16/11/2022 a 15/12/2022",
    "Potência: 3,45 kVA",
    "Consumo em Simples 24 kWh 0,1408 €/kWh",
    "Consumo em Simples 100 kWh 0,1408 €/kWh",
    "Consumo em Simples - Redes 24 kWh 0,0904 €/kWh",
    "Consumo em Simples - Redes 100 kWh 0,0904 €/kWh",
    "Imposto Especial de Consumo Eletricidade 124 kWh",
    "TOTAL A PAGAR 34,40 €",
    "O seu consumo médio é de 123,92 kWh/mês"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.potencia, "3.45");
  assert.equal(result.tarifa, "simples");
  assert.equal(result.simples, "124");
  assert.equal(result.total_fatura, "34.40");
});

test("Ibelectra PDF real anonimizado: mantém os 23 kWh faturados e exclui linhas de acesso às redes", () => {
  const text = [
    "Ibelectra",
    "Período de Faturação: 27/07/2026 a 29/07/2026",
    "Tarifa Social Solução Conforto DD+FE Simples",
    "Potência contratada 6,9 kVA",
    "Energia Ativa Simples medido [0 - 20] 20 kWh 0,0927€",
    "Energia Ativa Simples medido [>20] 3 kWh 0,0927€",
    "Energia Ativa Simples (Acesso às Redes) medido [0 - 20] 20 kWh 0,0607€",
    "Energia Ativa Simples (Acesso às Redes) medido [>20] 3 kWh 0,0607€",
    "Desc. Tar. Social Energia Simples medido [0 - 20] 20 kWh -0,0468€",
    "Desc. Tar. Social Energia Simples medido [>20] 3 kWh -0,0468€",
    "Total Faturado 3,30€",
    "Consumo Médio Diário (26 Dias): 13,31 kWh"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.potencia, "6.9");
  assert.equal(result.tarifa, "simples");
  assert.equal(result.simples, "23");
  assert.equal(result.total_fatura, "3.30");
});

test("Galp PDF real anonimizado: usa 371 kWh da Comercialização e ignora 280 kWh/mês do histórico", () => {
  const text = [
    "Galp",
    "Período de Faturação: 22 SET 2026 a 21 OUT 2026",
    "Eletricidade CPE [REMOVIDO] Tarifa 6.9 kVA Social Simples Sem Ciclo",
    "Comercialização",
    "Potência Contratada 6,9kVA 0,25330000 €/dia",
    "Energia Simples (medida) 200 kWh 0,10330000 €/kWh",
    "Energia Simples (medida) 171 kWh 0,10330000 €/kWh",
    "Tarifas de Acesso",
    "Energia Simples (medida) 200 kWh 0,01390000 €/kWh",
    "Energia Simples (medida) 171 kWh 0,01390000 €/kWh",
    "Taxas e Impostos",
    "ISPE 371 kWh 0,00000000 €/kWh",
    "TOTAL 64,09€",
    "O Consumo médio de eletricidade é de 280 kWh/mês",
    "Informações de preço Energia Simples: 0,11720000 €/kWh"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "Galp");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.simples, "371");
  assert.equal(result.fora, "");
  assert.equal(result.vazio, "");
});

test("Ligação OpenAI → AutoSwitch: só transfere consumos anuais explícitos e preços sem IVA", () => {
  const start = html.indexOf("function usarDadosConfirmadosNoAutoSwitch()");
  const end = html.indexOf("function setupWivoltaConfirmationGate()", start);
  assert.ok(start >= 0 && end > start, "Ponte de dados para AutoSwitch encontrada");
  const bridge = html.slice(start, end);
  for (const pair of [
    'set("ocr-fornecedor","as-provider")',
    'set("ocr-preco-simples","as-price")',
    'set("ocr-preco-fora","as-price-out")',
    'set("ocr-preco-vazio","as-price-empty")',
    'set("ocr-preco-cheias","as-price-full")',
    'set("ocr-preco-ponta","as-price-peak")',
    'set("ocr-preco-gas","as-gas-price")',
    'set("ocr-termo-eletricidade","as-term")',
    'set("ocr-termo-gas","as-gas-term")',
    'set("ocr-anual-simples","as-simple")',
    'set("ocr-anual-gas","as-gas")'
  ]) assert.ok(bridge.includes(pair), "Mapeamento em falta: " + pair);
  assert.match(bridge, /if\(pricesWithoutVat\)/);
  assert.match(bridge, /Consumos deste período não foram tratados como anuais/);
  assert.match(bridge, /isInvoiceConfirmed\(\)/);
});


test("Contrato Ibelectra: 'Sem Fidelização' não é classificado como fidelização ativa", () => {
  const start = html.indexOf("function detectarCondicoesContrato(text){");
  const end = html.indexOf("function mostrarCampos", start);
  assert.ok(start >= 0 && end > start, "Detetor de condições encontrado");
  const detectorContext = vm.createContext({});
  vm.runInContext(html.slice(start, end), detectorContext);
  const detected = detectorContext.detectarCondicoesContrato([
    "Tarifa Social",
    "Per. Fidelização",
    "Sem Fidelização"
  ].join(" "));
  assert.equal(detected.tarifaSocial, true);
  assert.equal(detected.fidelizacao, false);
  assert.equal(detectorContext.detectarCondicoesContrato("Fidelização por 12 meses").fidelizacao, true);
});


test("Galp fotografada: OCR que lê 171 como 11 não aceita 211 kWh e pede segunda via IA", () => {
  const imageOcrText = [
    "Galp",
    "Eletricidade CPE [REMOVIDO] Tarifa 6.9 kVA Social Simples Sem Ciclo",
    "Comercialização",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 200 kWh 0,1033000 €/kWh",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 11 kWh 0,1033000 €/kWh",
    "Tarifas de Acesso",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 200 kWh 0,0139000 €/kWh",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) kWh 0,0139000 €/kWh",
    "Taxas e Impostos",
    "ISPE 371 kWh 0,00000000 €/kWh"
  ].join("\n");
  const result = context.parseFaturaText(imageOcrText);
  assert.equal(result.fornecedor, "Galp");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.simples, "", "não deve aceitar a soma OCR errada 200 + 11 = 211 kWh");
  assert.ok(result.warnings.some(w => /Comercialização/.test(w) && /ISPE/.test(w)), JSON.stringify({warnings:result.warnings,commercial:context.extractCommercializationSimpleTotal(imageOcrText),ispe:context.extractGalpIspeTotal(imageOcrText),simple:result.simples,tariff:result.tarifa}));
  const aiStart = html.indexOf("function getWivoltaLocalSummary");
  const aiEnd = html.indexOf("function createWivoltaConfirmationGate", aiStart);
  assert.ok(aiStart >= 0 && aiEnd > aiStart, "regras de fallback IA encontradas");
  vm.runInContext(html.slice(aiStart, aiEnd), context);
  assert.equal(context.shouldOfferSecondaryOpenRouterReading(context.getWivoltaLocalSummary(result)), true);
});
test("Ligação OpenAI → AutoSwitch: só transfere consumos anuais explícitos e preços sem IVA", () => {
  const start = html.indexOf("function usarDadosConfirmadosNoAutoSwitch()");
  const end = html.indexOf("function setupWivoltaConfirmationGate()", start);
  assert.ok(start >= 0 && end > start, "Ponte de dados para AutoSwitch encontrada");
  const bridge = html.slice(start, end);
  for (const pair of [
    'set("ocr-fornecedor","as-provider")',
    'set("ocr-preco-simples","as-price")',
    'set("ocr-preco-fora","as-price-out")',
    'set("ocr-preco-vazio","as-price-empty")',
    'set("ocr-preco-cheias","as-price-full")',
    'set("ocr-preco-ponta","as-price-peak")',
    'set("ocr-preco-gas","as-gas-price")',
    'set("ocr-termo-eletricidade","as-term")',
    'set("ocr-termo-gas","as-gas-term")',
    'set("ocr-anual-simples","as-simple")',
    'set("ocr-anual-gas","as-gas")'
  ]) assert.ok(bridge.includes(pair), "Mapeamento em falta: " + pair);
  assert.match(bridge, /if\(pricesWithoutVat\)/);
  assert.match(bridge, /Consumos deste período não foram tratados como anuais/);
  assert.match(bridge, /isInvoiceConfirmed\(\)/);
});


test("Contrato Ibelectra: 'Sem Fidelização' não é classificado como fidelização ativa", () => {
  const start = html.indexOf("function detectarCondicoesContrato(text){");
  const end = html.indexOf("function mostrarCampos", start);
  assert.ok(start >= 0 && end > start, "Detetor de condições encontrado");
  const detectorContext = vm.createContext({});
  vm.runInContext(html.slice(start, end), detectorContext);
  const detected = detectorContext.detectarCondicoesContrato([
    "Tarifa Social",
    "Per. Fidelização",
    "Sem Fidelização"
  ].join(" "));
  assert.equal(detected.tarifaSocial, true);
  assert.equal(detected.fidelizacao, false);
  assert.equal(detectorContext.detectarCondicoesContrato("Fidelização por 12 meses").fidelizacao, true);
});


test("Galp fotografada: OCR que lê 171 como 11 não aceita 211 kWh e pede segunda via IA", () => {
  const imageOcrText = [
    "Galp",
    "Eletricidade CPE [REMOVIDO] Tarifa 6.9 kVA Social Simples Sem Ciclo",
    "Comercialização",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 200 kWh 0,1033000 €/kWh",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 11 kWh 0,1033000 €/kWh",
    "Tarifas de Acesso",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) 200 kWh 0,0139000 €/kWh",
    "22/09/2026 - 21/10/2026 Energia Simples (medida) kWh 0,0139000 €/kWh",
    "Taxas e Impostos",
    "ISPE 371 kWh 0,00000000 €/kWh"
  ].join("\n");
  const result = context.parseFaturaText(imageOcrText);
  assert.equal(result.fornecedor, "Galp");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.simples, "", "não deve aceitar a soma OCR errada 200 + 11 = 211 kWh");
  assert.ok(result.warnings.some(w => /Comercialização/.test(w) && /ISPE/.test(w)), JSON.stringify({warnings:result.warnings,commercial:context.extractCommercializationSimpleTotal(imageOcrText),ispe:context.extractGalpIspeTotal(imageOcrText),simple:result.simples,tariff:result.tarifa}));
  const aiStart = html.indexOf("function getWivoltaLocalSummary");
  const aiEnd = html.indexOf("function createWivoltaConfirmationGate", aiStart);
  assert.ok(aiStart >= 0 && aiEnd > aiStart, "regras de fallback IA encontradas");
  vm.runInContext(html.slice(aiStart, aiEnd), context);
  assert.equal(context.shouldOfferSecondaryOpenRouterReading(context.getWivoltaLocalSummary(result)), true);
});
test("Endesa dual: separa eletricidade e gás e reconcilia reais + estimados com IEC", () => {
  const text = [
    "ENDESA Energia S.A.",
    "K Luz e Gás",
    "Período de Faturação: 19 jul 2021 a 18 ago 2021",
    "CPE PT000200000000000000",
    "Simples",
    "LUZ Fatura: FAC 0270312021/0073234592 Data: 18 ago 2021 Período de Faturação: 19 jul 2021 a 18 ago 2021",
    "A Luz (Consumo)",
    "Termo de Energia (Real) 459 kWh 0,170402 €",
    "Termo de Energia (Acerto) -36,62 €",
    "Termo de Energia (Estimado) 96 kWh 0,170402 €",
    "Termo de Energia (Real) 257 kWh 0,170402 €",
    "Termo de Energia (Acerto) -33,68 €",
    "Termo de Energia (Estimado) 77 kWh 0,170402 €",
    "Termo de Potência (6.90 kVA)",
    "TOTAL Luz (Consumo) 72,06 €",
    "Imposto Especial Consumo 889 kWh 0,001000 €",
    "TOTAL DA FATURA DE LUZ 90,77 €",
    "GÁS Fatura: FAC 0270312021/0073234907 Data: 18 ago 2021 Período de Faturação: 19 jul 2021 a 18 ago 2021",
    "B Gás (Consumo)",
    "Termo de Energia (Real) 771 kWh 0,059000 €",
    "Termo de Energia (Acerto) -23,94 €",
    "Termo de Energia (Estimado) 116 kWh 0,059000 €",
    "Termo Fixo (Escalão 3)",
    "TOTAL Gás (Consumo) 25,46 €",
    "Imposto Especial Consumo GN 887 kWh 0,0059292 €",
    "TOTAL DA FATURA DE GÁS 36,10 €",
    "TOTAL A DEBITAR 126,87 €"
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "Endesa");
  assert.equal(result.potencia, "6.90");
  assert.equal(result.simples, "889");
  assert.equal(result.gas_kwh, 887);
  assert.equal(result.gas, "887");
  assert.equal(result.gas_escalao, 3);
  assert.equal(result.total_fatura, "126.87");
  assert.equal(result.validacao.consumo_luz_por_validar, false);
  const split = context.extractEndesaDualConsumption(text);
  assert.equal(split.electricidade.kwh, 889);
  assert.equal(split.gas.kwh, 887);
});

test("EDP Dual: não confunde média anual com consumo faturado e separa luz, gás e total", () => {
  const text = [
    "EDP Comercial",
    "Período de faturação: 16 de outubro a 15 de novembro 2021",
    "Quanto tenho a pagar?",
    "115,29 €",
    "ELETRICIDADE",
    "Consumo real",
    "Simples",
    "16 out a 14 nov 2021 100 kWh",
    "16 out a 14 nov 2021 44 kWh",
    "Potência (6,9 kVA)",
    "NOTA DE DÉBITO",
    "15 out a 15 out 2021 3 kWh",
    "15 out a 15 out 2021 1 kWh",
    "GÁS NATURAL",
    "Consumo real (escalão 2) 16 out a 14 nov 2021 963 kWh",
    "TOS variável 963 kWh",
    "IECGNC 963 kWh",
    "O MEU DESEMPENHO ENERGÉTICO",
    "Um cliente residencial tem um consumo de eletricidade anual de 2.265 kWh e um consumo de gás natural médio anual de 2.785 kWh."
  ].join("\n");
  const edpBilled = context.extractEdpBilledConsumption(text);
  assert.equal(edpBilled.electricidade_kwh, 144);
  assert.equal(edpBilled.gas_kwh, 963);
  assert.equal(edpBilled.gas_escalao, 2);
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "EDP");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.simples, "144", JSON.stringify({legacy:context.parseSimpleConsumptionRows(text),result}));
  assert.equal(result.gas_kwh, 963);
  assert.equal(result.gas_escalao, 2);
  assert.equal(result.total_fatura, "115.29");
});


test("EDP real: prefere a linha faturada de gás aos 986 kWh explicativos e lê o total do cabeçalho", () => {
  const text = [
    "EDP Comercial",
    "Período de faturação: 16 de outubro a 15 de novembro 2021",
    "Quanto tenho a pagar?",
    "115,29 €",
    "ELETRICIDADE",
    "Consumo real",
    "Simples",
    "16 out a 14 nov 2021 100 kWh",
    "16 out a 14 nov 2021 44 kWh",
    "Potência (6,9 kVA)",
    "GÁS NATURAL",
    "Consumo real (escalão 2) 963 kWh 0,0567 €",
    "16 out a 14 nov 2021",
    "A 14 de novembro recebemos uma leitura de 1999. Antes desta, tínhamos uma leitura de 1914 a 14 de outubro. Assim, o seu consumo real foi de 85 m³ o que corresponde a 986 kWh.",
    "O MEU DESEMPENHO ENERGÉTICO",
    "Consumo de gás natural médio anual de 2.785 kWh."
  ].join("\n");
  const result = context.parseFaturaText(text);
  assert.equal(result.simples, "144");
  assert.equal(result.gas_kwh, 963);
  assert.equal(result.gas_escalao, 2);
  assert.equal(result.total_fatura, "115.29");
});

test("EDP Dual real: usa energia faturada e não o consumo explicativo calculado por m³", () => {
  const text = [
    "EDP Comercial",
    "Período de faturação: 16 de outubro a 15 de novembro 2021",
    "Quanto tenho a pagar?",
    "115,29 €",
    "ELETRICIDADE",
    "Consumo real",
    "Simples",
    "16 out a 14 nov 2021 100 kWh 0,1445 €",
    "16 out a 14 nov 2021 44 kWh 0,1445 €",
    "A 14 de novembro recebemos uma leitura de 8433 em vazio, 6067 em ponta e 11662 em cheias.",
    "O consumo medido é somado e faturado do seguinte modo: simples 148 kWh (42 + 44 + 62).",
    "Potência (6,9 kVA)",
    "IEC 144 kWh",
    "ELETRICIDADE NOTA DE DÉBITO",
    "Consumo real Simples",
    "15 out a 15 out 2021 3 kWh",
    "15 out a 15 out 2021 1 kWh",
    "GÁS NATURAL",
    "Consumo real (escalão 2) 963 kWh 0,0567 €",
    "16 out a 14 nov 2021",
    "A 14 de novembro recebemos uma leitura de 1999. Antes desta, tínhamos uma leitura de 1914 a 14 de outubro. Assim, o seu consumo real foi de 85 m³ o que corresponde a 986 kWh.",
    "TOS variável 963 kWh",
    "IECGNC 963 kWh",
    "GÁS NATURAL NOTA DE DÉBITO",
    "Consumo real (escalão 2) 23 kWh",
    "15 out 2021"
   ].join("\n");
  const edpBilled = context.extractEdpBilledConsumption(text);
  assert.equal(edpBilled.electricidade_kwh, 144);
  assert.equal(edpBilled.gas_kwh, 963);
  assert.equal(edpBilled.gas_escalao, 2);
  const result = context.parseFaturaText(text);
  assert.equal(result.fornecedor, "EDP");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.simples, "144");
  assert.equal(result.gas, "963");
  assert.equal(result.gas_kwh, 963);
  assert.equal(result.gas_escalao, 2);
  assert.equal(result.total_fatura, "115.29");
  assert.equal(result.validacao.consumo_luz_por_validar, false);
});


test("PDF com camada de texto incompleta tenta OCR visual e conserva a leitura mais completa", () => {
  assert.match(html, /const leituraTextoPdf=textoPdfUtil\?parseFaturaText\(text\):null/);
  assert.match(html, /const ocrVisualNecessario=Boolean\(leituraTextoPdf&&shouldOfferSecondaryOpenRouterReading\(getWivoltaLocalSummary\(leituraTextoPdf\)\)\)/);
  assert.match(html, /if\(\(!textoPdfUtil\|\|ocrVisualNecessario\)&&window\.Tesseract\)/);
  assert.match(html, /const score=data=>/);
  assert.match(html, /const conflicts=fields\.filter/);
  assert.match(html, /As duas leituras do documento divergem/);
});

test("Nova fatura limpa a sessão antes de marcar o novo ficheiro como carregado", () => {
  const start = html.indexOf("async function processarFatura(event){");
  const end = html.indexOf("const sessionId=window.wivoltaInvoiceSessionId;", start);
  assert.ok(start >= 0 && end > start);
  const beginning = html.slice(start, end);
  assert.ok(beginning.indexOf("resetInvoiceSession();") < beginning.indexOf("window.wivoltaInvoiceFileLoaded=true;"));
});


test("Plenitude: não converte potência expressa em kW para kVA sem confirmação", () => {
  const f = fixtures["plenitude-simple-real-2023"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.tarifa, "simples");
  assert.equal(result.simples, "327");
  assert.equal(result.potencia, "", "leaves contracted kVA blank when the invoice labels the value in kW");
  assert.equal(result.total_fatura, "67.32");
});


test("Endesa Dual real: reconcilia eletricidade e gás com IEC, sem somar acertos monetários", () => {
  const f = fixtures["endesa-dual-real-2021"];
  const result = context.parseFaturaText(f.text);
  assert.equal(result.simples, "889");
  assert.equal(result.gas, "887");
  assert.equal(result.potencia, "6.9");
  assert.equal(result.total_fatura, "126.87");
});


test("Endesa bi-horário: guarda promoções Happy separadas sem as somar ao consumo", () => {
  const f = fixtures["endesa-bi-real-2024"];
  const structured = context.extractStructuredConsumptions(f.text);
  assert.equal(structured.ciclo, "bi-horário");
  assert.equal(structured.byPeriod.foraDeVazio, 511);
  assert.equal(structured.byPeriod.vazio, 200);
  assert.equal(structured.totalKwh, 711);
  assert.deepEqual(Array.from(structured.discounts, d => [d.valueKwh,d.period]), [[14,"fora"],[4,"vazio"],[77,"fora"],[26,"vazio"]]);
});

test("Acerto em kWh fica separado e exige confirmação", () => {
  const structured = context.extractStructuredConsumptions(["Eletricidade","Consumo em Simples 100 kWh","Acerto de consumo anterior 12 kWh"]);
  assert.equal(structured.totalKwh, 100);
  assert.deepEqual(Array.from(structured.adjustments, a => a.valueKwh), [12]);
  assert.ok(structured.warnings.some(w => /Acerto de faturação/.test(w)));
});

test("Happy promocional é reconhecido sem a palavra desconto", () => {
  const structured = context.extractStructuredConsumptions(["Eletricidade","Consumo em Simples 100 kWh","Happy 15 kWh"]);
  assert.equal(structured.totalKwh, 100);
  assert.equal(structured.discounts[0].valueKwh, 15);
});

test("Endesa bi-horário mantém consumo e descontos separados", () => {
  const f = fixtures["endesa-bi-real-2024"];
  const structured = context.extractStructuredConsumptions(f.text);
  assert.equal(structured.totalKwh, 711);
  assert.equal(structured.discounts.length, 4);
});

test("Endesa: não confunde valores-base positivos das fórmulas percentuais com euros de desconto", () => {
  const structured = context.extractStructuredConsumptions([
    "Eletricidade",
    "Termo de Energia (Real) 459 kWh 0,170402 € 78,21 € -10,95 €",
    "* Desconto Débito Direto (78,21 € x 1,00%) + Desconto Fatura Digital (78,21 € x 1,00%)",
    "Desconto promocional -2,50 €"
  ]);
  assert.equal(structured.totalKwh, 459);
  assert.equal(structured.discounts.length, 2);
  assert.equal(structured.discounts[0].amountEUR, -10.95);
  assert.equal(structured.discounts[1].amountEUR, -2.5);
  assert.equal(structured.discounts[0].line.includes("459 kWh"), true);
});
