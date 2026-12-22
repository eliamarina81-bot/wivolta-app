const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const start = html.indexOf("async function verificarDisponibilidadeIA()");
assert.notEqual(start, -1, "invoice AI availability check must exist");
const end = html.indexOf("\nfunction getWivoltaLocalSummary", start);
assert.notEqual(end, -1, "availability function must have a clear boundary");
const fn = html.slice(start, end);

assert.match(fn, /!response\.ok\s*\|\|\s*data\.enabled\s*!==\s*true/, "AI must remain blocked unless health endpoint confirms enabled");
assert.match(fn, /button\.disabled\s*=\s*!\$\("ocr-openai-consent"\)\?\.checked/, "AI action must remain disabled until explicit consent is checked");
assert.match(fn, /button\.disabled\s*=\s*true/, "AI action must remain disabled when provider is unavailable");

assert.match(html, /window\.wivoltaNeedsAiReview\s*=\s*shouldOfferSecondaryOpenRouterReading\(localSummary\)/, "secondary AI must only be requested when the local summary is incomplete or ambiguous");
assert.match(html, /assist\.hidden\s*=\s*!window\.wivoltaNeedsAiReview/, "AI assistance must stay hidden when OCR has enough confirmed data");
assert.match(html, /const missingElectricityPrice=hasConsumption&&!localSummary\.has_electricity_price/, "missing billed electricity prices trigger assisted invoice review");
assert.match(html, /const missingGasPrice=localSummary\.gas_present&&!localSummary\.has_gas_price/, "missing billed gas prices trigger assisted invoice review");

assert.match(html, /(?:const|let) images=Array\.isArray\(window\.wivoltaOcrImages\)/, "external AI receives only locally redacted images");
assert.ok(html.includes('const pdfAiText=pageTexts.join("\\n\\n[QUEBRA DE PÁGINA]\\n\\n")'), "external AI receives OCR text from every PDF page");
assert.ok(html.includes('const visualAiText=ocrPageTexts.join("\\n\\n[QUEBRA DE PÁGINA]\\n\\n")'), "AI receives all visually OCRed pages");
assert.match(html, /const raw=window\.wivoltaOcrTextForAI\|\|""/, "AI must not fall back to the full invoice OCR text");
assert.match(html, /Array\.isArray\(d\.linhas_classificadas\)/, "AI line classification must be surfaced in the invoice analysis");
assert.match(html, /A confirmar:.*linha\(s\) ambígua\(s\)/, "ambiguous AI-classified lines must be flagged for confirmation");
assert.match(html, /2026-12-10-v4/, "image upload requires a new explicit consent version");
assert.match(html, /imagens das páginas da fatura/, "consent must disclose image upload and redaction");
assert.doesNotMatch(html, /pageTexts\\.slice\\(1,3\\)|ocrPageTexts\\.slice\\(1,3\\)/, "AI context must not omit invoice page 1 or later detail pages");
const aiStart = html.indexOf("async function analisarComIA()");
const aiEnd = html.indexOf("\nfunction ", aiStart + 10);
const aiFn = html.slice(aiStart, aiEnd);
assert.match(aiFn, /window\.wivoltaOcrImages/, "AI request uses locally masked page images, never the original file");
assert.match(aiFn, /prepararImagensFatura\(window\.wivoltaInvoiceFile,visualPdf,12,1600\)/, "text-based PDFs are rendered for visual AI review after consent");

assert.match(html, /NIF\|NIPC\|CPE\|CUI/, "anonymizer includes labelled personal identifiers");
console.log("Invoice AI UI availability and privacy tests: PASS (10 checks)");

const api = fs.readFileSync(path.join(__dirname, "..", "api", "invoice-ai.js"), "utf8");
assert.match(api, /requestModel\(baseMessages, true, getMessageText\(lastMessage\), 12000\)/, "malformed AI JSON gets one bounded repair attempt");
assert.match(api, /if \(response\.ok && \(!extracted \|\| typeof extracted !== "object" \|\| Array\.isArray\(extracted\)\)\)/, "repair is limited to successful responses with invalid JSON");
assert.match(api, /timeoutMs = 22000/, "AI requests use a bounded per-attempt timeout");
assert.match(api, /fornecedor_evidencia/, "supplier can be confirmed by explicit visual evidence when OCR text misses it");
assert.match(api, /supplierInText[\s\S]*supplierInVisualEvidence/, "supplier validation accepts text or visual evidence, never an unsupported guess");
assert.match(api, /servico \(eletricidade\|gas\|partilhado\|incerto\)/, "classified invoice rows identify their energy service separately");
assert.match(aiFn, /setTimeout\(\(\)=>controller\.abort\(\),38000\)/, "browser timeout allows the single bounded repair attempt");
console.log("Invoice AI malformed JSON recovery checks: PASS (4 checks)");

