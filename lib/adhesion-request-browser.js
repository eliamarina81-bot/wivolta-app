"use strict";

const digits = value => String(value ?? "").replace(/\D/g, "");
const text = value => String(value ?? "").trim();
const number = value => value === null || value === undefined || value === "" ? null : Number(String(value).replace(",", "."));

function validNif(value) {
  const nif=digits(value);
  if(!/^\d{9}$/.test(nif) || !/^[1235689]/.test(nif)) return false;
  const sum=nif.slice(0,8).split("").reduce((acc,d,i)=>acc+Number(d)*(9-i),0);
  const control=11-(sum%11);
  return Number(nif[8])===(control>=10?0:control);
}
function validPortugueseIban(value) {
  const iban=text(value).replace(/\s+/g,"").toUpperCase();
  if(!/^PT50\d{21}$/.test(iban)) return false;
  const rearranged=iban.slice(4)+iban.slice(0,4);
  const expanded=[...rearranged].map(c=>/[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c).join("");
  let remainder=0;
  for(let i=0;i<expanded.length;i+=7) remainder=Number(String(remainder)+expanded.slice(i,i+7))%97;
  return remainder===1;
}
function validEmail(value){return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(value));}
function validPortugueseMobile(value) {
  const raw=text(value).replace(/[\s().-]/g,"");
  return /^(?:\+351)?9[1236]\d{7}$/.test(raw);
}
function normaliseSupplyType(snapshot) {
  const hasElec=Boolean(snapshot?.eletricidade || snapshot?.potencia || snapshot?.potenciaKva);
  const hasGas=Boolean(snapshot?.gas || snapshot?.gasEscalao || snapshot?.gas_escalao);
  return hasElec&&hasGas?"dual":hasElec?"electricidade":hasGas?"gas":null;
}
function contractData(snapshot) {
  const e=snapshot?.eletricidade||{};
  const g=snapshot?.gas||{};
  return {
    cpe:text(snapshot?.cpe||snapshot?.CPE)||null,
    cui:text(snapshot?.cui||snapshot?.CUI)||null,
    potenciaKva:number(e.potenciaKva??snapshot?.potencia),
    cicloHorario:text(e.ciclo||snapshot?.tarifa)||null,
    escalaoGas:number(g.escalao??snapshot?.gasEscalao??snapshot?.gas_escalao),
    comercializadorAtual:text(snapshot?.fornecedor||snapshot?.comercializadorAtual)||null
  };
}
function buildAdhesionRequest({invoiceConfirmed=false,confirmedSnapshot,selectedOffer,holder={},consentRGPD=false,ibanRequired=false,now}={}) {
  const errors=[];
  if(invoiceConfirmed!==true || !confirmedSnapshot || typeof confirmedSnapshot!=="object") errors.push("É necessária uma fatura confirmada manualmente.");
  if(!selectedOffer || typeof selectedOffer!=="object" || selectedOffer.real!==true || !text(selectedOffer.id) || !text(selectedOffer.comercializador) || !["electricidade","gas","dual"].includes(selectedOffer.tipo))
    errors.push("Seleciona uma oferta real e identificada no comparador antes de iniciar a adesão.");
  const supplyType=normaliseSupplyType(confirmedSnapshot);
  if(!supplyType) errors.push("Não foi possível identificar o tipo de fornecimento no retrato confirmado.");
  if(selectedOffer?.tipo && supplyType && selectedOffer.tipo!==supplyType) errors.push("A oferta selecionada não corresponde ao tipo de fornecimento da fatura.");
  const contract=contractData(confirmedSnapshot||{});
  if(supplyType==="electricidade"||supplyType==="dual"){
    if(!/^PT\d{16}[A-Z]{2}$/.test(contract.cpe||"") || contract.cpe.slice(2,3)!=="0") errors.push("CPE em falta ou com formato inválido.");
    if(!(contract.potenciaKva>0)) errors.push("Potência contratada inválida ou em falta.");
    if(!["simples","bi-horario","tri-horario","bihorario","trihorario"].includes((contract.cicloHorario||"").toLowerCase().replace(/á/g,"a"))) errors.push("Ciclo horário em falta ou inválido.");
  }
  if(supplyType==="gas"||supplyType==="dual"){
    if(!/^PT\d{16}[A-Z]{2}$/.test(contract.cui||"") || contract.cui.slice(2,3)!=="1") errors.push("CUI em falta ou com formato inválido.");
    if(!(contract.escalaoGas>0)) errors.push("Escalão de gás em falta ou inválido.");
  }
  if(!contract.comercializadorAtual) errors.push("Comercializador atual em falta no retrato confirmado.");
  if(!text(selectedOffer?.comercializador)) errors.push("Comercializador de destino em falta.");
  const name=text(holder.nome),nif=text(holder.nif),email=text(holder.email),phone=text(holder.telemovel),address=text(holder.morada),iban=text(holder.iban);
  if(name.length<5 || !/\p{L}{2,}\s+\p{L}{2,}/u.test(name)) errors.push("Indica o nome completo do titular.");
  if(!validNif(nif)) errors.push("NIF português inválido.");
  if(!validEmail(email)) errors.push("Endereço de e-mail inválido.");
  if(!validPortugueseMobile(phone)) errors.push("Telemóvel português inválido.");
  if(address.length<8) errors.push("Morada completa em falta.");
  if(ibanRequired&&!validPortugueseIban(iban)) errors.push("IBAN português inválido ou em falta.");
  if(consentRGPD!==true) errors.push("O consentimento RGPD é obrigatório antes de submeter o pedido.");
  if(errors.length) return {status:"blocked",errors,request:null};
  const createdAt=now instanceof Date?now.toISOString():text(now)||null;
  return {status:"ready_to_submit",errors:[],request:{
    estado:"Rascunho",
    submetidoEm:createdAt,
    titular:{nome:name,nif:digits(nif),email,telemovel:phone,morada:address,iban:iban?text(iban).replace(/\s+/g,"").toUpperCase():null},
    contrato:{tipo:supplyType,...contract},
    ofertaDestino:{id:text(selectedOffer.id),comercializador:text(selectedOffer.comercializador),plano:text(selectedOffer.plano)||null,tipo:selectedOffer.tipo},
    consentimento:{rgpd:true,aceiteEm:createdAt}
  }};
}
window.WivoltaAdhesionRequest={validNif,validPortugueseIban,validEmail,validPortugueseMobile,buildAdhesionRequest};
