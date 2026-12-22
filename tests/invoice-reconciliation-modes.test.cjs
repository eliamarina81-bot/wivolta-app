"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
require("../lib/invoice-reconciliation.js");
const api=globalThis.WivoltaInvoiceReconciliation;

test("divergência de gás não bloqueia eletricidade, mas bloqueia gás e dual",()=>{
 const conflicts=[{campo:"gas",scope:"gas",valor_ocr:"1391.05",valor_alternativo:"963",status:"pending"}];
 assert.equal(api.blockersForMode(conflicts,"electricidade").length,0);
 assert.equal(api.blockersForMode(conflicts,"gas").length,1);
 assert.equal(api.blockersForMode(conflicts,"dual").length,1);
});
test("divergência de eletricidade não bloqueia gás isolado",()=>{
 const conflicts=[{campo:"simples",scope:"electricidade",valor_ocr:"1391.05",valor_alternativo:"148",status:"pending"}];
 assert.equal(api.blockersForMode(conflicts,"gas").length,0);
 assert.equal(api.blockersForMode(conflicts,"electricidade").length,1);
});
test("período e total são campos partilhados e bloqueiam todos os modos",()=>{
 const conflicts=[{campo:"periodo_inicio",valor_ocr:"2021-10-16",valor_alternativo:"",status:"pending"}];
 for(const mode of ["electricidade","gas","dual"]) assert.equal(api.blockersForMode(conflicts,mode).length,1);
});
test("confirmação manual preserva leituras locais e acrescenta valor escolhido ao histórico",()=>{
 const original={campo:"gas",scope:"gas",valor_ocr:"1391.05",valor_alternativo:"963",estado:"divergencia_leituras_locais"};
 const audit=api.recordManualResolution([],original,"963");
 assert.equal(audit[0].valor_ocr,"1391.05");
 assert.equal(audit[0].valor_alternativo,"963");
 assert.equal(audit[0].valor_escolhido,"963");
 assert.equal(audit[0].estado,"confirmed_by_user");
 assert.equal(original.estado,"divergencia_leituras_locais","o registo original não é alterado");
});
test("EDP dual: luz, gás, nota de débito e IEC permanecem em linhas independentes",()=>{
 const fixture=[
 "Eletricidade - Leitura real 16/10/2021 a 15/11/2021 148 kWh 32,65 €",
 "Eletricidade - Nota de débito ND2021 15/10/2021 a 15/10/2021 4 kWh 0,61 €",
 "Eletricidade - IEC 16/10/2021 a 15/11/2021 144 kWh 3,02 €",
 "Gás natural FATURA Nº FT2021","Gás natural - Leitura real 16/10/2021 a 15/11/2021 963 kWh 54,92 €",
 "Gás natural - Nota de débito ND2021 15/10/2021 a 15/10/2021 23 kWh 1,65 €"
 ].join("\n");
 const rows=api.extractEvidenceLines(fixture,{inicio:"2021-10-16",fim:"2021-11-15"});
 assert.equal(rows.length,5);
 assert.equal(rows.filter(x=>x.commodity==="luz"&&x.tipo_leitura==="real")[0].kwh,148);
 assert.equal(rows.filter(x=>x.commodity==="gas"&&x.tipo_leitura==="real")[0].kwh,963);
 assert.equal(rows.filter(x=>x.tipo_leitura==="nota_debito").length,2);
 assert.equal(rows.filter(x=>x.tipo_leitura==="taxa_iec")[0].estado,"nao_agregar_ao_consumo");
 assert.equal(rows.filter(x=>x.tipo_leitura==="nota_debito").every(x=>x.estado==="reconciliacao_necessaria"),true);
});
test("Endesa dual: leitura fora do período, acerto, estimativa e IEC não são somados",()=>{
 const fixture=[
 "Eletricidade - Leitura real 11/05/2021 a 26/07/2021 200 kWh 40,00 €",
 "Eletricidade - Acerto 11/05/2021 a 18/07/2021 171 kWh -36,62 €",
 "Eletricidade - Estimado 27/07/2021 a 18/08/2021 171 kWh 50,00 €",
 "Eletricidade - IEC 11/05/2021 a 18/08/2021 889 kWh 3,02 €",
 "Gás natural - Leitura real 03/06/2021 a 03/08/2021 34 kWh 12,00 €",
 "Gás natural - Acerto 03/06/2021 a 18/07/2021 101 kWh -23,94 €",
 "Gás natural - Estimado 04/08/2021 a 18/08/2021 101 kWh 24,00 €"
 ].join("\n");
 const rows=api.extractEvidenceLines(fixture,{inicio:"2021-07-19",fim:"2021-08-18"});
 assert.equal(rows.length,7);
 assert.equal(rows.filter(x=>x.tipo_leitura==="taxa_iec")[0].kwh,889);
 assert.equal(rows.filter(x=>x.tipo_leitura==="acerto").length,2);
 assert.equal(rows.filter(x=>x.tipo_leitura==="estimado").every(x=>x.dentro_periodo_fatura),true);
 assert.equal(rows.filter(x=>x.tipo_leitura==="real").every(x=>!x.dentro_periodo_fatura),true);
 assert.equal(rows.filter(x=>x.tipo_leitura==="acerto").every(x=>x.estado==="reconciliacao_necessaria"),true);
});

test("correção manual resolve apenas o bloqueio estrutural do serviço correspondente",()=>{
 const blockers=[{campo:"consumo_luz",scope:"electricidade"},{campo:"consumo_gas",scope:"gas"}];
 const afterLight=api.resolveStructuralBlockers(blockers,"ocr-simples","148");
 assert.equal(afterLight.length,1);assert.equal(afterLight[0].scope,"gas");
 const afterGas=api.resolveStructuralBlockers(afterLight,"ocr-gas","963");assert.equal(afterGas.length,0);
});
test("EDP Dual: período por extenso, 148 kWh, gás 963 e 986 de leitura fora do consumo faturado",()=>{
 const fixture=[
 "Período de faturação: 16 de outubro a 15 de novembro 2021","ELETRICIDADE","Consumo real",
 "16 out a 14 nov 2021","100 kWh","44 kWh",
 "A 14 de novembro recebemos uma leitura de 1999. O seu consumo real foi de 85 m³ o que corresponde a",
 "986 kWh. Os consumos realizados depois do envio da leitura serão considerados numa próxima fatura.",
 "Assim, o consumo medido é somado e faturado do seguinte modo: simples 148 kWh (42 + 44 + 62).",
 "IEC 144 kWh","ELETRICIDADE NOTA DE DÉBITO Nº ND2021","Consumo real","15 out a 15 out 2021","3 kWh","1 kWh",
 "GÁS NATURAL FATURA Nº FT2021","GÁS NATURAL","Consumo real (escalão 2) 963 kWh","16 out a 14 nov 2021",
 "A 14 de novembro recebemos uma leitura. O consumo real foi de 85 m³ o que corresponde a",
 "986 kWh.","GÁS NATURAL NOTA DE DÉBITO Nº ND2021","Consumo real (escalão 2) 23 kWh","15 out a 15 out 2021"
 ].join("\n");
 const period=api.parseInvoicePeriod(fixture);assert.deepEqual(period,{inicio:"2021-10-16",fim:"2021-11-15",dias:31});
 const rows=api.extractEvidenceLines(fixture,period);
 assert.equal(rows.some(x=>x.commodity==="luz"&&x.kwh===148&&x.tipo_leitura==="real"),true);
 assert.equal(rows.some(x=>x.commodity==="gas"&&x.kwh===963&&x.tipo_leitura==="real"),true);
 assert.equal(rows.some(x=>x.commodity==="gas"&&x.kwh===986),false);
 assert.equal(rows.some(x=>x.commodity==="gas"&&x.kwh===23&&x.tipo_leitura==="nota_debito"),true);
 assert.equal(rows.some(x=>x.commodity==="luz"&&x.tipo_leitura==="taxa_iec"&&x.kwh===144&&x.estado==="nao_agregar_ao_consumo"),true);
});
test("MEO: consumo simples dividido por IVA soma 124 kWh e IEC fica separado",()=>{
 const fixture=["Período de faturação: 16/11/2022 a 15/12/2022","Detalhes da Fatura - ELETRICIDADE","Energia",
 "Consumo em Simples 16/11/2022 15/12/2022 24,00 (kWh)","Consumo em Simples 16/11/2022 15/12/2022 100,00 (kWh)",
 "Detalhes da Fatura - TAXAS E IMPOSTOS","IEC Imposto Especial de Consumo Eletricidade 124,00 (kWh)"].join("\n");
 const period=api.parseInvoicePeriod(fixture),rows=api.extractEvidenceLines(fixture,period);
 assert.equal(rows.filter(x=>x.commodity==="luz"&&x.tipo_leitura==="real").reduce((n,x)=>n+x.kwh,0),124);
 assert.equal(rows.filter(x=>x.tipo_leitura==="taxa_iec").length,1);
});
test("Plenitude: leitura estimada 327 kWh e IEC não duplica consumo",()=>{
 const fixture=["PERÍODO FATURAÇÃO: 11-03-2023 a 10-04-2023","ELETRICIDADE","Leitura Estimativa",
 "66,00 kWh 110,00 kWh 151,00 kWh 0,00 kWh","Consumo Simples 327,00 kWh","IEC 327,00 kWh"].join("\n");
 const period=api.parseInvoicePeriod(fixture),rows=api.extractEvidenceLines(fixture,period);
 assert.equal(rows.some(x=>x.commodity==="luz"&&x.kwh===327&&x.tipo_leitura==="estimado"),true);
 assert.equal(rows.some(x=>x.tipo_leitura==="taxa_iec"&&x.estado==="nao_agregar_ao_consumo"),true);
});
test("Goldenergy digitalizada com OCR ruidoso: datas incoerentes e texto sem evidência não confirmam consumos",()=>{
 const noisy="Periodo de faturação. 08/07/2025 a 07/08/2023\nLeituras/ Consumo\nmgonto Eipecil de Consumo O eteneto\nTotal de taxas e impostos";
 assert.deepEqual(api.extractEvidenceLines(noisy,{}),[]);
 assert.equal(api.parseInvoicePeriod(noisy),null);
});


test("EDP Dual real: datas por extenso, consumo faturado e leitura/conversão separados; discrepância bloqueia apenas luz",()=>{
 const fixture=[
 "Período de faturação: 16 de outubro a 15 de novembro 2021",
 "ELETRICIDADE FATURA Nº FT2021 DE: 16 de novembro 2021",
 "Consumo real","Simples",
 "16 out a 14 nov 2021 100 kWh",
 "16 out a 14 nov 2021 44 kWh",
 "Uma vez que a sua oferta pressupõe uma só leitura, o consumo medido é somado e faturado do seguinte modo: simples 148 kWh (42 + 44 + 62).",
 "TAXAS E IMPOSTOS","IEC 144 kWh",
 "ELETRICIDADE NOTA DE DÉBITO Nº ND2021","Consumo real","15 out a 15 out 2021 3 kWh","15 out a 15 out 2021 1 kWh",
 "GÁS NATURAL FATURA Nº FT2021","Consumo real (escalão 2) 963 kWh","16 out a 14 nov 2021",
 "A 14 de novembro recebemos uma leitura. O consumo real foi de 85 m³ o que corresponde a","986 kWh.",
 "GÁS NATURAL NOTA DE DÉBITO Nº ND2021","Consumo real (escalão 2) 23 kWh","15 out a 15 out 2021",
 "IECGNC 963 kWh"
 ].join("\n");
 const period=api.parseInvoicePeriod(fixture);
 assert.deepEqual(period,{inicio:"2021-10-16",fim:"2021-11-15",dias:31});
 const rows=api.extractEvidenceLines(fixture,period);
 const light=api.reconcileConsumptionRows(rows,"luz"),gas=api.reconcileConsumptionRows(rows,"gas");
 assert.equal(light.confirmado,false,"148 kWh não pode esconder a divergência face a 100+44");
 assert.equal(gas.confirmado,true);assert.equal(gas.kwh,963);
 assert.equal(rows.some(x=>x.commodity==="gas"&&x.kwh===986),false,"986 kWh da conversão/leitura não é consumo faturado");
 assert.equal(rows.some(x=>x.commodity==="gas"&&x.kwh===23&&x.tipo_leitura==="nota_debito"),true);
 assert.equal(rows.some(x=>x.commodity==="luz"&&x.kwh===144&&x.tipo_leitura==="taxa_iec"),true);
});
test("MEO Energia real: 24+100 kWh faturados =124; IEC 124 fica fora",()=>{
 const fixture=[
 "Período de faturação: 16/11/2022 a 15/12/2022",
 "Detalhes da Fatura - ELETRICIDADE","Energia",
 "Consumo em Simples 16/11/2022 15/12/2022 24,00 (kWh)",
 "Consumo em Simples 16/11/2022 15/12/2022 100,00 (kWh)",
 "Detalhes da Fatura - TAXAS E IMPOSTOS","IEC",
 "Imposto Especial de Consumo Eletricidade 124,00 (kWh)"
 ].join("\n");
 const period=api.parseInvoicePeriod(fixture),rows=api.extractEvidenceLines(fixture,period);
 const light=api.reconcileConsumptionRows(rows,"luz");
 assert.equal(light.confirmado,true);assert.equal(light.kwh,124);
 assert.equal(rows.filter(x=>x.tipo_leitura==="taxa_iec").reduce((n,x)=>n+x.kwh,0),124);
});
test("Plenitude real: leitura estimada 66+110+151+0 reconciliada com total faturado 327",()=>{
 const fixture=[
 "PERÍODO FATURAÇÃO: 11-03-2023 a 10-04-2023","ELETRICIDADE",
 "Leitura Estimativa (10-04-2023)","66,00 kWh 110,00 kWh 151,00 kWh 0,00 kWh",
 "Consumo Simples 327,00 kWh","Detalhes da Fatura - TAXAS E IMPOSTOS","Taxa IEC 327,00kWh"
 ].join("\n");
 const period=api.parseInvoicePeriod(fixture),rows=api.extractEvidenceLines(fixture,period);
 const light=api.reconcileConsumptionRows(rows,"luz");
 assert.equal(light.confirmado,true);assert.equal(light.kwh,327);
 assert.equal(rows.filter(x=>x.tipo_leitura==="taxa_iec").length,1);
});
test("Goldenergy digitalizada: OCR ruidoso não gera consumo confirmado",()=>{
 const noisy="Pag.1\nPag.2\nPag.3\nmgonto Eipecil de Consumo O eteneto";
 const rows=api.extractEvidenceLines(noisy,{});
 assert.deepEqual(rows,[]);
 assert.equal(api.reconcileConsumptionRows(rows,"luz").confirmado,false);
 assert.equal(api.reconcileConsumptionRows(rows,"gas").confirmado,false);
});

test("OCR de digitalização com confiança baixa não pode confirmar consumos",()=>{
 assert.equal(api.ocrEvidenceIsReliable(false,null),true,"PDF com texto nativo não depende da confiança OCR");
 assert.equal(api.ocrEvidenceIsReliable(true,85),true);
 assert.equal(api.ocrEvidenceIsReliable(true,65),true);
 assert.equal(api.ocrEvidenceIsReliable(true,41.3),false,"média real aproximada da página 1 Goldenergy");
 assert.equal(api.ocrEvidenceIsReliable(true,32.6),false,"média real aproximada da página 2 Goldenergy");
 assert.equal(api.ocrEvidenceIsReliable(true,null),false,"OCR sem score não confirma consumos");
});
