const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync("index.html", "utf8");
const failures = [];
function count(re) { return [...html.matchAll(re)].length; }
for (const [label, re] of [
  ["DOCTYPE", /<!doctype\s+html\s*>/gi], ["<html>", /<html\b/gi],
  ["<head>", /<head\b/gi], ["</head>", /<\/head\s*>/gi],
  ["<body>", /<body\b/gi], ["</body>", /<\/body\s*>/gi]
]) {
  const found = count(re);
  if (found !== 1) failures.push("Estrutura: " + label + " aparece " + found + " vez(es), esperado 1");
}
const ids = new Map();
for (const match of html.matchAll(/\bid=["']([^"']+)["']/g)) {
  const id = match[1]; ids.set(id, (ids.get(id) || 0) + 1);
}
const duplicates = [...ids].filter(([, n]) => n > 1).map(([id, n]) => id + " (" + n + "x)");
if (duplicates.length) failures.push("IDs duplicados (" + duplicates.length + "): " + duplicates.slice(0, 30).join(", "));
const scriptTags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
let checked = 0, syntaxFailures = 0;
for (let i = 0; i < scriptTags.length; i++) {
  const attrs = scriptTags[i][1], source = scriptTags[i][2].trim();
  if (!source || /\btype=["'](?:application\/json|importmap)["']/i.test(attrs)) continue;
  try { new vm.Script(source, { filename: "index.html:inline-script-" + (i + 1) }); checked++; }
  catch (error) { syntaxFailures++; failures.push("Sintaxe script #" + (i + 1) + ": " + error.message); }
}
if (!checked) failures.push("Nenhum script JavaScript inline validado");

// A análise por IA deve ser opcional, surgir apenas quando há dados por completar
// e nunca enviar uma fatura sem consentimento explícito por documento.
if (!/details\\.open=false;/.test(html)) failures.push("A secção de IA não começa fechada");
if (!/Completar dados em falta \\(opcional\\)/.test(html)) failures.push("A secção de IA não está identificada como opcional");
if (!/aiDetails\\.hidden=!window\\.wivoltaNeedsAiReview/.test(html)) failures.push("A secção de IA não está condicionada a dados em falta");
if (!/aiDetails\\.open=window\\.wivoltaNeedsAiReview===true/.test(html)) failures.push("A secção de IA não abre automaticamente apenas quando necessária");
if (!/#ocr-openai-button\\{display:block!important\\}/.test(html)) failures.push("O botão de IA continua oculto por CSS");
if (!/if\\(!consent\\.checked\\|\\|!consentRecord\\?\\.accepted/.test(html)) failures.push("A chamada de IA não exige consentimento explícito");
const inputMatches = [...html.matchAll(/<input\b[^>]*\bid=["']fatura-input["'][^>]*>/gi)];
if (inputMatches.length !== 1) failures.push("Input fatura-input aparece " + inputMatches.length + " vez(es), esperado 1");
if (!/(?:addEventListener\s*\(\s*["']change["']|onchange\s*=)[^;]{0,500}processarFatura|processarFatura\s*\(\s*event\s*\)/s.test(html))
  failures.push("Não foi encontrada ligação explícita do input ao processador processarFatura");
console.log("Estrutura: " + (count(/<html\b/gi) === 1 ? "1 html" : count(/<html\b/gi) + " html"));
console.log("IDs: " + ids.size + " distintos; " + duplicates.length + " duplicados");
console.log("JavaScript: " + checked + " scripts válidos; " + syntaxFailures + " erros de sintaxe");
console.log("Input fatura: " + inputMatches.length + " elemento(s)");
if (failures.length) {
  console.error("VALIDAÇÃO FALHOU:\n- " + failures.join("\n- "));
  process.exitCode = 1;
} else {
  console.log("HTML validation: PASS");
}
