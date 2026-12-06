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

test("Passo 2B consulta o catálogo sem a coluna opcional inexistente termo_fixo_gas_dia",()=>{
 const match=html.match(/const fields="([^"]+)";\s*const \{data,error\}=await client\.from\("ofertas_energia"\)\.select\(fields\)/);
 assert.ok(match,"consulta principal do catálogo deve usar a lista explícita de colunas");
 const selected=match[1].split(",");
 assert.ok(selected.includes("termo_fixo_dia"),"termo fixo diário comum");
 assert.ok(selected.includes("termo_fixo_gas_dia_com_iva"),"termo fixo de gás com IVA, se disponível no esquema");
 assert.ok(!selected.includes("termo_fixo_gas_dia"),"não pedir coluna de gás que não existe");
 assert.ok(html.includes("num(row.termo_fixo_gas_dia_com_iva??row.termo_fixo_dia)"),"leitura de gás deve usar coluna com IVA ou termo fixo comum");
});

test("Passo 2B não altera campos OCR anualizados depois da confirmação",()=>{
 const start=html.indexOf("function continuarParaComparacaoWivolta()");
 const end=html.indexOf("function transferirParaCalculadora",start);
 assert.ok(start>=0&&end>start,"fluxo de continuação encontrado");
 const flow=html.slice(start,end);
 for(const id of ["ocr-anual-simples","ocr-anual-fora","ocr-anual-vazio","ocr-anual-cheias","ocr-anual-ponta"])
  assert.doesNotMatch(flow,new RegExp('\\$\\("'+id+'"\\)\\.value\\s*='),"não deve escrever "+id+" após confirmação");
 assert.match(flow,/annualSimple=total/);
});
test("Passo 2B isola gás incompleto e apresenta aviso sem conversão automática",()=>{
 assert.match(html,/const gasIncomplete=gasMentioned&&!exposed\.snapshot\.gas/);
 assert.match(html,/complete\.filter\(o=>o\.energia==="eletricidade"\)/);
 assert.match(html,/Gás não comparado: consumo em kWh não identificado/);
});
test("Ofertas sem preços atuais confirmados não mostram poupança fictícia",()=>{
 assert.match(html,/r\.custoAtual\?'<p>Custo atual calculado/);
 assert.match(html,/Poupança não calculada:/);
});
