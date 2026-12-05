const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const start = html.indexOf("async function verificarDisponibilidadeIA()");
assert.notEqual(start, -1, "invoice AI availability check must exist");
const end = html.indexOf("\nfunction getWivoltaLocalSummary", start);
assert.notEqual(end, -1, "availability function must have a clear boundary");
const fn = html.slice(start, end);

assert.match(fn, /response\.ok\s*&&\s*data\.enabled\s*!==\s*true/, "AI must remain blocked unless health endpoint confirms enabled");
assert.match(fn, /button\.style\.display\s*=\s*"block"\s*;\s*button\.disabled\s*=\s*false/, "enabled AI action must be made visible and enabled");
assert.match(fn, /button\.disabled\s*=\s*true/, "AI action must remain disabled when provider is unavailable");
console.log("Invoice AI UI availability tests: PASS (3 checks)");
