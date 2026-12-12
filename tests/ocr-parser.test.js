const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
const inline = scripts.map(m => m[1]).find(s => s.includes("function parseFaturaText("));
assert.ok(inline, "OCR parser must exist in index.html");

const elements = new Map();
for (const match of html.matchAll(/\bid=["']([^"']+)["']/g)) {
  const id = match[1];
  if (!id.startsWith("wivolta-gemini") && !id.toLowerCase().includes("consent")) {
    elements.set(id, { id, value: "", textContent: "", innerHTML: "", checked: false, style: {}, dataset: {}, replaceChildren() {}, addEventListener() {}, setAttribute() {}, classList: { add() {}, remove() {}, contains() {} } });
  }
}
const context = {
  window: {},
  document: {
    addEventListener() {},
    querySelectorAll: selector => selector === "[id]" ? [...elements.values()] : [],
    getElementById: id => {
      if (id.startsWith("wivolta-gemini") || id.toLowerCase().includes("consent")) return null;
      if (!elements.has(id)) elements.set(id, { id, value: "", textContent: "", innerHTML: "", checked: false, style: {}, replaceChildren() {}, addEventListener() {}, classList: { remove() {} } });
      return elements.get(id);
    }
  },
  Intl, Number, Math
};
vm.createContext(context);
vm.runInContext(inline, context);
const parse = context.parseFaturaText;

const endesaMixed = parse([
  "Endesa",
  "Período de faturação: 19/07/2021 a 18/08/2021",
  "Tarifa simples",
  "Potência contratada 6,90 kVA",
  "Consumo total 4323 kWh",
  "Luz | Real | 11/05/2021 a 26/07/2021 | 459 kWh",
  "Luz | Estimado | 27/07/2021 a 18/08/2021 | 96 kWh",
  "Luz | Real | 11/05/2021 a 26/07/2021 | 257 kWh",
  "Luz | Estimado | 27/07/2021 a 18/08/2021 | 77 kWh",
  "Luz | IEC | 11/05/2021 a 18/08/2021 | 889 kWh",
  "Leitura estimada 082527 kWh",
  "Última leitura real 82354 kWh",
  "LUZ | 90,77 €",
  "GÁS | 36,10 €",
  "TOTAL DA FATURA | 126,87 €"
].join("\n"));
assert.equal(endesaMixed.simples, "", "never surfaces a mixed-period or inflated OCR total as confirmed electricity consumption");
assert.equal(endesaMixed.validacao.consumo_luz_por_validar, true);
assert.equal(endesaMixed.reconciliacao.validacao.permitir_comparacao, false);
assert.equal(endesaMixed.reconciliacao.periodo_fatura.dias, 31);
assert.equal(endesaMixed.total_fatura, "126.87", "uses the dual invoice total instead of the electricity subtotal");

const bi = parse([
  "EDP Comercial",
  "NIF 123456789",
  "CPE PT 0002 123456789123 AB",
  "CUI PT 1002 123456789123 AB",
  "Potência contratada 6,9 kVA",
  "Tarifa bi-horária",
  "Consumo fora de vazio 200 kWh",
  "Consumo vazio 100 kWh",
  "Gás 150 kWh"
].join("\n"));
assert.equal(bi.fornecedor, "EDP");
assert.equal(bi.nif, "123456789");
assert.equal(bi.validacao.nif, true, "checks the NIF checksum");
assert.equal(bi.validacao.cpe, true, "checks CPE structure and electricity operator prefix");
assert.equal(bi.validacao.cui, true, "checks CUI structure and gas operator prefix");
assert.equal(bi.potencia, "6.9", "extracts decimal power");
assert.equal(bi.tarifa, "bi-horário");
assert.equal(bi.fora, "200", "extracts off-peak consumption");
assert.equal(bi.vazio, "100", "does not duplicate off-peak value into vazio");
assert.equal(bi.gas, "150", "extracts gas kWh");
context.mostrarCampos(bi, "synthetic invoice text");
assert.doesNotMatch(elements.get("ocr-validacao").textContent, /checksum|estrutura OK|dígitos de controlo|Avisos de leitura/, "sem jargão técnico para o utilizador");
assert.equal(elements.get("ocr-nif").value, "123456789");


const endesaBiReal = parse([
  "Endesa",
  "Data: 02 fev 2024",
  "Período de Faturação: 03 jan 2024 a 02 fev 2024",
  "CPE PT0002000128255689HX",
  "Potência contratada 6.90 kVA",
  "A Luz (Consumo)",
  "Consumo (Real)",
  "Termo de Energia Cheio/F.Vazio 437 kWh 0,189807 €/kWh 82,95 € 23%",
  "Termo de Energia Vazio 171 kWh 0,136109 €/kWh 23,27 € 23%",
  "Consumo (Real)",
  "Termo de Energia Cheio/F.Vazio 74 kWh 0,189807 €/kWh 14,05 € 6%",
  "Termo de Energia Vazio 29 kWh 0,136109 €/kWh 3,95 € 6%",
  "Oferta T. Energia Fora Vazio Happy (Real) 14 kWh -0,189807 €/kWh -2,66 € 23%",
  "Oferta T. Energia Vazio Happy (Real) 4 kWh -0,136109 €/kWh -0,54 € 23%",
  "Oferta T. Energia Fora Vazio Happy (Real) 77 kWh -0,189807 €/kWh -14,62 € 6%",
  "Oferta T. Energia Vazio Happy (Real) 26 kWh -0,136109 €/kWh -3,54 € 6%",
  "Termo de Potência (6.90 kVA) 31 dias",
  "TOTAL A DEBITAR 149,32 €"
].join("\n"));
assert.equal(endesaBiReal.fornecedor, "Endesa");
assert.equal(endesaBiReal.potencia, "6.90");
assert.equal(endesaBiReal.tarifa, "bi-horário", "uses billed bi-hourly periods, not meter register labels");
assert.equal(endesaBiReal.fora, "511", "sums the 23% and 6% off-peak billed rows");
assert.equal(endesaBiReal.vazio, "200", "sums the 23% and 6% vazio billed rows");
assert.equal(endesaBiReal.simples, "", "never collapses a bi-hourly invoice into simple consumption");
assert.equal(endesaBiReal.total_fatura, "149.32");
assert.equal(endesaBiReal.warnings.some(w => /Oferta|desconto/i.test(w)), false, "excludes Happy discount quantities from energy consumption");

const tri = parse("Tarifa tri-horária\nPonta 10 kWh\nCheias 20 kWh\nVazio 30 kWh");
assert.equal(tri.tarifa, "tri-horário");
assert.equal(tri.ponta, "10");
assert.equal(tri.cheias, "20");
assert.equal(tri.vazio, "30");

const simple = parse("NIPC 123456780\nPotência 3.45 kVA\nConsumo total 1200 kWh");
assert.equal(simple.nif, "123456780");
assert.equal(simple.validacao.nif, false, "flags invalid NIF checksum");
assert.equal(simple.potencia, "3.45");
assert.equal(simple.simples, "1200");

const galp = parse([
  "Galp",
  "Tarifa 6.9 kVA Social Simples Sem Ciclo",
  "Comercialização",
  "Energia Simples (medida) 200 kWh 0,10330000 €/kWh",
  "Energia Simples (medida) 171 kWh 0,10330000 €/kWh",
  "Impostos e Taxas",
  "ISPE 371 kWh 0,00000000 €/kWh"
].join("\n"));
assert.equal(galp.fornecedor, "Galp");
assert.equal(galp.potencia, "6.9");
assert.equal(galp.tarifa, "simples");
assert.equal(galp.simples, "371", "adds the two Galp simple-energy lines and ignores the duplicate ISPE total");

const wrongCpe = parse("CPE PT1002123456789123AB");
assert.equal(wrongCpe.validacao.cpe, false, "rejects gas operator prefix in CPE");
const wrongCui = parse("CUI PT0002123456789123AB");
assert.equal(wrongCui.validacao.cui, false, "rejects electricity operator prefix in CUI");
const malformed = parse("CPE PT0002AB");
assert.equal(malformed.validacao.cpe, false, "rejects malformed CPE");


const noisyHeader = parse([
  "EDP Comercial",
  "Titular do contrato:",
  "Maria da Silva",
  "Data de emissão: 12/10/2026",
  "Morada de fornecimento:",
  "Rua de Demonstração, 12",
  "Período de consumo: 01/09/2026 a 30/09/2026",
  "NIF 123456789",
  "CPE PT0002123456789123AB",
  "CUI PT1002123456789123AB",
  "Potência contratada 6,90 kVA"
].join("\n"));
assert.equal(noisyHeader.fornecedor, "EDP", "identifies the supplier from its invoice masthead");
assert.equal(noisyHeader.titular, "Maria da Silva", "extracts the customer name after the holder label");
assert.notEqual(noisyHeader.titular, "Data de emissão", "never treats a neighbouring field label as the holder");
assert.equal(noisyHeader.morada, "", "rejects demonstration addresses rather than filling a false supply address");
assert.equal(noisyHeader.nif, "123456789", "extracts NIF in a noisy invoice");
assert.equal(noisyHeader.cpe, "PT0002123456789123AB", "extracts CPE in a noisy invoice");
assert.equal(noisyHeader.cui, "PT1002123456789123AB", "extracts CUI in a noisy invoice");
assert.equal(noisyHeader.potencia, "6.90", "keeps valid contracted power extraction");

const inlineNoise = parse([
  "Comercializador: Galp",
  "Titular do contrato: Data de emissão",
  "Nome do cliente: Ana Costa",
  "Morada: Rua de Demonstração, 12 Período de consumo",
  "CPE PT0002123456789123AB",
  "CUI PT1002123456789123AB"
].join("\n"));
assert.equal(inlineNoise.fornecedor, "Galp");
assert.equal(inlineNoise.titular, "Ana Costa", "skips invalid inline holder labels and continues to a valid customer name");
assert.equal(inlineNoise.morada, "", "rejects demo address even when followed by a consumption-period label");


const mixedLabels = parse([
  "Titular do contrato",
  "Data de emissão: 12/10/2026",
  "Período de consumo: 01/09/2026 a 30/09/2026",
  "Morada de fornecimento",
  "Rua de Demonstração, 12",
  "NIF 123456789"
].join("\\n"));
assert.equal(mixedLabels.titular, "", "does not promote invoice date/period labels to contract holder");
assert.equal(mixedLabels.morada, "", "never accepts demonstration street as supply address");

const dateOnly = parse("Titular do contrato: 12/10/2026\\nMorada de fornecimento: Rua de Demonstração, 12");
assert.equal(dateOnly.titular, "", "rejects a date as a person name");
assert.equal(dateOnly.morada, "", "rejects demonstration address on the same line");

elements.get("ocr-titular").value = "Nome antigo";
elements.get("ocr-morada").value = "Morada antiga";
context.resetInvoiceSession();
assert.equal(elements.get("ocr-titular").value, "", "new invoice session clears previous holder");
assert.equal(elements.get("ocr-morada").value, "", "new invoice session clears previous address");
assert.equal(elements.get("ocr-texto").value, "", "new invoice session clears previous recognized text");

const goldenergySimple = parse([
  "Goldenergy",
  "Eletricidade — Tarifa Simples",
  "Potência contratada 3,45 kVA",
  "Energia ativa consumida (kWh)",
  "Energia ativa 300 kWh",
  "Acesso às redes — Energia ativa 300 kWh",
  "Impostos e taxas — IVA 23% 69,00 €",
  "Leitura anterior 12000 kWh",
  "Leitura atual 12300 kWh",
  "Total da fatura 56,78 €"
].join("\n"));
assert.equal(goldenergySimple.fornecedor, "Goldenergy");
assert.equal(goldenergySimple.potencia, "3.45");
assert.equal(goldenergySimple.tarifa, "simples");
assert.equal(goldenergySimple.simples, "300", "Goldenergy simple electricity extracts the commercial energy quantity once, excluding network, tax and historical meter rows");

const reconciliationSource = fs.readFileSync(path.join(__dirname, "..", "lib", "invoice-reconciliation.js"), "utf8");
vm.runInContext(reconciliationSource, context);
context.WivoltaInvoiceReconciliation = context.window.WivoltaInvoiceReconciliation;

const endesaReviewText = [
  "Comercializador: Endesa",
  "Período de faturação: 19/07/2021 a 18/08/2021",
  "Potência contratada 6,90 kVA",
  "Tarifa simples",
  "Luz | Real | 19/07/2021 a 18/08/2021 716 kWh",
  "Luz | Estimado | 19/07/2021 a 18/08/2021 173 kWh",
  "Gás | Real | 19/07/2021 a 18/08/2021 771 kWh",
  "Gás | Estimado | 19/07/2021 a 18/08/2021 116 kWh",
  "Gás natural",
  "Consumo medido 68 m³",
  "Gás natural escalão 3",
  "Leitura anterior 494 m³",
  "Leitura atual 504 m³",
  "LUZ | 90,77 €",
  "GÁS | 36,10 €",
  "TOTAL DA FATURA | 126,87 €"
].join("\n");
const endesaReview = parse(endesaReviewText);
assert.equal(endesaReview.fornecedor, "Endesa", "identifies Endesa");
assert.equal(endesaReview.potencia, "6.90", "keeps contracted power");
assert.equal(endesaReview.simples, "889", "adds only electricity real and estimated kWh");
assert.equal(endesaReview.gas, "887", "adds only gas real and estimated kWh");
assert.equal(endesaReview.gas_m3, 68, "keeps measured gas volume separate from kWh");
assert.equal(endesaReview.gas_escalao, 3, "extracts gas tariff band");
assert.equal(endesaReview.total_fatura, "126.87", "keeps invoice euros separate from consumption");
assert.equal(endesaReview.reconciliacao.validacao.consumo_luz_confirmado, true, "electricity reconciliation is independent");
assert.equal(endesaReview.reconciliacao.validacao.consumo_gas_confirmado, true, "gas reconciliation is independent");
assert.equal(endesaReview.reconciliacao.validacao.permitir_comparacao_luz, true);
assert.equal(endesaReview.reconciliacao.validacao.permitir_comparacao_gas, true);

// Gás: leituras de contador e PCS não substituem o consumo em kWh efetivamente faturado.
const gasMeterOnly = parse([
  "Gás natural",
  "Leitura anterior 10 m³",
  "Leitura atual 28 m³",
  "PCS 11,2 kWh/m³"
].join("\n"));
assert.equal(gasMeterOnly.gas_m3, null, "does not derive billed m³ from meter reading differences");
assert.equal(gasMeterOnly.gas, "", "does not convert meter m³ × PCS into billed kWh");

const gasVolumeOnly = parse([
  "Gás natural",
  "Consumo medido 18 m³",
  "PCS 11,2 kWh/m³"
].join("\n"));
assert.equal(gasVolumeOnly.gas_m3, 18, "keeps explicitly billed/consumed gas volume in m³");
assert.equal(gasVolumeOnly.gas, "", "keeps gas kWh empty unless the invoice explicitly bills kWh");

const gasBilledKwh = parse([
  "Gás natural",
  "Consumo medido 34 kWh",
  "Consumo estimado 101 kWh",
  "Consumo total faturado 135 kWh",
  "Consumo medido 18 m³",
  "PCS 11,2 kWh/m³"
].join("\n"));
assert.equal(gasBilledKwh.gas, "135", "uses explicit billed kWh and keeps m³/PCS separate");

const lightOnly = parse([
  "Comercializador: Endesa",
  "Período de faturação: 19/07/2021 a 18/08/2021",
  "Potência contratada 6,90 kVA",
  "Tarifa simples",
  "Luz | Real | 19/07/2021 a 18/08/2021 332 kWh"
].join("\n"));
assert.equal(lightOnly.simples, "332", "retains the simple electricity reading");
context.mostrarCampos(lightOnly, "Eletricidade\nConsumo real 332 kWh");
assert.equal(String(elements.get("ocr-simples").value), "332", "normalizes mock field values with String()");
assert.equal(lightOnly.reconciliacao.validacao.permitir_comparacao_luz, true);
assert.equal(lightOnly.reconciliacao.validacao.permitir_comparacao_gas, false);


// Pack de teste wivolta (faturas fictícias): linhas faturadas diretas
// "Rótulo: X kWh x preço EUR/kWh = total", sem depender da análise com IA.
const packSimples = parse([
  "Fatura de eletricidade - ciclo simples",
  "Potencia contratada: 3,45 kVA",
  "Consumo: 180 kWh x 0,1650 EUR/kWh = 29,70 EUR",
  "TOTAL A PAGAR: 43,17 EUR"
].join("\n"));
assert.equal(packSimples.simples, "180", "pack: extrai consumo simples de linha faturada direta");
assert.equal(packSimples.preco_simples, 0.165, "pack: extrai preço simples");
assert.equal(packSimples.total_fatura, "43.17");

const packBi = parse([
  "Fatura de eletricidade - bi-horario",
  "Potencia contratada: 6,90 kVA",
  "Vazio: 120 kWh x 0,0900 EUR/kWh = 10,80 EUR",
  "Fora de vazio: 180 kWh x 0,1900 EUR/kWh = 34,20 EUR",
  "TOTAL A PAGAR: 67,16 EUR"
].join("\n"));
assert.equal(packBi.tarifa, "bi-horário", "pack: ciclo bi-horário a partir das linhas diretas");
assert.equal(packBi.vazio, "120", "pack: extrai vazio");
assert.equal(packBi.fora, "180", "pack: extrai fora de vazio");
assert.equal(packBi.preco_vazio, 0.09);
assert.equal(packBi.preco_fora_vazio, 0.19);
assert.equal(packBi.warnings.some(w => /faltam períodos/.test(w)), false, "pack: sem aviso obsoleto quando os períodos estão completos");

const packGas = parse([
  "Fatura de gas natural - escalao 2",
  "Escalao de consumo: 2",
  "Consumo: 450 kWh x 0,0650 EUR/kWh = 29,25 EUR",
  "TOTAL A PAGAR: 40,41 EUR"
].join("\n"));
assert.equal(packGas.gas, "450", "pack: consumo de fatura só de gás é gás");
assert.equal(packGas.simples, "", "pack: não duplica consumo de gás como eletricidade simples");
assert.equal(packGas.gas_escalao, 2);
assert.equal(packGas.preco_gas_kwh, 0.065);

const packDual = parse([
  "Fatura dual eletricidade + gas - desconto 10%",
  "Potencia contratada: 4,60 kVA",
  "Eletricidade: 200 kWh x 0,1700 EUR/kWh = 34,00 EUR",
  "Gas: 300 kWh x 0,0700 EUR/kWh = 21,00 EUR",
  "TOTAL A PAGAR: 73,06 EUR"
].join("\n"));
assert.equal(packDual.simples, "200", "pack: extrai eletricidade da fatura dual");
assert.equal(packDual.gas, "300", "pack: extrai gás da fatura dual");
assert.equal(packDual.preco_simples, 0.17);
assert.equal(packDual.preco_gas_kwh, 0.07);

console.log("OCR parser tests: PASS (including independent Endesa electricity/gas cases)");

// Regressões das faturas de exemplo reais (formação Iberdrola, 2026-05-20)
const edpGasOnly = parse([
  "EDP Comercial",
  "Período de Faturação: 2023-03-05 a 2023-04-04 Tarifa: ESCALÃO 4 DE BP<",
  "Consumo 1487 kWh x 0,05250000 /kWh 1487,00 0,052500 78,07 (c)"
].join("\n"));
assert.equal(edpGasOnly.periodo_inicio, "2023-03-05", "EDP gás: período ISO");
assert.equal(edpGasOnly.periodo_fim, "2023-04-04", "EDP gás: fim ISO");
assert.equal(edpGasOnly.gas, "1487", "EDP gás: consumo faturado é gás");
assert.equal(edpGasOnly.simples, "", "EDP gás: não duplica gás como eletricidade");

const implausible = parse([
  "Simples Energia",
  "Período de faturação: 01/10/2021 a 11/10/2021",
  "Potência contratada 6,90 kVA",
  "Consumo total 60834 kWh",
  "TOTAL A PAGAR: 19,04 €"
].join("\n"));
assert.equal(implausible.simples, "", "leitura do contador não é consumo do período");


// Regressão (2026-12-12): fatura EDP dual gerava bloco enorme de avisos
// técnicos repetidos ("checksum OK (CPE/CUI sem validação...) Avisos de
// leitura: Linha com vários valores kWh sem associação inequívoca: ...
// Confirma ou corrige... Leitura antiga ignorada..."). Para o utilizador
// devem ficar no máximo 3 frases simples, sem repetições nem jargão.
const avisos = context.avisosSimplesParaUtilizador([
  "Linha com vários valores kWh sem associação inequívoca: em cheias a 14 de outubro. Assim, o seu consumo real entre estas datas foi 42 kWh (8433 - 8391) em vazio, 44 kWh em ponta e 62 kWh em cheias.",
  "Linha com vários valores kWh sem associação inequívoca: outra linha qualquer",
  "Confirma ou corrige o consumo apresentado antes de comparar.",
  "Leitura antiga (334 kWh) ignorada por existir ambiguidade/aviso na estrutura; confirme o consumo manualmente.",
  "Consumos de gás repetidos ou sem períodos identificáveis; valor não agregado. Confirme manualmente."
], { nif: "123456789", validacao: { nif: true } });
assert.ok(avisos.length >= 1 && avisos.length <= 3, "no máximo 3 avisos simples");
assert.equal(new Set(avisos).size, avisos.length, "sem avisos repetidos");
assert.doesNotMatch(avisos.join(" "), /checksum|CPE|CUI|inequívoca|ambiguidade|Leitura antiga|confirme o consumo manualmente/i, "sem jargão técnico");
assert.equal((avisos.join(" ").match(/Confirma se está certo/g) || []).length, avisos.length, "um pedido de confirmação por aviso, sem repetir a mesma frase técnica");
const dualComAvisos = { ...bi, warnings: [
  "Linha com vários valores kWh sem associação inequívoca: em cheias a 14 de outubro",
  "Leitura antiga (334 kWh) ignorada por existir ambiguidade/aviso na estrutura; confirme o consumo manualmente."
] };
context.mostrarCampos(dualComAvisos, "EDP dual");
const textoAvisos = elements.get("ocr-validacao").textContent;
assert.doesNotMatch(textoAvisos, /checksum|dígitos de controlo|Avisos de leitura|inequívoca|Leitura antiga/);
assert.ok(textoAvisos.length < 160, "bloco de avisos curto: " + textoAvisos);
