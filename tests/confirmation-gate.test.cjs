"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("index.html", "utf8")+"<script>"+require("node:fs").readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const start = html.indexOf("function createWivoltaConfirmationGate(");
const end = html.indexOf("\nlet wivoltaConfirmationGate=null;", start);
assert.ok(start >= 0 && end > start, "confirmation gate must exist in index.html");
assert.doesNotMatch(html.slice(start,end), /confirmedSnapshot|serializedSnapshot/, "confirmation state must not depend on comparing serialized field values");
assert.match(html, /field\.addEventListener\("input",event=>\{if\(event\.isTrusted\)/, "only trusted human input events invalidate the confirmation");
const source = html.slice(start, end);

function setup() {
  const values = {
    "ocr-fornecedor": "Endesa",
    "ocr-potencia": "6.90",
    "ocr-tarifa": "simples",
    "ocr-simples": "711",
    "ocr-periodo-inicio": "2026-11-01",
    "ocr-periodo-fim": "2026-11-30",
    "ocr-total-fatura": "149.32",
    "ocr-tarifa-social": "nao",
    "ocr-fidelizacao": "nao"
  };
  const listeners = {};
  const elements = new Proxy({}, {
    get(_target, id) {
      if (!listeners[id]) listeners[id] = {};
      return {
        get value() { return values[id] ?? ""; },
        set value(value) { values[id] = String(value); },
        addEventListener(type, callback) { listeners[id][type] = callback; },
        setAttribute() {},
        checked: id === "ocr-confirmar" ? true : false,
        disabled: false
      };
    }
  });
  const window = { wivoltaInvoiceFileLoaded: true };
  const context = { window, $: id => elements[id], JSON, Number, String, Object, Set };
  vm.createContext(context);
  vm.runInContext(source + "\nthis.createWivoltaConfirmationGate=createWivoltaConfirmationGate;", context);
  const checkbox = { checked: true };
  const button = { disabled: true, setAttribute() {} };
  const gate = context.createWivoltaConfirmationGate({ confirmCheckboxEl: checkbox, compareButtonEl: button });
  checkbox.checked = true; // utilizador assinala a confirmação depois de carregar a fatura
  return { values, listeners, gate, button, checkbox };
}

test("Endesa: 711 kWh, 6.90 kVA e 149,32 € — normalização numérica não exige nova confirmação", () => {
  const { values, gate, button } = setup();
  assert.equal(gate.confirmManually(), true);
  // O browser normaliza o valor de um input numérico sem edição do utilizador.
  values["ocr-potencia"] = "6.9";
  assert.equal(gate.canProceedToCompare(), true);
  assert.equal(gate.isInvoiceConfirmed(), true);
  assert.equal(button.disabled, false);
  assert.equal(gate.getConfirmedSnapshot().simples, "711");
});

test("uma alteração real de um valor após confirmação continua a bloquear a comparação", () => {
  const { values, gate } = setup();
  assert.equal(gate.confirmManually(), true);
  values["ocr-simples"] = "712";
  // A edição humana dispara o listener confiável e invalida explicitamente.
  gate.invalidateOnDataChange("Os dados foram editados manualmente.");
  assert.equal(gate.canProceedToCompare(), false);
  assert.equal(gate.isInvoiceConfirmed(), false);
});

test("Tarifa Social e fidelização identificadas não bloqueiam a comparação após confirmação",()=>{
  const {values,gate,button,checkbox}=setup();
  values["ocr-tarifa-social"]="sim";
  values["ocr-fidelizacao"]="sim";
  checkbox.checked=true;
  assert.equal(gate.confirmManually(),true);
  assert.equal(gate.canProceedToCompare(),true);
  assert.equal(gate.isComparisonAllowed(),true);
  assert.equal(button.disabled,false);
});


test("alterações automáticas internas após confirmação não exigem reconfirmação",()=>{
  const {values,gate}=setup();
  assert.equal(gate.confirmManually(),true);
  values["ocr-gas-m3"]="18";
  values["ocr-gas-pcs"]="11.11";
  assert.equal(gate.canProceedToCompare(),true);
  assert.equal(gate.isInvoiceConfirmed(),true);
  assert.equal(gate.getConfirmedSnapshot().gasM3,"18");
});
