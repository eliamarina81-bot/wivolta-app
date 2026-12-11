/* Wivolta invoice audit helpers.
 * Pure, side-effect-free helpers. No filesystem, network, document text or image payloads.
 * Only an explicit allowlist of non-identifying invoice fields is eligible for provenance logs.
 */
(function (root) {
  "use strict";

  const SAFE_FIELDS = new Set([
    "fornecedor", "tarifa", "potencia", "periodo_inicio", "periodo_fim",
    "simples", "fora", "vazio", "cheias", "ponta", "gas", "gas_m3",
    "gas_pcs_kwh_m3", "gas_escalao", "total_fatura", "preco_simples",
    "preco_fora_vazio", "preco_vazio", "preco_cheias", "preco_ponta",
    "preco_gas_kwh", "termo_fixo_dia", "termo_fixo_gas_dia",
    "consumo_anual_simples", "consumo_anual_fora", "consumo_anual_vazio",
    "consumo_anual_cheias", "consumo_anual_ponta", "consumo_anual_gas",
    "iva_incluido", "fim_desconto", "fim_fidelizacao", "fidelizacao_condicoes"
  ]);

  const NUMERIC_FIELDS = new Set([
    "potencia", "simples", "fora", "vazio", "cheias", "ponta", "gas",
    "gas_m3", "gas_pcs_kwh_m3", "gas_escalao", "total_fatura",
    "preco_simples", "preco_fora_vazio", "preco_vazio", "preco_cheias",
    "preco_ponta", "preco_gas_kwh", "termo_fixo_dia", "termo_fixo_gas_dia",
    "consumo_anual_simples", "consumo_anual_fora", "consumo_anual_vazio",
    "consumo_anual_cheias", "consumo_anual_ponta", "consumo_anual_gas"
  ]);

  function cleanValue(value) {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text ? text.slice(0, 100) : null;
  }

  function numericValue(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let text = String(value ?? "").trim().replace(/\s/g, "").replace(/€/g, "");
    if (!text) return null;
    if (text.includes(",") && text.includes(".")) {
      text = text.lastIndexOf(",") > text.lastIndexOf(".")
        ? text.replace(/\./g, "").replace(",", ".")
        : text.replace(/,/g, "");
    } else if (text.includes(",")) {
      text = text.replace(",", ".");
    }
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }

  function valuesEqual(field, left, right) {
    if (left === null || left === undefined || right === null || right === undefined) return false;
    if (NUMERIC_FIELDS.has(field)) {
      const a = numericValue(left), b = numericValue(right);
      return a !== null && b !== null && Math.abs(a - b) <= 0.000001;
    }
    return String(left).trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/\s+/g, " ") ===
      String(right).trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/\s+/g, " ");
  }

  function compareFieldSources(ocr = {}, ai = {}) {
    const fields = [];
    for (const field of SAFE_FIELDS) {
      const ocrValue = cleanValue(ocr[field]);
      const aiValue = cleanValue(ai[field]);
      if (ocrValue === null && aiValue === null) {
        fields.push({ campo: field, origem: "nenhuma", estado: "nao_identificado" });
      } else if (ocrValue !== null && aiValue === null) {
        fields.push({ campo: field, origem: "OCR", estado: "ocr_only" });
      } else if (ocrValue === null && aiValue !== null) {
        fields.push({ campo: field, origem: "IA", estado: "ai_only_pending" });
      } else if (valuesEqual(field, ocrValue, aiValue)) {
        fields.push({ campo: field, origem: "OCR+IA", estado: "concordancia_ocr_ia" });
      } else {
        fields.push({ campo: field, origem: "OCR+IA", estado: "discordancia_ocr_ia" });
      }
    }
    return fields;
  }

  function summarizePageManifest({ totalPages = 0, ocrPages = [], textPages = [], imagePages = [] } = {}) {
    const valid = value => Array.isArray(value)
      ? [...new Set(value.filter(n => Number.isInteger(n) && n >= 1 && n <= totalPages))].sort((a, b) => a - b)
      : [];
    const ocr = valid(ocrPages), text = valid(textPages), images = valid(imagePages);
    const relevant = [...new Set([...ocr, ...text, ...images])].sort((a, b) => a - b);
    return {
      total_pages: Number.isInteger(totalPages) && totalPages >= 0 ? totalPages : 0,
      ocr_pages: ocr,
      text_pages_sent: text,
      image_pages_sent: images,
      pages_not_sent_to_either: Array.from({ length: Math.max(0, totalPages) }, (_, i) => i + 1)
        .filter(page => !text.includes(page) && !images.includes(page)),
      pages_with_ocr_but_not_sent: ocr.filter(page => !text.includes(page) && !images.includes(page)),
      page_numbers_valid: [...ocr, ...text, ...images].every(page => page >= 1 && page <= totalPages)
    };
  }

  function compareRuns(first = {}, second = {}) {
    const a = new Map((Array.isArray(first.proveniencia_por_campo) ? first.proveniencia_por_campo : [])
      .filter(item => item && SAFE_FIELDS.has(item.campo)).map(item => [item.campo, item.estado]));
    const b = new Map((Array.isArray(second.proveniencia_por_campo) ? second.proveniencia_por_campo : [])
      .filter(item => item && SAFE_FIELDS.has(item.campo)).map(item => [item.campo, item.estado]));
    const keys = [...new Set([...a.keys(), ...b.keys()])].sort();
    return keys.filter(key => a.get(key) !== b.get(key)).map(key => ({
      campo: key, estado_execucao_1: a.get(key) || "ausente", estado_execucao_2: b.get(key) || "ausente"
    }));
  }

  const api = { SAFE_FIELDS, compareFieldSources, summarizePageManifest, compareRuns, valuesEqual };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WivoltaInvoiceAudit = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
