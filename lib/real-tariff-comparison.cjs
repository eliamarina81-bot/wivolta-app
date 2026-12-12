"use strict";

const finite = v => typeof v === "number" && Number.isFinite(v);
const nonNegative = v => finite(v) && v >= 0;
const normCycle = v => String(v || "").toLowerCase().replace(/á/g,"a").replace(/ó/g,"o").replace(/í/g,"i").replace(/-/g,"").replace(/_/g,"").replace(/\s/g,"");
function isoDate(value) {
  const s=String(value||"").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m=s.match(/^(\d{1,2})[\/. -](\d{1,2})[\/. -](\d{4})$/);
  return m?m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0"):null;
}
function daysBetween(start, end) {
  start=isoDate(start); end=isoDate(end);
  if (!start || !end) return null;
  const a = Date.parse(start + "T00:00:00Z"), b = Date.parse(end + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b-a)/86400000)+1;
}
function warning(code, message, offer) { return {status:"warning", code, message, offer:offer ? (offer.plano || offer.nome || offer.id || null) : null}; }
function dedupeWarnings(items) {
  const seen=new Set();
  return (Array.isArray(items)?items:[]).filter(item=>{
    const key=String(item?.message||item?.code||JSON.stringify(item));
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function validateInvoice(invoice) {
  const issues=[];
  if (!invoice || typeof invoice!=="object") return ["Retrato confirmado da fatura em falta."];
  const d=finite(invoice.periodo?.dias) && invoice.periodo.dias > 0
    ? invoice.periodo.dias
    : daysBetween(invoice.periodo?.inicio, invoice.periodo?.fim);
  if (!d) issues.push("Período da fatura inválido ou incompleto.");
  const e=invoice.eletricidade;
  const g=invoice.gas;
  if (e) {
    if (!finite(e.potenciaKva) || e.potenciaKva<=0) issues.push("Potência contratada (kVA) em falta ou inválida.");
    const c=normCycle(e.ciclo);
    if (!["simples","bihorario","trihorario"].includes(c)) issues.push("Opção horária de eletricidade em falta ou inválida.");
    const fields=c==="simples"?["simplesKwh"]:c==="bihorario"?["foraVazioKwh","vazioKwh"]:["pontaKwh","cheiasKwh","vazioKwh"];
    for(const f of fields) if(!nonNegative(e[f])) issues.push("Consumo de eletricidade em falta: "+f+".");
  }
  if (g) {
    if (!finite(g.escalao) || g.escalao<=0) issues.push("Escalão de gás em falta ou inválido.");
    if (!nonNegative(g.consumoKwh)) issues.push("Consumo de gás em kWh em falta.");
  }
  if (!e && !g) issues.push("A fatura não contém eletricidade nem gás.");
  return issues;
}
function calculateEnergy(kind, usage, tariff, days) {
  const issues=[];
  if (!tariff || !finite(tariff.termoFixoDia) || tariff.termoFixoDia<0) issues.push("Termo fixo diário em falta ou inválido.");
  const energyPrices=tariff||{};
  let energy=0;
  if(kind==="electricidade"){
    const cycle=normCycle(usage.ciclo), tc=normCycle(tariff?.ciclo);
    if(cycle!==tc) issues.push("Opção horária da oferta incompatível com a fatura.");
    if(!finite(usage.potenciaKva)|| (tariff?.potenciaKva!=null && tariff.potenciaKva!==usage.potenciaKva) ||
      (tariff?.potenciaMinKva!=null && usage.potenciaKva<tariff.potenciaMinKva) ||
      (tariff?.potenciaMaxKva!=null && usage.potenciaKva>tariff.potenciaMaxKva)) issues.push("Potência contratada (kVA) incompatível com a oferta.");
    if(cycle==="simples"){if(!nonNegative(energyPrices.precoSimples))issues.push("Preço simples em falta.");else energy=usage.simplesKwh*energyPrices.precoSimples;}
    else if(cycle==="bihorario"){if(!nonNegative(energyPrices.precoForaVazio)||!nonNegative(energyPrices.precoVazio))issues.push("Preços bi-horários em falta.");else energy=usage.foraVazioKwh*energyPrices.precoForaVazio+usage.vazioKwh*energyPrices.precoVazio;}
    else if(cycle==="trihorario"){if(!nonNegative(energyPrices.precoPonta)||!nonNegative(energyPrices.precoCheias)||!nonNegative(energyPrices.precoVazio))issues.push("Preços tri-horários em falta.");else energy=usage.pontaKwh*energyPrices.precoPonta+usage.cheiasKwh*energyPrices.precoCheias+usage.vazioKwh*energyPrices.precoVazio;}
    else issues.push("Opção horária da fatura não suportada.");
  } else {
    if(Number(tariff?.escalao)!==Number(usage.escalao)) issues.push("Escalão de gás incompatível com a oferta.");
    if(!nonNegative(tariff?.precoKwh)) issues.push("Preço de gás por kWh em falta.");
    else energy=usage.consumoKwh*tariff.precoKwh;
  }
  return {issues, energy, fixed:nonNegative(tariff?.termoFixoDia)?tariff.termoFixoDia*days:null};
}

function priceFor(invoice, tariff, days) {
  const issues=[];
  const base=invoice.ivaIncluido;
  if(typeof base!=="boolean" || typeof tariff.ivaIncluido!=="boolean" || base!==tariff.ivaIncluido)
    return {issues:["Base de IVA da oferta diferente ou não confirmada face à fatura."],cost:null};
  const invoiceType=invoice.eletricidade&&invoice.gas?"dual":invoice.eletricidade?"electricidade":"gas";
  if(tariff.tipo!==invoiceType) return {issues:["Tipo de fornecimento da oferta incompatível com a fatura."],cost:null};
  let energy=0,fixed=0;
  if(tariff.tipo==="electricidade" || tariff.tipo==="dual"){
    if(!invoice.eletricidade) issues.push("A fatura não contém eletricidade.");
    else {const r=calculateEnergy("electricidade",invoice.eletricidade,tariff.eletricidade,days);issues.push(...r.issues);energy+=r.energy;fixed+=r.fixed||0;}
  }
  if(tariff.tipo==="gas" || tariff.tipo==="dual"){
    if(!invoice.gas) issues.push("A fatura não contém gás natural.");
    else {const r=calculateEnergy("gas",invoice.gas,tariff.gas,days);issues.push(...r.issues);energy+=r.energy;fixed+=r.fixed||0;}
  }
  return {issues,cost:issues.length?null:{energia:energy,termoFixo:fixed,total:energy+fixed}};
}
function compareConfirmedInvoice(invoice, tariffs) {
  const inputIssues=validateInvoice(invoice);
  if(inputIssues.length) return {status:"insufficient_data",warnings:dedupeWarnings(inputIssues.map(m=>warning("INVOICE_DATA_MISSING",m))),results:[]};
  if(!Array.isArray(tariffs)||!tariffs.length) return {status:"no_compatible_tariff",warnings:[warning("NO_REAL_TARIFF","Não existem tarifas reais carregadas para comparar.")],results:[]};
  const days=finite(invoice.periodo?.dias)&&invoice.periodo.dias>0?invoice.periodo.dias:daysBetween(invoice.periodo?.inicio,invoice.periodo?.fim);
  const current=priceFor(invoice,invoice.tarifaAtual,days);
  const results=[],warnings=[];
  if(current.issues.length) warnings.push(...current.issues.map(m=>warning("CURRENT_TARIFF_INCOMPLETE",m)));
  for(const tariff of tariffs){
    if(!tariff || !["electricidade","gas","dual"].includes(tariff.tipo)) {warnings.push(warning("INVALID_TARIFF","Tarifa sem tipo válido.",tariff));continue;}
    const priced=priceFor(invoice,tariff,days);
    if(priced.issues.length){warnings.push(...priced.issues.map(m=>warning("INCOMPATIBLE_OR_INCOMPLETE_TARIFF",m,tariff)));continue;}
    if(!current.cost){
      warnings.push(warning("CURRENT_COST_UNAVAILABLE","Custo atual não calculado: faltam preços atuais confirmados na fatura. Apresentamos apenas o custo da oferta, sem poupança estimada.",tariff));
      results.push({tarifa:tariff,dias:days,custos:priced.cost,custoAtual:null,diferenca:null,poupanca:null});
      continue;
    }
    results.push({tarifa:tariff, dias:days, custos:priced.cost, custoAtual:current.cost,
      diferenca:Math.round((current.cost.total-priced.cost.total)*100)/100,
      poupanca:Math.round((current.cost.total-priced.cost.total)*100)/100});
  }
  results.sort((a,b)=>(a.diferenca!=null&&b.diferenca!=null)?b.diferenca-a.diferenca:a.custos.total-b.custos.total);
  return {status:results.length?"compared":"no_compatible_tariff",days,results,warnings:dedupeWarnings(warnings)};
}
function exposeConfirmedInvoiceSnapshot(raw, confirmed) {
  if(!confirmed) return {status:"unconfirmed",warning:"A fatura ainda não foi confirmada manualmente.",snapshot:null};
  const number=v=>{if(v===null||v===undefined||String(v).trim()==="")return null;const n=Number(String(v).replace(",","."));return Number.isFinite(n)?n:null;};
  const dateDays=daysBetween(raw.periodoInicio,raw.periodoFim);
  const cycle=String(raw.tarifa||"").toLowerCase().includes("tri")?"tri-horario":String(raw.tarifa||"").toLowerCase().includes("bi")?"bi-horario":"simples";
  const annualSimple=number(raw.anualSimples),annualOut=number(raw.anualFora),annualEmpty=number(raw.anualVazio),annualFull=number(raw.anualCheias),annualPeak=number(raw.anualPonta),annualGas=number(raw.anualGas);
  const annualElectricity=cycle==="simples"?annualSimple!==null:cycle==="bi-horario"?annualOut!==null&&annualEmpty!==null:annualPeak!==null&&annualFull!==null&&annualEmpty!==null;
  const hasGasEvidence=number(raw.gas)!==null||number(raw.gasM3)!==null||number(raw.gasPcs)!==null||number(raw.gasEscalao)!==null;
  const hasElectricityEvidence=number(raw.potencia)!==null||number(raw.simples)!==null||number(raw.fora)!==null||number(raw.vazio)!==null||number(raw.cheias)!==null||number(raw.ponta)!==null||annualElectricity;
  // Só usamos 365 dias quando existe histórico anual completo para todos os
  // fornecimentos identificados. Um valor anual de gás nunca pode apagar nem
  // transformar a eletricidade de uma fatura sem gás.
  // Gás apenas em m³/PCS/escalão (sem kWh) não bloqueia o modo anual da
  // eletricidade; só gás comparável em kWh exige histórico anual próprio.
  const annualMode=hasElectricityEvidence
    ? annualElectricity&&(annualGas!==null||number(raw.gas)===null)
    : hasGasEvidence&&annualGas!==null;
  const electricityUsage=annualMode
    ? (annualElectricity?{potenciaKva:number(raw.potencia),ciclo:cycle,simplesKwh:annualSimple,foraVazioKwh:annualOut,vazioKwh:annualEmpty,pontaKwh:annualPeak,cheiasKwh:annualFull}:null)
    : {potenciaKva:number(raw.potencia),ciclo:cycle,simplesKwh:number(raw.simples),foraVazioKwh:number(raw.fora),vazioKwh:number(raw.vazio),pontaKwh:number(raw.ponta),cheiasKwh:number(raw.cheias)};
  const gasKwh=annualMode?annualGas:number(raw.gas);
  // Só incluir gás quando o kWh faturado está explícito. m³, PCS e escalão
  // são dados úteis, mas não autorizam conversões nem bloqueiam eletricidade.
  // O gás só integra uma comparação quando consumo em kWh E escalão estão confirmados.
  // Sem escalão, mantém-se como dado pendente e não bloqueia a eletricidade.
  const gasTier=number(raw.gasEscalao);
  const gasComparable=gasKwh!==null&&gasTier!==null&&gasTier>0;
  const hasElectricity=Boolean(electricityUsage&&number(raw.potencia)>0);
  const comparisonDays=annualMode?365:dateDays;
  const iva=raw.ivaIncluido==="Sim"||raw.ivaIncluido==="sim"?true:raw.ivaIncluido==="Não"||raw.ivaIncluido==="Nao"||raw.ivaIncluido==="não"?false:null;
  const snapshot={periodo:{inicio:raw.periodoInicio||null,fim:raw.periodoFim||null,dias:comparisonDays},
    ivaIncluido:iva,
    eletricidade:hasElectricity?electricityUsage:null,
    gas:gasComparable?{consumoKwh:gasKwh,consumoM3:number(raw.gasM3),pcsKwhM3:number(raw.gasPcs),escalao:gasTier}:null,
    tarifaAtual:raw.tarifaAtual||{
      tipo:hasElectricity&&gasComparable?"dual":gasComparable?"gas":"electricidade",
      ivaIncluido:iva,
      eletricidade:{ciclo:cycle,potenciaKva:number(raw.potencia),precoSimples:number(raw.precoSimples),precoForaVazio:number(raw.precoFora),precoVazio:number(raw.precoVazio),precoCheias:number(raw.precoCheias),precoPonta:number(raw.precoPonta),termoFixoDia:number(raw.termoEletricidade)},
      gas:{escalao:number(raw.gasEscalao),precoKwh:number(raw.precoGas),termoFixoDia:number(raw.termoGas)}
    }};
  return {status:"confirmed",snapshot};
}

// Catálogo local (data/catalogo-ofertas.json): ofertas residenciais de
// eletricidade prontas para cálculo, preços-base sem IVA e sem descontos
// condicionais. Cada ciclo suportado vira uma tarifa do motor.
function mapCatalogOffers(catalog, powerKva, today) {
  const offers=Array.isArray(catalog?.offers)?catalog.offers:[];
  const day=today||new Date().toISOString().slice(0,10);
  const key=String(powerKva);
  const band=(bands)=>{const b=(bands||[]).find(b=>Array.isArray(b.powerBandKva)&&powerKva>=b.powerBandKva[0]-1e-9&&powerKva<=b.powerBandKva[1]+1e-9);return b||null;};
  const base=v=>(v&&typeof v==="object")?(finite(v.base)?v.base:null):(finite(v)?v:null);
  const tariffs=[];
  for(const o of offers){
    if(o.energy!=="electricity"||o.segment!=="residencial")continue;
    if(!String(o.calculationStatus||"").startsWith("ready"))continue;
    if(o.validFrom&&o.validFrom>day)continue;
    if(o.validUntil&&o.validUntil<day)continue;
    if(Array.isArray(o.powerKva)&&o.powerKva.length&&!o.powerKva.some(p=>Math.abs(p-powerKva)<1e-9))continue;
    const cycles={simple:"simples","bi-hourly":"bi-horario","tri-hourly":"tri-horario"};
    for(const t of (o.tariffs||[])){
      const ciclo=cycles[t]; if(!ciclo)continue;
      const daily=o.dailyPowerEurByTariff?.[t==="simple"?"simple":"biHourly"]?.[key] ?? o.dailyPowerEur?.[key];
      if(!finite(daily))continue;
      const e=o.energyEurKwh||{}, b=band(o.energyEurKwhByBand), bb=band(o.energyEurKwhBiHourlyByBand);
      const eletricidade={ciclo,potenciaMinKva:powerKva,potenciaMaxKva:powerKva,termoFixoDia:daily,
        precoSimples:base(e.simple)??b?.simple??null,
        precoForaVazio:base(e.biHourly?.outsidePeak)??bb?.outsidePeak??b?.outsidePeak??null,
        precoVazio:base(e.biHourly?.offPeak)??base(e.triHourly?.offPeak)??bb?.offPeak??b?.offPeak??null,
        precoCheias:base(e.triHourly?.full)??null,
        precoPonta:base(e.triHourly?.peak)??null};
      const ok=ciclo==="simples"?finite(eletricidade.precoSimples)
        :ciclo==="bi-horario"?finite(eletricidade.precoForaVazio)&&finite(eletricidade.precoVazio)
        :finite(eletricidade.precoPonta)&&finite(eletricidade.precoCheias)&&finite(eletricidade.precoVazio);
      if(!ok)continue;
      tariffs.push({id:o.id+"-"+t,tipo:"electricidade",plano:o.offer,comercializador:o.supplier,
        ivaIncluido:false,real:true,fonteDocumental:(o.sourceFiles||[]).join(", ")||"catálogo wivolta",eletricidade});
    }
  }
  return tariffs;
}
const api={daysBetween,validateInvoice,compareConfirmedInvoice,exposeConfirmedInvoiceSnapshot,mapCatalogOffers};
if(typeof module!=="undefined"&&module.exports) module.exports=api;
if(typeof globalThis!=="undefined") globalThis.WivoltaRealTariffComparison=api;
