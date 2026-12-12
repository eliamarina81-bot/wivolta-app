"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {validNif,validPortugueseIban,buildAdhesionRequest}=require("../lib/adhesion-request.cjs");
const holder={nome:"Maria Silva",nif:"245123458",email:"maria@example.pt",telemovel:"+351 912345678",morada:"Rua Central 12, 2300-123 Tomar"};
const offer={id:"oferta-real-123",real:true,comercializador:"Comercializador Real",plano:"Plano Base",tipo:"dual"};
const dual={fornecedor:"Fornecedor Atual",cpe:"PT0002000123456789AB",cui:"PT1002000123456789AB",eletricidade:{potenciaKva:6.9,ciclo:"simples"},gas:{escalao:2}};
const elec={fornecedor:"Fornecedor Atual",cpe:"PT0002000123456789AB",potencia:"6.9",tarifa:"Simples"};
const gas={fornecedor:"Fornecedor Atual",cui:"PT1002000123456789AB",gasEscalao:"2"};
const validHolder={...holder,nif:"245123458"};
const electricOffer={...offer,tipo:"electricidade"};
const gasOffer={...offer,tipo:"gas"};
const dualOffer={...offer,tipo:"dual"};
test("NIF português valida dígito de controlo",()=>{assert.equal(validNif("245123458"),true);assert.equal(validNif("245123457"),false);});
test("eletricidade herda CPE, potência, ciclo e comercializador atual",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:elec,selectedOffer:electricOffer,holder:validHolder,consentRGPD:true});assert.equal(r.status,"ready_to_submit");assert.equal(r.request.contrato.cpe,elec.cpe);assert.equal(r.request.contrato.potenciaKva,6.9);assert.equal(r.request.contrato.cicloHorario,"Simples");assert.equal(r.request.contrato.comercializadorAtual,"Fornecedor Atual");assert.equal(r.request.estado,"Pedido registado");});
test("gás herda CUI e escalão",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:gas,selectedOffer:gasOffer,holder:validHolder,consentRGPD:true});assert.equal(r.status,"ready_to_submit");assert.equal(r.request.contrato.cui,gas.cui);assert.equal(r.request.contrato.escalaoGas,2);});
test("dual herda CPE, CUI, potência, ciclo e escalão",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffer:dualOffer,holder:validHolder,consentRGPD:true});assert.equal(r.status,"ready_to_submit");assert.equal(r.request.contrato.cpe,dual.cpe);assert.equal(r.request.contrato.cui,dual.cui);assert.equal(r.request.contrato.potenciaKva,6.9);assert.equal(r.request.contrato.escalaoGas,2);});
test("bloqueia NIF e IBAN inválidos quando IBAN é exigido",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffer:dualOffer,holder:{...validHolder,nif:"123456788",iban:"PT50000000000000000000000"},consentRGPD:true,ibanRequired:true});assert.equal(r.status,"blocked");assert.ok(r.errors.some(e=>e.includes("NIF")));assert.ok(r.errors.some(e=>e.includes("IBAN")));});
test("bloqueia sem consentimento RGPD",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffer:dualOffer,holder:validHolder});assert.equal(r.status,"blocked");assert.ok(r.errors.some(e=>e.includes("consentimento RGPD")));});
test("impede iniciar adesão sem oferta real selecionada",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,holder:validHolder,consentRGPD:true});assert.equal(r.status,"blocked");assert.ok(r.errors.some(e=>e.includes("oferta real")));});
test("IBAN português tem checksum mod-97",()=>{assert.equal(validPortugueseIban("PT50 0002 0123 1234 5678 9015 4"),true);assert.equal(validPortugueseIban("PT50 0002 0123 1234 5678 9015 5"),false);});
test("consentimento é falso por defeito e não há submissão automática",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffer:dualOffer,holder:validHolder});assert.equal(r.status,"blocked");assert.equal(r.request,null);});

test("bloqueia adesão quando falta o retrato confirmado da fatura",()=>{const r=buildAdhesionRequest({invoiceConfirmed:true,selectedOffer:dualOffer,holder:validHolder,consentRGPD:true});assert.equal(r.status,"blocked");assert.equal(r.request,null);assert.ok(r.errors.some(e=>e.includes("fatura confirmada manualmente")));});

test("dual: escolher só luz ou só gás não bloqueia",()=>{
 for(const offer of [electricOffer,gasOffer]){
  const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffer:offer,holder:validHolder,consentRGPD:true});
  assert.equal(r.status,"ready_to_submit",JSON.stringify(r.errors));
  assert.equal(r.request.ofertasDestino.length,1);
 }
});
test("dual: oferta luz + oferta gás em simultâneo",()=>{
 const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:dual,selectedOffers:[electricOffer,{...gasOffer,id:"oferta-gas-456"}],holder:validHolder,consentRGPD:true});
 assert.equal(r.status,"ready_to_submit",JSON.stringify(r.errors));
 assert.equal(r.request.ofertasDestino.length,2);
 assert.deepEqual(r.request.contrato.energiasAMudar.sort(),["electricidade","gas"]);
});
test("fatura só luz bloqueia oferta de gás",()=>{
 const r=buildAdhesionRequest({invoiceConfirmed:true,confirmedSnapshot:elec,selectedOffer:gasOffer,holder:validHolder,consentRGPD:true});
 assert.equal(r.status,"blocked");
});
