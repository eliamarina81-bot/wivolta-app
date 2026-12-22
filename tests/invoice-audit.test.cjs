"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const audit = require("../lib/invoice-audit.js");

test("concordância OCR + IA não é tratada como duplicação", () => {
  const result = audit.compareFieldSources(
    { simples: "332,00", gas_m3: "18" },
    { simples: 332, gas_m3: "18,0" }
  );
  assert.equal(result.find(x => x.campo === "simples").estado, "concordancia_ocr_ia");
  assert.equal(result.find(x => x.campo === "gas_m3").estado, "concordancia_ocr_ia");
});

test("discordâncias ficam visíveis e valores não são escolhidos automaticamente", () => {
  const result = audit.compareFieldSources({ simples: "332" }, { simples: "372" });
  assert.deepEqual(result.find(x => x.campo === "simples"), {
    campo: "simples", origem: "OCR+IA", estado: "discordancia_ocr_ia"
  });
});

test("campos exclusivos de OCR e IA têm estados diferentes", () => {
  const result = audit.compareFieldSources({ potencia: "6,9" }, { gas_escalao: "2" });
  assert.equal(result.find(x => x.campo === "potencia").estado, "ocr_only");
  assert.equal(result.find(x => x.campo === "gas_escalao").estado, "ai_only_pending");
});

test("dados pessoais e texto livre nunca entram na proveniência", () => {
  const result = audit.compareFieldSources({
    nif: "123456789", morada: "Rua Exemplo", cpe: "PT0000000000000000", titular: "Pessoa",
    fornecedor: "Galp", simples: "332"
  }, { nif: "987654321", observacoes: "texto integral da fatura", simples: "332" });
  assert.equal(result.some(x => ["nif", "morada", "cpe", "titular", "observacoes"].includes(x.campo)), false);
  assert.equal(result.find(x => x.campo === "fornecedor").estado, "ocr_only");
});

test("manifesto identifica páginas OCR que não foram enviadas em texto nem imagem", () => {
  const result = audit.summarizePageManifest({
    totalPages: 4, ocrPages: [1, 2, 3, 4], textPages: [1, 2, 4], imagePages: [1, 2, 4],
    imageDimensions: [{ page: 1, width: 900, height: 1200 }, { page: 5, width: 900, height: 1200 }]
  });
  assert.deepEqual(result.pages_with_ocr_but_not_sent, [3]);
  assert.deepEqual(result.pages_not_sent_to_either, [3]);
  assert.deepEqual(result.image_dimensions, [{ page: 1, width: 900, height: 1200 }]);
});

test("comparação entre execuções reporta apenas mudanças de estado em campos permitidos", () => {
  const first = { proveniencia_por_campo: [
    { campo: "simples", estado: "concordancia_ocr_ia" },
    { campo: "gas_m3", estado: "ai_only_pending" }
  ] };
  const second = { proveniencia_por_campo: [
    { campo: "simples", estado: "discordancia_ocr_ia" },
    { campo: "gas_m3", estado: "ai_only_pending" },
    { campo: "nif", estado: "discordancia_ocr_ia" }
  ] };
  assert.deepEqual(audit.compareRuns(first, second), [{
    campo: "simples", estado_execucao_1: "concordancia_ocr_ia", estado_execucao_2: "discordancia_ocr_ia"
  }]);
});

test("manifesto rejeita números de página fora do documento", () => {
  const result = audit.summarizePageManifest({
    totalPages: 3, ocrPages: [1, 4], textPages: [1, 2, 0], imagePages: [1, 2, 3]
  });
  assert.equal(result.page_numbers_valid, false);
  assert.equal(result.invalid_page_numbers, 2);
});

test("interface liga proveniência OCR/IA e manifesto sem guardar payloads", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
  assert.ok(html.includes('<script src="/lib/invoice-audit.js"></script>'));
  assert.ok(html.includes("compareFieldSources(auditOcrValues,auditAiValues)"));
  assert.ok(html.includes("summarizePageManifest"));
  assert.ok(html.includes("wivoltaOcrImagePages"));
  assert.equal(/writeFileSync|localStorage\.setItem\([^)]*invoiceAudit/i.test(html), false);
});
