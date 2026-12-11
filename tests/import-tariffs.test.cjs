const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "api", "import-tariffs.js"), "utf8");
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
  potencia_kva: "", escalao_gas: "1", consumo_anual_min_kwh: "", consumo_anual_max_kwh: "",
  termo_fixo_eur_dia_sem_iva: "0.0917", termo_fixo_eur_dia_com_iva: "",
  preco_simples_sem_iva: "", preco_simples_com_iva: "", preco_fora_vazio_sem_iva: "",
  preco_fora_vazio_com_iva: "", preco_vazio_sem_iva: "", preco_vazio_com_iva: "",
  preco_cheias_sem_iva: "", preco_cheias_com_iva: "", preco_ponta_sem_iva: "",
  preco_ponta_com_iva: "", preco_gas_kwh_sem_iva: "0.1048", preco_gas_kwh_com_iva: "",
  desconto: "Preço base; sem desconto aplicado", duracao_desconto: "Campanha de adesão até 2026-12-31; descontos válidos 12 meses após ativação",
  fidelizacao: "", debito_direto: "não", fatura_eletronica: "", validade_inicio: "2026-10-01",
  validade_fim: "2026-12-31", fonte_pagina: "Tabela Galp Casa & Estrada, páginas 6-7", observacoes: "Escalão 1: 0-220 m3/ano; IVA acresce; preço inclui acesso às redes."
};

test("importador aceita JSON simples do modelo gratuito e preserva campos de gás", async () => {
  const oldKey = process.env.OPENROUTER_API_KEY;
  const oldFetch = global.fetch;
  process.env.OPENROUTER_API_KEY = "test-key";
  let request;
  global.fetch = async (url, options) => {
    request = { url: String(url), body: JSON.parse(options.body) };
    return { ok: true, status: 200, text: async () => JSON.stringify({
      model: "test-free-vision",
      choices: [{ message: { content: JSON.stringify({ tarifas: [gasRow] }) } }]
    }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { text: "Galp Casa & Estrada — gás natural, escalão 1, preço base 0,1048 €/kWh." } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.tarifas.length, 1);
    assert.equal(res.payload.tarifas[0].energia, "gas");
    assert.equal(res.payload.tarifas[0].escalao_gas, "1");
    assert.equal(res.payload.tarifas[0].preco_gas_kwh_sem_iva, "0.1048");
    assert.equal(res.payload.tarifas[0].termo_fixo_eur_dia_sem_iva, "0.0917");
    assert.equal(Object.hasOwn(request.body, "response_format"), false, "não força JSON Schema no modelo gratuito");
    const prompt = request.body.messages[1].content[0].text;
    for (const field of ["escalao_gas", "preco_gas_kwh_sem_iva", "termo_fixo_eur_dia_sem_iva", "validade_fim", "fonte_pagina"]) {
      assert.ok(prompt.includes(field), "prompt deve pedir " + field);
    }
    assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
  } finally {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = oldKey;
  }
});

test("importador rejeita resposta JSON inválida sem guardar dados", async () => {
  const oldKey = process.env.OPENROUTER_API_KEY;
  const oldFetch = global.fetch;
  process.env.OPENROUTER_API_KEY = "test-key";
  let calls = 0;
  global.fetch = async () => {
    calls++;
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "não é JSON" } }] }) };
  };
  try {
    const res = await invoke({ method: "POST", body: { text: "preçário de gás" } });
    assert.equal(res.statusCode, 502);
    assert.equal(res.payload.tarifas, undefined);
    assert.equal(calls, 1);
  } finally {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = oldKey;
  }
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
console.log("Tariff importer tests: PASS");
