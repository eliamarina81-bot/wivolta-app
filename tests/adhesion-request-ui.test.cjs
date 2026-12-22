"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const browser=fs.readFileSync(path.join(__dirname,"..","lib","adhesion-request-browser.js"),"utf8");
test("Passo 3B: interface de adesão está ligada à validação do Passo 3A",()=>{
 assert.match(html,/<script src="\/lib\/adhesion-request-browser\.js"><\/script>/);
 assert.match(html,/WivoltaAdhesionRequest\.buildAdhesionRequest/);
 assert.match(html,/getConfirmedSnapshot\(\)/);
 assert.match(html,/data-offer-index/);
 assert.match(html,/selectedOffers\[chosen\.tipo\]=chosen/);
 assert.match(browser,/function buildAdhesionRequest/);
 assert.match(browser,/Pedido registado — dados por confirmar/);
});
test("Passo 3B: apresenta os dados herdados do retrato confirmado e da oferta real",()=>{
 assert.ok(html.includes('id="wivolta-adhesion-contract-summary"'));
 assert.match(html,/selectedOffers\[chosen\.tipo\]=chosen/);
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
test("RGPD desmarcado por defeito; submissão só com consentimento",()=>{
 assert.match(html,/<input id="wa-rgpd" type="checkbox">/);
 assert.match(html,/consentRGPD:\$\("wa-rgpd"\)\.checked/);
});
test("Passo 3B: paleta clara e teal de alto contraste",()=>{
 for(const value of ["#F6F8F7","#FFFFFF","#E2E8E5","#0F766E"])assert.ok(html.includes(value));
 assert.match(html,/<style id="wivolta-pass3b-theme">/);
});

test("adesão submete pedido real com referência, sem sucesso falso",()=>{
 assert.match(html,/\/api\/adesao-request/);
 assert.match(html,/Pedido recebido! Referência:/);
 assert.doesNotMatch(html,/ficam apenas nesta sessão/);
 assert.match(html,/Enviar pedido de adesão/);
 const api=fs.readFileSync(path.join(__dirname,"..","api","adesao-request.js"),"utf8");
 assert.match(api,/wivolta_pedidos_autoswitch/);
 assert.match(api,/sendWivoltaEmail/);
 assert.match(api,/saved: false/);
 assert.match(api,/customerEmailSent/);
});

test("cartões de gás têm botão Escolher esta oferta ligado à adesão", () => {
  assert.match(html, /data-gas-choose="/);
  assert.match(html, /data-gas-choose[^>]*>Escolher esta oferta<\/button>/);
  assert.match(html, /new CustomEvent\("wivolta:select-offer"/);
  assert.match(html, /addEventListener\("wivolta:select-offer"/);
  assert.match(html, /tarifa:t\}/, "linhas do catálogo de gás guardam a tarifa completa");
  assert.match(html, /manual-gas/);
  assert.match(html, /id="wa-current-supplier"/);
});

test("caixa de dados herdados não mostra \\n literal", () => {
  assert.doesNotMatch(html, /Dados herdados da fatura confirmada\\\\n/);
  assert.match(html, /Dados herdados da fatura confirmada"\)\+"\\n"/);
});

test("painel de adesão fora do #simulador (escondido em modo gás)", () => {
  const simStart = html.indexOf('id="simulador"');
  const panelStart = html.indexOf('id="wivolta-adhesion-ui"');
  assert.ok(simStart >= 0 && panelStart > simStart);
  const between = html.slice(simStart, panelStart);
  // O #simulador fecha antes do painel: em modo gás ele é display:none,
  // logo o formulário não pode ser filho dele.
  assert.match(between, /Confirma sempre a proposta contratual\.<\/p><\/section>/);
  assert.match(html, /body\.wivolta-gas-mode #simulador\{display:none!important\}/);
  assert.match(html, /body\.wivolta-gas-mode #wivolta-adhesion-ui\.is-visible\{display:block!important\}/);
  assert.match(html, /panel\.closest\("#simulador"\)/);
  assert.match(html, /gasSection\.after\(panel\)/);
});

test("documentos explicados cedo e sem esconder o exigido", () => {
  assert.ok(html.includes('id="wivolta-documentos-resumo"'));
  assert.ok(html.includes('id="wivolta-documentos-adesao"'));
  assert.match(html, /Para analisar, só precisamos da fatura/);
  assert.match(html, /IBAN<\/strong> — para o débito direto/);
  assert.match(html, /Foto da identificação de quem assina/);
  assert.match(html, /enviar as fotos por WhatsApp/);
  assert.match(html, /Sem isto a adesão não avança/);
  assert.match(html, /IBAN para débito direto/);
  assert.match(html, /O IBAN sozinho não permite tirar dinheiro da conta/);
  assert.match(html, /Só depois de assinares a autorização SEPA/);
  assert.match(html, /podes cancelar essa autorização no banco quando quiseres/);
  assert.match(html, /Passo seguinte: vamos pedir-te só/);
  assert.match(html, /Que documentos preciso\?/);
  // Pré-preenchimento a partir da fatura mantém-se.
  assert.match(html, /preencherAdesaoAPartirDaFatura/);
  assert.match(html, /Preenchido a partir da tua fatura/);
});

// Regressão 2026-12-22: CPE/CUI mascarados na fatura não bloqueiam o pedido.
assert.match(html,/opcional agora — podes enviar depois/,"labels CPE/CUI opcionais");
assert.match(html,/enviar o pedido na mesma/,"hint diz que dá para enviar sem CPE/CUI");
assert.match(html,/value\("wa-contract-cpe"\)\|\|value\("ocr-cpe"\)/,"submit usa fallback ocr-cpe");
assert.match(html,/result\.request\.pendentes/,"sucesso menciona pendência CPE/CUI");
const apiSrc=require("node:fs").readFileSync("api/adesao-request.js","utf8");
assert.match(apiSrc,/pendentes/,"API persiste pendentes");
assert.match(apiSrc,/PENDENTE: confirmar/,"email interno assinala pendência");
const libA=require("node:fs").readFileSync("lib/adhesion-request.cjs","utf8");
const libB=require("node:fs").readFileSync("lib/adhesion-request-browser.js","utf8");
assert.equal(libA.replace(/module\.exports=.*$/s,"").trim(),libB.replace(/window\.WivoltaAdhesionRequest=.*$/s,"").trim(),"gémeos adhesion-request em paridade");
assert.ok((html.match(/atualizarResumoWivoltaLocal\(\)/g)||[]).length>=3,"resumo atualizado na correção e confirmação");
assert.match(html,/href="\/privacidade\.html" target="_blank"/,"privacidade abre em nova aba sem apagar leitura");
