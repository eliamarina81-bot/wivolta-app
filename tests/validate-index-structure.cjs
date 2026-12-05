const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8");

function count(re) { return [...html.matchAll(re)].length; }
for (const [label, re] of [
  ["DOCTYPE", /<!doctype\\s+html\\s*>/gi],
  ["<html>", /<html\\b/gi],
  ["<head>", /<head\\b/gi],
  ["</head>", /<\\/head\\s*>/gi],
  ["<body>", /<body\\b/gi],
  ["</body>", /<\\/body\\s*>/gi]
]) {
  const found = count(re);
  assert.equal(found, 1, `Estrutura HTML: esperado 1 ${label}, encontrado(s) ${found}`);
}

const ids = new Map();
for (const match of html.matchAll(/\\bid=["']([^"']+)["']/g)) {
  const id = match[1];
  ids.set(id, (ids.get(id) || 0) + 1);
}
const duplicates = [...ids].filter(([, n]) => n > 1).map(([id, n]) => `${id} (${n}x)`);
assert.deepEqual(duplicates, [], `IDs HTML duplicados: ${duplicates.join(", ")}`);

const scriptTags = [...html.matchAll(/<script\\b([^>]*)>([\\s\\S]*?)<\\/script\\s*>/gi)];
assert.ok(scriptTags.length > 0, "Não foram encontrados scripts inline");
let checked = 0;
for (let i = 0; i < scriptTags.length; i++) {
  const attrs = scriptTags[i][1];
  const source = scriptTags[i][2].trim();
  if (!source || /\\btype=["'](?:application\\/json|importmap)["']/i.test(attrs)) continue;
  try {
    new vm.Script(source, { filename: `index.html:inline-script-${i + 1}` });
    checked++;
  } catch (error) {
    throw new Error(`Sintaxe inválida no script inline #${i + 1}: ${error.message}`);
  }
}
assert.ok(checked > 0, "Nenhum script JavaScript inline foi validado");

const inputMatches = [...html.matchAll(/<input\\b[^>]*\\bid=["']fatura-input["'][^>]*>/gi)];
assert.equal(inputMatches.length, 1, `Esperado um único input fatura-input; encontrados ${inputMatches.length}`);
assert.match(html, /(?:addEventListener\\s*\\(\\s*["']change["']|onchange\\s*=)[^;]{0,500}processarFatura|processarFatura\\s*\\(\\s*event\\s*\\)/s,
  "O input de fatura deve continuar ligado ao processador");
console.log(`HTML validation: PASS — 1 documento, ${ids.size} IDs únicos, ${checked} scripts JavaScript válidos e input de fatura ligado.`);
