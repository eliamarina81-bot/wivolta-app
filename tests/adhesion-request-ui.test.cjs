"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
const browser=fs.readFileSync(path.join(__dirname,"..","lib","adhesion-request-browser.js"),"utf8");
test("Passo 3B: interface de adesão está ligada à validação do Passo 3A",()=>{
 assert.match(html,/<script src="\/lib\/adhesion-request-browser\.js"><\/script>/);
 assert.match(html,/WivoltaAdhesionRequest\.buildAdhesionRequest/);
 assert.match(html,/getConfirmedSnapshot\(\)/);
 assert.match(html,/data-offer-index/);
 assert.match(html,/selectedOffer=result\.results\[index\]\.tarifa/);
 assert.match(browser,/function buildAdhesionRequest/);
 assert.match(browser,/estado:"Rascunho"/);
});
test("Passo 3B: apresenta os dados herdados do retrato confirmado e da oferta real",()=>{
 assert.ok(html.includes('id="wivolta-adhesion-contract-summary"'));
 assert.match(html,/selectedOffer=result\.results\[index\]\.tarifa/);
 assert.match(html,/fornecedor:raw\.fornecedor/);
 assert.match(html,/Potência contratada/);
 assert.match(html,/Ciclo horário/);
 assert.match(html,/Escalão de gás/);
 assert.match(html,/preencherAdesaoAPartirDaFatura/);assert.match(html,/fromOcr\("ocr-cpe"\)/);
 assert.match(html,/fromOcr\("ocr-cui"\)/);
 assert.match(html,/renderContractSummary\(\)/);
});
test("Passo 3B: moradas separadas e opção de reutilizar morada",()=>{
 for(const id of ["wa-supply-address","wa-billing-address","wa-same-address"])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/if\(same\)\{billing\.value=value\("wa-supply-address"\);billing\.readOnly=true;\}/);
 assert.match(html,/moradaFornecimento/);
 assert.match(html,/moradaFaturacao/);
});
test("Passo 3B: RGPD desmarcado por defeito e rascunho sem submissão ou persistência",()=>{
 assert.match(html,/<input id="wa-rgpd" type="checkbox">/);
 assert.match(html,/Estado: Rascunho/);
 assert.match(html,/Não foi submetido, gravado nem enviado ao comercializador/);
 assert.doesNotMatch(html,/from\(["']pedidos_adesao["']\)/);
});
test("Passo 3B: paleta clara e teal de alto contraste",()=>{
 for(const value of ["#F6F8F7","#FFFFFF","#E2E8E5","#0F766E"])assert.ok(html.includes(value));
 assert.match(html,/<style id="wivolta-pass3b-theme">/);
});
