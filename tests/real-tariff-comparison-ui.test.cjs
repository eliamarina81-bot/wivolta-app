"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const html=fs.readFileSync("index.html","utf8");
test("Passo 2B liga comparação apenas ao retrato confirmado",()=>{
 assert.match(html,/getConfirmedSnapshot\(\)/);
 assert.match(html,/exposeConfirmedInvoiceSnapshot\(raw,true\)/);
 assert.match(html,/canProceedToCompare\(\)/);
 assert.match(html,/window\.wivoltaConfirmationGate=wivoltaConfirmationGate/);
});
test("Passo 2B carrega motor browser e consulta apenas ofertas ativas residenciais",()=>{
 assert.match(html,/src="\/lib\/real-tariff-comparison\.js"/);
 assert.match(html,/\.in\("energia",\["eletricidade","gas","dual"\]\)/);
 assert.match(html,/\.eq\("segmento","residencial"\)\.eq\("estado","ativo"\)/);
 assert.match(html,/validade_inicio<=today&&o\.validade_fim>=today/);
});
test("Passo 2B mostra custo, energia, termo fixo, diferença e avisos",()=>{
 for(const term of ["Custo no período","Energia:","Termo fixo:","Diferença:","Avisos da comparação","Não existe uma tarifa real compatível"])assert.ok(html.includes(term),term);
});
test("Passo 2B não executa escrita no catálogo",()=>{
 assert.doesNotMatch(html,/\.from\("ofertas_energia"\)\.(insert|upsert|update|delete)\(/);
});
