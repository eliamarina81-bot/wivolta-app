const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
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

assert.match(html, /prepararImagensFatura\(file,pdf,2,900,\[2,3\]\)/, "external vision must receive only PDF pages 2 and 3");
assert.match(html, /window\.wivoltaOcrTextForAI=pageTexts\.slice\(1,3\)/, "external AI text must be limited to PDF pages 2 and 3");
assert.match(html, /const raw=window\.wivoltaOcrTextForAI\|\|""/, "AI must not fall back to the full invoice OCR text");
assert.match(html, /else images=\[\]/, "single-page image uploads must not send the raw image externally");
assert.doesNotMatch(html, /prepararImagensFatura\(file,pdf,8,900\)/, "AI must not send the first eight raw PDF pages");

console.log("Invoice AI UI availability and page-privacy tests: PASS (10 checks)");
