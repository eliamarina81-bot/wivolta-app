"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
require("../lib/invoice-reconciliation.js");
const api=globalThis.WivoltaInvoiceReconciliation;

test("divergência de gás não bloqueia eletricidade, mas bloqueia gás e dual",()=>{
 const conflicts=[{campo:"gas",scope:"gas",valor_ocr:"1391.05",valor_ia:"963",status:"pending"}];
 assert.equal(api.blockersForMode(conflicts,"electricidade").length,0);
 assert.equal(api.blockersForMode(conflicts,"gas").length,1);
 assert.equal(api.blockersForMode(conflicts,"dual").length,1);
});
test("divergência de eletricidade não bloqueia gás isolado",()=>{
 const conflicts=[{campo:"simples",scope:"electricidade",valor_ocr:"1391.05",valor_ia:"148",status:"pending"}];
 assert.equal(api.blockersForMode(conflicts,"gas").length,0);
 assert.equal(api.blockersForMode(conflicts,"electricidade").length,1);
});
test("período e total são campos partilhados e bloqueiam todos os modos",()=>{
 const conflicts=[{campo:"periodo_inicio",valor_ocr:"2021-10-16",valor_ia:"",status:"pending"}];
 for(const mode of ["electricidade","gas","dual"]) assert.equal(api.blockersForMode(conflicts,mode).length,1);
});
test("confirmação manual preserva OCR e IA e acrescenta valor escolhido ao histórico",()=>{
 const original={campo:"gas",scope:"gas",valor_ocr:"1391.05",valor_ia:"963",estado:"divergencia_ocr_ia"};
 const audit=api.recordManualResolution([],original,"963");
 assert.equal(audit[0].valor_ocr,"1391.05");
 assert.equal(audit[0].valor_ia,"963");
 assert.equal(audit[0].valor_escolhido,"963");
 assert.equal(audit[0].estado,"confirmed_by_user");
 assert.equal(original.estado,"divergencia_ocr_ia","o registo original não é alterado");
});
test("EDP dual: luz, gás, nota de débito e IEC permanecem em linhas independentes",()=>{
 const fixture=[
 "Eletricidade - Leitura real 16/10/2021 a 15/11/2021 148 kWh 32,65 €",
 "Eletricidade - Nota de débito ND2021 15/10/2021 a 15/10/2021 4 kWh 0,61 €",
 "Eletricidade - IEC 16/10/2021 a 15/11/2021 144 kWh 3,02 €",
 "Gás natural - Leitura real 16/10/2021 a 15/11/2021 963 kWh 54,92 €",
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
