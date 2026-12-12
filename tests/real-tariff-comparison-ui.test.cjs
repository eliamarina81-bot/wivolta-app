"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const html=fs.readFileSync("index.html","utf8");
test("Passo 2B exige confirmação apenas no percurso iniciado pela fatura",()=>{
 assert.match(html,/window\.wivoltaInvoiceComparisonRequested=true/);
 assert.match(html,/if\(window\.wivoltaInvoiceComparisonRequested!==true\)return/);
 assert.match(html,/getConfirmedSnapshot\(\)/);
 assert.match(html,/exposeConfirmedInvoiceSnapshot\(raw,true\)/);
 assert.match(html,/canProceedToCompare\(selectedMode\)/);
 assert.match(html,/window\.wivoltaConfirmationGate=wivoltaConfirmationGate/);
});
test("Comparação manual não depende da confirmação OCR nem fica bloqueada pelo estado de uma fatura",()=>{
 const start=html.indexOf('$("of-comparar").addEventListener("click",async()=>{');
 const end=html.indexOf('</script>',start);
 assert.ok(start>=0&&end>start,"handler da comparação manual encontrado");
 const flow=html.slice(start,end);
 assert.doesNotMatch(flow,/wivoltaConfirmationGate|wivoltaInvoiceNeedsConfirmation|wivoltaComparisonAllowed/);
 assert.match(html,/if\(window\.wivoltaInvoiceComparisonRequested!==true\)return/);
 assert.match(html,/compareButtonEl\.disabled=false/);
});
test("Passo 2B carrega motor browser e consulta apenas ofertas ativas residenciais",()=>{
 assert.match(html,/src="\/lib\/real-tariff-comparison\.js"/);
 assert.match(html,/\.in\("energia",\["eletricidade","gas","dual"\]\)/);
 assert.match(html,/\.eq\("segmento","residencial"\)\.eq\("estado","ativo"\)/);
 assert.match(html,/validade_inicio<=today&&o\.validade_fim>=today/);
});
test("Passo 2B mostra custo, energia, termo fixo e diferença, sem avisos técnicos",()=>{
 for(const term of ["Poupas ","por mês","Energia:","Termo fixo:","por ano","Ofertas de eletricidade","Ofertas de gás","Não encontrámos ofertas para estes dados"])assert.ok(html.includes(term),term);
 assert.doesNotMatch(html,/Avisos da comparação/);
});
test("Passo 2B não executa escrita no catálogo",()=>{
 assert.doesNotMatch(html,/\.from\("ofertas_energia"\)\.(insert|upsert|update|delete)\(/);
});

test("Passo 2B consulta o catálogo sem a coluna opcional inexistente termo_fixo_gas_dia",()=>{
 const match=html.match(/const fields="([^"]+)";\s*const \{data,error\}=await client\.from\("ofertas_energia"\)\.select\(fields\)/);
 assert.ok(match,"consulta principal do catálogo deve usar a lista explícita de colunas");
 const selected=match[1].split(",");
 assert.ok(selected.includes("termo_fixo_dia"),"termo fixo diário comum");
 assert.ok(!selected.includes("termo_fixo_gas_dia"),"não pedir coluna de gás opcional/inexistente");
 assert.ok(!selected.includes("termo_fixo_gas_dia_com_iva"),"não depender de coluna específica de gás");
 assert.ok(html.includes("const gasFixed=num(row.termo_fixo_dia)"),"gás usa o termo fixo diário comum confirmado");
});

test("Passo 2B não altera campos OCR anualizados depois da confirmação",()=>{
 const start=html.indexOf("function continuarParaComparacaoWivolta()");
 const end=html.indexOf("function transferirParaCalculadora",start);
 assert.ok(start>=0&&end>start,"fluxo de continuação encontrado");
 const flow=html.slice(start,end);
 for(const id of ["ocr-anual-simples","ocr-anual-fora","ocr-anual-vazio","ocr-anual-cheias","ocr-anual-ponta"])
  assert.doesNotMatch(flow,new RegExp('\\$\\("'+id+'"\\)\\.value\\s*='),"não deve escrever "+id+" após confirmação");
 assert.match(flow,/periodSimple=parseLocaleNumber\(get\("ocr-simples"\)\)/);
 assert.match(flow,/comparisonBasis="billing_period"/);
 assert.match(flow,/annualSimple=parseLocaleNumber\(get\("ocr-anual-simples"\)\)/);
});
test("Passo 2B isola gás incompleto sem bloquear eletricidade; m³ converte",()=>{
 assert.match(html,/const gasIncomplete=gasMentioned&&!exposed\.snapshot\.gas/);
 assert.match(html,/complete\.filter\(o=>o\.energia==="eletricidade"\)/);
 assert.match(html,/convertido de m³ para kWh \(valor aproximado\)/);
});
test("Ofertas sem preços atuais confirmados não mostram poupança fictícia",()=>{
 assert.match(html,/Poupas '\+money\(r\.poupancaMes\)\+' por mês/);
 assert.match(html,/Poupança confirmada na análise gratuita/);
 assert.match(html,/Não compensa face ao atual/);
 assert.match(html,/Maior poupança/);
});

test("comparador autónomo de gás consulta apenas o termo fixo diário comum",()=>{
 const query=html.match(/S\.from\("ofertas_energia"\)\.select\("([^"]+)"\)\.in\("energia",\["gas","dual"\]\)/);
 assert.ok(query,"consulta do comparador autónomo de gás encontrada");
 const fields=query[1].split(",");
 assert.ok(fields.includes("termo_fixo_dia"));
 assert.ok(!fields.some(field=>field.startsWith("termo_fixo_gas_dia")));
 assert.match(html,/Number\(o\.termo_fixo_dia\)/);
});
test("Percurso principal simplificado: ofertas após confirmação, sem calculadora duplicada",()=>{
 assert.match(html,/<section id="simulador" class="card wivolta-offers-section"><h2>As tuas ofertas<\/h2>/);
 assert.match(html,/<section id="calculadora" class="card" hidden>/);
 assert.match(html,/<section class="card" id="analise-gas" hidden>/);
 assert.match(html,/body:not\(\.wivolta-gas-or-dual\) #comparador-gas\{display:none\}/);
 assert.match(html,/body\.classList\.toggle\("wivolta-gas-or-dual",mode==="gas"\|\|mode==="dual"\)/);
 assert.match(html,/\$\("simulador"\)\.hidden=false/);
 assert.match(html,/if\(section\)section\.hidden=false/);
});
test("tema claro verde e estrutura de adesão são preservados",()=>{
 assert.match(html,/id="wivolta-esmeralda-refresh"/);
 assert.match(html,/--teal:#0F766E/);
 assert.match(html,/id="wivolta-adhesion-ui"/);
 assert.match(html,/id="wivolta-adhesion-form"/);
});

test("IA assistida procura completar volume, PCS e escalão legíveis sem bloquear a leitura local",()=>{
 assert.match(html,/localSummary\.gas_present=.*g[aá]s/);
 assert.match(html,/missingReadableGasDetail=localSummary\.gas_present/);
 assert.match(html,/gas_m3:"ocr-gas-m3",gas_pcs_kwh_m3:"ocr-gas-pcs",gas_escalao:"ocr-gas-escalao"/);
});

test("IA assistida solicita auditoria visual para descontos e tarifas sociais",()=>{
 assert.match(html,/localSummary\.requires_visual_audit=\/tarifa\\s\+social\|desconto\|acesso\\s\+às\\s\+redes\|acerto\|estimad\[oa\]\|leitura\\s\+real\/i\.test\(text\)/);
 assert.match(html,/requiresVisualAudit=localSummary\.requires_visual_audit===true/);
});
test("PDF com texto extraível também envia imagens anonimizadas à IA após consentimento",()=>{
 const start=html.indexOf("async function analisarComIA()");
 const end=html.indexOf("const data=await response.json()",start);
 assert.ok(start>=0&&end>start,"fluxo de análise IA encontrado");
 const flow=html.slice(start,end);
 assert.match(flow,/let images=Array\.isArray\(window\.wivoltaOcrImages\)/);
 assert.match(flow,/prepararImagensFatura\(window\.wivoltaInvoiceFile,visualPdf,12,900\)/);
 assert.match(flow,/cabeçalho\/rodapé e linhas pessoais detetadas pelo OCR são ocultados antes do envio/);
 assert.match(flow,/images\}\)\}\);/);
});

test("cartões de gás mostram poupança, não-compensa ou análise gratuita",()=>{
 const start=html.indexOf('$("gas-compare").addEventListener("click"');
 const end=html.indexOf("</script>",start);
 assert.ok(start>=0&&end>start,"handler do comparador de gás encontrado");
 const flow=html.slice(start,end);
 // Os três estados, no mesmo formato grande dos cartões de eletricidade.
 assert.match(flow,/Poupas '\+eur\(poupancaAno\/12\)\+' por mês/);
 assert.match(flow,/Não compensa face ao atual/);
 assert.match(flow,/Poupança confirmada na análise gratuita/);
 assert.match(flow,/Maior poupança/);
 assert.match(flow,/por ordem de poupança/);
 // Custo atual honesto: preço+termo (manual/fatura) ou componentes da fatura.
 assert.match(flow,/numCampo\("gas-preco-atual"\)\?\?numCampo\("ocr-preco-gas"\)/);
 assert.match(flow,/numCampo\("gas-termo-atual"\)\?\?numCampo\("ocr-termo-gas"\)/);
 assert.match(flow,/wivoltaCustoAtualComponentes\?\.gas/);
 assert.match(flow,/estimado a partir das componentes da fatura/);
 // Campos opcionais no comparador manual e pré-preenchimento da fatura.
 assert.match(html,/id="gas-preco-atual"/);
 assert.match(html,/id="gas-termo-atual"/);
 assert.match(html,/precoAtualEl\.value=precoGasFatura/);
 assert.match(html,/termoAtualEl\.value=termoGasFatura/);
 // Botão de adesão mantém-se nos cartões de gás.
 assert.match(flow,/data-gas-choose/);
 assert.match(flow,/Escolher esta oferta/);
});
