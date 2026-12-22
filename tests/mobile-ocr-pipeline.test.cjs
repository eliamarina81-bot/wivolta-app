"use strict";
const fs=require("node:fs");
const assert=require("node:assert/strict");
const html=fs.readFileSync("index.html","utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const start=html.indexOf("async function processarFatura(event){");
const end=html.indexOf("function atualizarResumoWivoltaLocal(){",start);
assert.ok(start>=0&&end>start,"processarFatura exists");
const pipeline=html.slice(start,end);
assert.match(html,/function withInvoiceTimeout\(promise,ms,message\)/,"OCR stages have a timeout wrapper");
assert.match(pipeline,/const textoPdfUtil=text\.replace\(\/\\s\/g,""\)\.length>80&&\/\\bk\\s\*w\\s\*h\\b\/i\.test\(text\)/,"text-based PDFs are kept even when the field parser misses a value");
assert.match(pipeline,/if\(\(!textoPdfUtil\|\|ocrVisualNecessario\)&&window\.Tesseract\)\{/,"visual OCR also retries incomplete text-layer PDFs when the OCR engine is available");
assert.match(pipeline,/const ocrVisualNecessario=!leituraTextoPdf\|\|needsLocalInvoiceReview\(getWivoltaLocalSummary\(leituraTextoPdf\)\)/,"text-layer PDFs also run visual OCR when the local invoice parser cannot produce a structured result");
assert.match(pipeline,/Math\.min\(pdf\.numPages,20\)/,"visual OCR page count is bounded");
assert.match(pipeline,/wivoltaOcrScaleForPage\(page\)/,"OCR rendering targets ~2200px wide for scanned PDFs");
assert.match(html,/2200\/Math\.max\(1,base\.width\)/,"OCR scale target is explicit");
assert.match(pipeline,/preprocessCanvasForOcr\(canvas\)/,"OCR pages are greyscaled/contrast-stretched");
assert.match(pipeline,/worker\.recognize\(canvas\),remaining/,"each OCR page has a bounded recognition time");
assert.match(pipeline,/page\.render\(\{canvasContext:ctx,viewport\}\)\.promise,25000/,"PDF rendering has a timeout");
assert.doesNotMatch(pipeline,/prepararImagensFatura\(file,pdf\)/,"PDF pages are not eagerly rasterized before text extraction");
assert.match(pipeline,/A leitura demorou mais do que o esperado/,"OCR timeout has a clear manual fallback");
assert.match(pipeline,/nenhum consumo foi assumido como confirmado/,"failure never reports an unverified consumption as confirmed");
assert.doesNotMatch(pipeline,/OCR local: /,"no misleading progress label that can sit at a stale percentage");
assert.ok(pipeline.includes("const deadline=Date.now()+120000"),"total OCR deadline is bounded");
assert.match(pipeline,/const stalledWorker=worker;worker=null/,"a timed-out recognition terminates its worker immediately");
console.log("Mobile OCR pipeline: timeout and page budget checks passed.");

assert.match(html,/window\.wivoltaInvoiceFile=file/,"the current file is retained only for the local session");
assert.match(html,/id="ocr-openai-consent"/,"external AI recognition requires explicit consent checkbox");
assert.match(html,/if\(!consent\.checked\|\|!consentRecord\?\.accepted/,"AI call blocked without consent record");
assert.match(html,/Posso continuar sem esta análise/,"UI states AI analysis is optional");
assert.match(pipeline,/pageTexts\[p-1\]=pageText/,"all PDF pages are read locally");
assert.match(pipeline,/ocrPageTexts\[p-1\]=result\?\.data\?\.text/,"all visually OCRed pages stay in the local pipeline");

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

assert.match(html,/id="wivolta-local-review"/,"incomplete local readings open manual review");
assert.match(html,/needsLocalInvoiceReview\(localSummary\)/,"manual review is conditional on missing or ambiguous local data");
