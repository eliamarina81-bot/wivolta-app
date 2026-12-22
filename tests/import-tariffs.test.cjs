const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "api", "import-tariffs.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const moduleUrl = "data:text/javascript;base64," + Buffer.from(source).toString("base64");
let handlerPromise;
async function getHandler() {
  if (!handlerPromise) handlerPromise = import(moduleUrl).then(mod => mod.default);
  return handlerPromise;
}
function responseMock() {
  return { statusCode: 200, payload: null, headers: {},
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
const gasRow = {
  comercializador: "Galp", tarifa: "Casa & Estrada", energia: "gas", segmento: "residencial",
  escalao_gas: "1", termo_fixo_eur_dia_sem_iva: "0.0917",
  preco_gas_kwh_sem_iva: "0.1048", validade_fim: "2026-12-31",
  fonte_pagina: "Tabela Galp Casa & Estrada, páginas 6-7"
};

test("registo manual guarda linha confirmada para validação, sem serviço externo", async () => {
  const oldUrl = process.env.SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const oldFetch = global.fetch;
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), body: JSON.parse(options.body) };
    return { ok: true, status: 201, json: async () => [{ id: "row-1" }] };
  };
  try {
    const res = await invoke({ method: "POST", body: { action: "save", extracted: gasRow } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.saved, true);
    assert.equal(res.payload.estado, "aguarda_validacao");
    assert.match(request.url, /example\.supabase\.co\/rest\/v1\/importacoes_precarios/);
    assert.equal(request.body.origem, "introducao_manual");
    assert.equal(request.body.dados.preco_gas_kwh_sem_iva, "0.1048");
    assert.equal(request.body.dados.escalao_gas, "1");
  } finally {
    global.fetch = oldFetch;
    if (oldUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey;
  }
});

test("extração automática de preçário foi removida e não chama rede", async () => {
  const oldFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error("network must not be called"); };
  try {
    const res = await invoke({ method: "POST", body: { text: "preçário de gás", images: [] } });
    assert.equal(res.statusCode, 400);
    assert.match(res.payload.error, /Introduz e confirma os valores manualmente/);
    assert.equal(calls, 0);
    assert.doesNotMatch(source, /OpenRouter|openrouter|OPENROUTER/);
    assert.match(html, /id="tariff-add-row"/);
    assert.doesNotMatch(html, /id="tariff-analyse"|Analisar preçário com IA/);
  } finally { global.fetch = oldFetch; }
});

test("preçário Galp recuperado mantém escalões em m3 e não inventa conversão para kWh/ano", () => {
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "tariffs", "galp-casa-estrada-gas-2026-10-review.json"), "utf8"));
  assert.equal(file.estado, "aguarda_validacao_tecnica");
  assert.equal(file.importavel, false);
  assert.deepEqual(file.escaloes.map(x => [x.escalao, x.consumo_min_m3_ano, x.consumo_max_m3_ano]), [
    [1, 0, 220], [2, 221, 500], [3, 501, 1000], [4, 1001, 10000]
  ]);
  assert.equal(file.escaloes[0].preco_base_eur_kwh_sem_iva, 0.1048);
  assert.equal(file.escaloes[0].termo_fixo_base_eur_dia_sem_iva, 0.0917);
  assert.equal(file.conversao_m3_para_kwh_aplicada, false);
  assert.equal(file.validade_campanha_adesao_ate, "2026-12-31");
});
console.log("Manual tariff register tests: PASS");
