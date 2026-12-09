const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "api", "invoice-ai.js"), "utf8");
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
let handlerPromise;
async function getHandler() {
  if (!handlerPromise) handlerPromise = import(moduleUrl).then(mod => mod.default);
  return handlerPromise;
}
const validConsent = { accepted: true, timestamp_iso: new Date().toISOString(), version: "2026-12-09-v2", purpose: "enviar apenas o texto extraído e anonimizado desta fatura a um serviço externo de IA para identificar consumos, preços e condições e preparar a comparação", submission_id: "test-submission-001" };

function responseMock() {
  return {
    statusCode: 200, headers: {}, payload: null,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    json(value) { this.payload = value; return value; }
  };
}
async function invoke(req) {
  const handler = await getHandler();
  const res = responseMock();
  await handler(req, res);
  return res;
}
function withKey(value = "test-key") {
  const old = { ai: process.env.OPENROUTER_API_KEY, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  if (value === null) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = value;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  return () => { for (const [key, val] of [["OPENROUTER_API_KEY",old.ai],["SUPABASE_URL",old.url],["SUPABASE_SERVICE_ROLE_KEY",old.key]]) { if (val === undefined) delete process.env[key]; else process.env[key] = val; } };
}

test("GET reports provider and whether the key is configured without exposing it", async () => {
  const restore = withKey("secret-test-value");
  try {
    const res = await invoke({ method: "GET" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.payload, { enabled: true, provider: "openrouter", mode: "free" });
    assert.equal(JSON.stringify(res.payload).includes("secret-test-value"), false);
  } finally { restore(); }
});

test("POST refuses requests without explicit consent", async () => {
  const restore = withKey();
  try {
    const res = await invoke({ method: "POST", body: { text: "fatura", consent: false } });
    assert.equal(res.statusCode, 403);
  } finally { restore(); }
});

test("POST returns 503 when the AI key is not configured", async () => {
  const restore = withKey(null);
  try {
    const res = await invoke({ method: "POST", body: { text: "fatura", consent: validConsent } });
    assert.equal(res.statusCode, 503);
  } finally { restore(); }
});

test("POST rejects an empty or invalid-image-only invoice", async () => {
  const restore = withKey();
  try {
    const empty = await invoke({ method: "POST", body: { consent: validConsent, text: "", images: [] } });
    assert.equal(empty.statusCode, 400);
    const invalid = await invoke({ method: "POST", body: { consent: validConsent, text: "", images: ["https://example.com/fatura.png", "data:image/svg+xml;base64,AAAA"] } });
    assert.equal(invalid.statusCode, 400);
    assert.match(invalid.payload.error, /Formato de imagem inválido/);
  } finally { restore(); }
});

test("POST blocks oversized text and oversized valid images", async () => {
  const restore = withKey();
  try {
    const longText = await invoke({ method: "POST", body: { consent: validConsent, text: "x".repeat(14001) } });
    assert.equal(longText.statusCode, 413);
    const largeImage = await invoke({ method: "POST", body: { consent: validConsent, images: ["data:image/png;base64," + "A".repeat(1300000)] } });
    assert.equal(largeImage.statusCode, 413);
  } finally { restore(); }
});

test("POST sends only valid images and returns structured extraction", async () => {
  const restore = withKey();
  const originalFetch = global.fetch;
  let sent;
  global.fetch = async (url, options) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    sent = { url, options };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        model: "test-model",
        choices: [{ message: { content: JSON.stringify({ fornecedor: "Galp", simples: "371", nif: "123456789" }) } }]
      })
    };
  };
  try {
    const res = await invoke({ method: "POST", body: {
      consent: validConsent, text: "Galp — Comercialização: Energia Simples 371 kWh",
      images: ["data:image/png;base64,AAAA"]
    } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.mode, "vision");
    assert.equal(res.payload.provider, "openrouter");
    assert.equal(res.payload.extracted.fornecedor, "Galp");
    assert.equal(res.payload.extracted.simples, "371");
    assert.equal(Object.hasOwn(res.payload.extracted, "nif"), false);
    assert.equal(sent.url, "https://openrouter.ai/api/v1/chat/completions");
    const request = JSON.parse(sent.options.body);
    const parts = request.messages[1].content;
    assert.equal(parts.filter(p => p.type === "image_url").length, 1);
    assert.equal(parts.find(p => p.type === "image_url").image_url.url, "data:image/png;base64,AAAA");
  } finally {
    global.fetch = originalFetch;
    restore();
  }
});

test("POST does not retry when OpenRouter returns invalid or truncated JSON", async () => {
  const restore = withKey();
  const originalFetch = global.fetch; let providerCalls = 0;
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    providerCalls++;
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: providerCalls === 1 ? '{"fornecedor":"Galp",' : 'resposta truncada' } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "fatura" } });
    assert.equal(res.statusCode, 502);
    assert.equal(providerCalls, 1);
  } finally { global.fetch = originalFetch; restore(); }
});

test("POST does not retry an OpenRouter HTTP format error", async () => {
  const restore = withKey();
  const originalFetch = global.fetch; let providerCalls = 0;
  const keys = ["fornecedor","potencia","tarifa","simples","fora","vazio","cheias","ponta","gas","preco_energia","preco_simples","preco_fora_vazio","preco_vazio","preco_cheias","preco_ponta","preco_gas_kwh","termo_fixo_dia","termo_fixo_gas_dia","periodo_fatura","periodo_inicio","periodo_fim","total_fatura","iva_incluido","fim_desconto","fim_fidelizacao","fidelizacao_condicoes","consumo_anual_simples","consumo_anual_fora","consumo_anual_vazio","consumo_anual_cheias","consumo_anual_ponta","consumo_anual_gas","confianca","observacoes"];
  const valid = Object.fromEntries(keys.map(key => [key, ""])); valid.fornecedor = "Galp"; valid.simples = "140,0"; valid.fora = "190";
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    providerCalls++;
    if (providerCalls === 1) return { ok: false, status: 502, text: async () => JSON.stringify({ error: { message: "response_format not supported" } }) };
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(valid) } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Fora de vazio 190 kWh; Vazio 140 kWh; gás 18 m³" } });
    assert.equal(res.statusCode, 502);
    assert.equal(providerCalls, 1);
    assert.equal(res.payload.extracted, undefined);
    /* A free router failure is surfaced; the client keeps the local reading. */
    // No second provider request is made.
  } finally { global.fetch = originalFetch; restore(); }
});

test("POST accepts markdown fences and explanatory text around a valid JSON object", async () => {
  const restore = withKey();
  const originalFetch = global.fetch; let providerCalls = 0;
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    providerCalls++;
    const content = 'Aqui está a extração:\n```json\n{"fornecedor":"Galp","simples":"140,0","gas":"","observacoes":"18 m³ não convertido"}\n```\nFim.';
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Galp — consumo simples 140,0 kWh; gás 18 m³" } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.extracted.fornecedor, "Galp");
    assert.equal(res.payload.extracted.simples, "140,0");
    assert.equal(res.payload.extracted.gas, "");
    assert.equal(providerCalls, 1);
  } finally { global.fetch = originalFetch; restore(); }
});

test("POST does not retry when OpenRouter returns HTTP 429 rate limiting", async () => {
  const restore = withKey();
  const originalFetch = global.fetch; let providerCalls = 0;
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    providerCalls++;
    return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: "rate limit" } }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "fatura" } });
    assert.equal(res.statusCode, 429);
    assert.equal(providerCalls, 1);
    assert.match(res.payload.error, /limite gratuito/);
  } finally { global.fetch = originalFetch; restore(); }
});

test("Unsupported methods return 405 and advertise allowed methods", async () => {
  const res = await invoke({ method: "PUT", body: {} });
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET, POST");
});

test("POST refuses AI processing when persistent consent storage is not configured", async () => {
  const restore = withKey();
  const old = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalFetch = global.fetch; let providerCalled = false;
  global.fetch = async (url) => { if (String(url).includes("openrouter.ai")) providerCalled = true; return { ok: true, status: 200, text: async () => "{}" }; };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Fatura de teste com texto suficiente" } });
    assert.equal(res.statusCode, 500);
    assert.equal(providerCalled, false);
  } finally { if (old !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = old; global.fetch = originalFetch; restore(); }
});

test("POST refuses AI processing when persistent consent insert fails", async () => {
  const restore = withKey();
  const originalFetch = global.fetch; let providerCalled = false;
  global.fetch = async (url) => { if (String(url).includes("/rest/v1/")) return { ok: false, status: 500, text: async () => "db error" }; providerCalled = true; return { ok: true, status: 200, text: async () => "{}" }; };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Fatura de teste com texto suficiente" } });
    assert.equal(res.statusCode, 500);
    assert.equal(providerCalled, false);
  } finally { global.fetch = originalFetch; restore(); }
});

test("POST revokes an accepted submission without requiring the AI provider key", async () => {
  const restore = withKey(null);
  const originalFetch = global.fetch; let request;
  global.fetch = async (url, options) => { request = { url, options }; return { ok: true, status: 204, text: async () => "" }; };
  try {
    const res = await invoke({ method: "POST", body: { action: "revoke", submission_id: "invoice-uuid-1" } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.revoked, true);
    assert.match(request.url, /submission_id=eq.invoice-uuid-1/);
    assert.match(request.url, /estado=eq.aceite/);
    assert.equal(JSON.parse(request.options.body).estado, "revogado");
    assert.ok(JSON.parse(request.options.body).revogado_em);
  } finally { global.fetch = originalFetch; restore(); }
});


test("POST returns structured discounts and multiple VAT rates without treating them as consumption", async () => {
  const restore = withKey();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    return { ok: true, status: 200, text: async () => JSON.stringify({ model: "test-model", choices: [{ message: { content: JSON.stringify({
      fornecedor: "Endesa", potencia: "6,90", tarifa: "bi-horário", fora: "320", vazio: "180",
      gas: "", gas_m3: "18", gas_pcs_kwh_m3: "11,11", gas_escalao: "2", total_fatura: "149,32", confianca: "alta",
      descontos: [{ descricao: "Campanha Happy", valor_eur: "-12,50", base_iva: "23%", certeza: "alta" }],\n      linhas_classificadas: [{ tipo: "consumo", descricao_curta: "Termo de Energia", quantidade: "459", unidade: "kWh", valor_total: "78,21", incluir_no_consumo: "sim", confianca: "alta", evidencia: "Termo de Energia 459 kWh" }, { tipo: "desconto", descricao_curta: "Desconto energia", valor_desconto: "-10,95", unidade: "EUR", incluir_no_consumo: "nao", confianca: "alta", evidencia: "-10,95 €" }],
      iva_detalhe: [{ taxa_percentagem: "23", base_tributavel_eur: "90,00", valor_iva_eur: "20,70" }, { taxa_percentagem: "6", base_tributavel_eur: "10,00", valor_iva_eur: "0,60" }]
    }) } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Endesa Happy Luz bi-horária 6,90 kVA fora de vazio 320 kWh vazio 180 kWh total 149,32 euros" } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.payload.extracted.descontos, [{ descricao: "Campanha Happy", valor_eur: "-12,50", base_iva: "23%", certeza: "alta" }]);\n    assert.equal(res.payload.extracted.linhas_classificadas.length, 2);\n    assert.equal(res.payload.extracted.linhas_classificadas[0].incluir_no_consumo, "sim");\n    assert.equal(res.payload.extracted.linhas_classificadas[1].valor_desconto, "-10,95");
    assert.equal(res.payload.extracted.iva_detalhe.length, 2);
    assert.equal(res.payload.extracted.iva_detalhe[1].taxa_percentagem, "6");
    assert.equal(res.payload.extracted.gas_m3, "18");
    assert.equal(res.payload.extracted.gas_pcs_kwh_m3, "11,11");
    assert.equal(res.payload.extracted.gas_escalao, "2");
    assert.equal(res.payload.extracted.fora, "320");
    assert.equal(res.payload.extracted.vazio, "180");
  } finally { global.fetch = originalFetch; restore(); }
});

test("low-confidence AI extraction cannot populate operational consumption or total fields", async () => {
  const restore = withKey();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/rest/v1/consentimentos_fatura")) return { ok: true, status: 201, text: async () => "" };
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify({
      fornecedor: "Endesa", potencia: "6,90", tarifa: "bi-horário", fora: "320", vazio: "180", total_fatura: "149,32", confianca: "baixa"
    }) } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { consent: validConsent, text: "Endesa fatura" } });
    assert.equal(res.statusCode, 200);
    for (const key of ["potencia", "tarifa", "fora", "vazio", "gas_m3", "gas_pcs_kwh_m3", "gas_escalao", "total_fatura"]) assert.equal(res.payload.extracted[key], "");
    assert.equal(res.payload.extracted.fornecedor, "Endesa");
  } finally { global.fetch = originalFetch; restore(); }
});
