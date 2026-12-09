"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const html=fs.readFileSync("index.html","utf8");
const start=html.indexOf("async function processarFatura(event){");
const end=html.indexOf("function anonymizeInvoiceText(raw){",start);
assert.ok(start>=0&&end>start,"processarFatura exists");
const pipeline=html.slice(start,end);
assert.match(html,/function withInvoiceTimeout\(promise,ms,message\)/,"OCR stages have a timeout wrapper");
assert.match(pipeline,/const textoPdfUtil=text\.replace\(\/\\s\/g,""\)\.length>80&&\/\\bk\\s\*w\\s\*h\\b\/i\.test\(text\)/,"text-based PDFs are kept even when the field parser misses a value");
assert.match(pipeline,/if\(\(!textoPdfUtil\|\|ocrVisualNecessario\)&&window\.Tesseract\)\{/,"visual OCR also retries incomplete text-layer PDFs when the OCR engine is available");
assert.match(pipeline,/Math\.min\(pdf\.numPages,8\)/,"visual OCR page count is bounded");
assert.match(pipeline,/getViewport\(\{scale:1.5\}\)/,"OCR rendering uses mobile-friendly resolution");
assert.match(pipeline,/worker\.recognize\(canvas\),remaining/,"each OCR page has a bounded recognition time");
assert.match(pipeline,/page\.render\(\{canvasContext:ctx,viewport\}\)\.promise,25000/,"PDF rendering has a timeout");
assert.doesNotMatch(pipeline,/prepararImagensFatura\(file,pdf\)/,"PDF pages are not eagerly rasterized before text extraction");
assert.match(pipeline,/A leitura demorou mais do que o esperado/,"OCR timeout has a clear manual fallback");
assert.match(pipeline,/nenhum consumo foi assumido como confirmado/,"failure never reports an unverified consumption as confirmed");
assert.doesNotMatch(pipeline,/OCR local: /,"no misleading progress label that can sit at a stale percentage");
assert.ok(pipeline.includes("const deadline=Date.now()+90000"),"total OCR deadline is bounded");
assert.match(pipeline,/const stalledWorker=worker;worker=null/,"a timed-out recognition terminates its worker immediately");
console.log("Mobile OCR pipeline: timeout and page budget checks passed.");

assert.match(html,/window\.wivoltaInvoiceFile=file/,"the current file is retained for consented AI fallback");
assert.match(html,/if\(!consent\.checked[\s\S]*?prepararImagensFatura\(file,pdf,2,900,\[2,3\]\)/,"only pages 2 and 3 are prepared for external vision after explicit consent");

assert.match(pipeline,/window\.wivoltaOcrWasUsed=true/,"visual OCR use is tracked");
assert.match(pipeline,/window\.wivoltaOcrConfidence=ocrConfidenceValues/,"per-page OCR confidence is retained");
assert.match(html,/ocrEvidenceIsReliable/,"low-confidence OCR blocks automatic confirmation");

assert.match(pipeline,/ocrConfidenceValues\.push\(pageConfidence\)/,"scanned PDF page confidence is retained");
assert.match(pipeline,/ocrPagesProcessed=p/,"page progress advances only after each page is read");
assert.match(pipeline,/Página \"\+ocrPagesProcessed\+\" de \"\+ocrPagesToRead\+\" lida/,"page progress reports completed pages");
assert.match(pipeline,/A leitura automática passou pelas primeiras /,"partial OCR coverage is not presented as a fully completed read");
assert.match(html,/displaySimpleKwh/,"low-confidence electricity values remain available for review");
assert.doesNotMatch(pipeline,/A leitura automática não teve confiança suficiente/,"customer copy avoids OCR confidence jargon");
assert.match(html,/filter\(item=>item\.scope!==\"electricidade\"\)/,"manual confirmation releases the electricity review blocker");
assert.match(html,/correctionDetails\.open=consumptionPending/,"fields open for review when electricity needs confirmation");

assert.match(html,/const images=\\[\\];\\s*window\\.wivoltaOcrImages=\\[\\];/,"external AI receives no original invoice images until visual redaction is implemented");
assert.match(html,/enviar apenas o texto extraído e anonimizado desta fatura/,"consent explains that only anonymized text is sent externally");
assert.doesNotMatch(html,/prepararImagensFatura\\(file,pdf,2,900,\\[2,3\\]\\)/,"the client does not prepare original PDF images for external AI");
assert.match(html,/NIF\\|NIPC\\|CPE\\|CUI/,"anonymizer recognizes labelled personal identifiers");
