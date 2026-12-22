"use strict";

const finite = v => typeof v === "number" && Number.isFinite(v);
const nonNegative = v => finite(v) && v >= 0;
const normCycle = v => String(v || "").toLowerCase().replace(/á/g,"a").replace(/ó/g,"o").replace(/í/g,"i").replace(/-/g,"").replace(/_/g,"").replace(/\s/g,"");
// Fator padrão de conversão do gás natural em Portugal (PCS aproximado).
// Se a fatura indicar o PCS, esse valor tem prioridade.
const FATOR_CONVERSAO_GAS_M3_KWH_PADRAO=11.63;
// Tarifa social: desconto médio de referência ERSE (eletricidade jan/2026;
// gás out/2026-set/2027), sem taxas/impostos. Acompanha o cliente em
// qualquer comercializadora, por isso aplica-se a TODAS as ofertas quando
// a fatura/pessoa confirma que a tem NESSA energia. O custo atual tem de
// estar na mesma base: se for reconstruído de preços unitários pré-desconto
// (caso normal), leva o mesmo desconto; só não leva se o total da fatura
// já o refletir. Tarifa social do gás só existe nos escalões 1-2
// (<=500 m3/ano, ERSE): escalão >=3 nunca leva desconto social de gás,
// mesmo que a fatura dual tenha tarifa social na eletricidade.
const DESCONTO_TARIFA_SOCIAL={electricidade:0.338,gas:0.312};
function normalizarTarifaSocial(valor){
  if(valor===true)return "sim";
  if(valor===false)return "nao";
  const v=String(valor||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  if(["sim","s","yes","confirmada-sim","detetada","detectada"].includes(v))return "sim";
  if(["nao","n","no","confirmada-nao"].includes(v))return "nao";
  return "nao-sei";
}
function estadosTarifaSocial(estado,invoice){
  // Aceita "sim"/"nao" (legado, fatura inteira) ou {electricidade,gas}.
  let elec,gas;
  if(estado&&typeof estado==="object"){elec=normalizarTarifaSocial(estado.electricidade);gas=normalizarTarifaSocial(estado.gas);}
  else{elec=gas=normalizarTarifaSocial(estado);}
  const escalao=Number(invoice?.gas?.escalao);
  if(Number.isFinite(escalao)&&escalao>=3)gas="nao";
  return {electricidade:elec,gas};
}
function aplicarTarifaSocial(tariff,estado,invoice){
  const estados=estadosTarifaSocial(estado,invoice);
  if(!tariff||(estados.electricidade!=="sim"&&estados.gas!=="sim"))return tariff;
  const clone={...tariff,tarifaSocialAplicada:true,
    descontoTarifaSocial:{...DESCONTO_TARIFA_SOCIAL},
    etiquetas:[...new Set([...(tariff.etiquetas||[]),"Com tarifa social"])]};
  const scale=(obj,fator,fields)=>{
    if(!obj)return obj;
    const out={...obj};
    for(const f of fields)if(finite(out[f]))out[f]=out[f]*(1-fator);
    return out;
  };
  if(clone.eletricidade&&estados.electricidade==="sim")clone.eletricidade=scale(clone.eletricidade,DESCONTO_TARIFA_SOCIAL.electricidade,
    ["precoSimples","precoForaVazio","precoVazio","precoCheias","precoPonta","termoFixoDia"]);
  if(clone.gas&&estados.gas==="sim")clone.gas=scale(clone.gas,DESCONTO_TARIFA_SOCIAL.gas,["precoKwh","termoFixoDia"]);
  return clone;
}
function converterGasM3ParaKwh(m3,pcs){
  const volume=finite(m3)&&m3>=0?m3:null;
  if(volume===null)return null;
  const fator=finite(pcs)&&pcs>5&&pcs<20?pcs:FATOR_CONVERSAO_GAS_M3_KWH_PADRAO;
  return {kwh:Math.round(volume*fator*100)/100,fator,aproximado:!(finite(pcs)&&pcs>5&&pcs<20)};
}
function escalaoGasPorM3Anual(m3Anual){
  if(!finite(m3Anual)||m3Anual<0)return null;
  return m3Anual<=220?1:m3Anual<=500?2:m3Anual<=1000?3:4;
}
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
  const diasParte=(parte)=>finite(parte?.dias)&&parte.dias>0?parte.dias:d;
  if (!d && !diasParte(invoice.eletricidade) && !diasParte(invoice.gas)) issues.push("Período da fatura inválido ou incompleto.");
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
  // Uma oferta só de eletricidade ou só de gás pode ser comparada com a
  // parte correspondente de uma fatura dual; mostrar ofertas nunca depende
  // de existirem preços atuais nem de a oferta cobrir as duas energias.
  let energy=0,fixed=0;
  if(tariff.tipo==="electricidade" || tariff.tipo==="dual"){
    if(!invoice.eletricidade) issues.push("A fatura não contém eletricidade.");
    else {const r=calculateEnergy("electricidade",invoice.eletricidade,tariff.eletricidade,invoice.eletricidade.dias||days);issues.push(...r.issues);energy+=r.energy;fixed+=r.fixed||0;}
  }
  if(tariff.tipo==="gas" || tariff.tipo==="dual"){
    if(!invoice.gas) issues.push("A fatura não contém gás natural.");
    else {const r=calculateEnergy("gas",invoice.gas,tariff.gas,invoice.gas.dias||days);issues.push(...r.issues);energy+=r.energy;fixed+=r.fixed||0;}
  }
  if(!["electricidade","gas","dual"].includes(tariff.tipo)) issues.push("Tipo de fornecimento da oferta inválido.");
  return {issues,cost:issues.length?null:{energia:energy,termoFixo:fixed,total:energy+fixed}};
}
function custoAtualPorGrupo(invoice,days){
  const atual=invoice.tarifaAtual||{};
  const mk=(tipo)=>({tipo,ivaIncluido:atual.ivaIncluido,eletricidade:atual.eletricidade,gas:atual.gas});
  const comp=atual.componentes||{};
  const fromComponents=(grupo)=>{
    const c=comp[grupo]||(grupo==="electricidade"?comp.eletricidade:null);
    if(c&&finite(c.total)&&c.total>0)
      return {energia:finite(c.energia)?c.energia:null,termoFixo:finite(c.termoFixo)?c.termoFixo:null,
        total:c.total,estimado:c.estimado===true,fonte:c.fonte||"componentes da fatura (energia + termo fixo)"};
    return null;
  };
  const estados=estadosTarifaSocial(
    (invoice.tarifaSocialEletricidade!==undefined||invoice.tarifaSocialGas!==undefined)
      ?{electricidade:invoice.tarifaSocialEletricidade,gas:invoice.tarifaSocialGas}
      :invoice.tarifaSocial,invoice);
  const simetrico=(grupo)=>{
    const reconstruido=priceFor(invoice,mk(grupo),days).cost;
    const componentes=fromComponents(grupo);
    // Componentes da fatura só mandam se já refletirem descontos (total
    // abaixo da reconstrução pré-desconto); senão usa-se a reconstrução.
    let base=componentes&&(!reconstruido||componentes.total<reconstruido.total-0.005)?componentes:reconstruido||componentes;
    if(!base)return null;
    const fator=estados[grupo]==="sim"?DESCONTO_TARIFA_SOCIAL[grupo]:0;
    if(fator&&reconstruido&&base.total>reconstruido.total*(1-fator)+0.5){
      // Preços unitários pré-desconto: mesmo desconto dos dois lados,
      // nunca poupança assimétrica (caso Goldenergy 2026-12-22).
      base={...base,energia:base.energia!==null&&base.energia!==undefined?base.energia*(1-fator):base.energia,
        termoFixo:base.termoFixo!==null&&base.termoFixo!==undefined?base.termoFixo*(1-fator):base.termoFixo,
        total:base.total*(1-fator),fonte:"preços da fatura com o mesmo desconto social das ofertas"};
    }
    return base;
  };
  const out={};
  if(invoice.eletricidade)out.electricidade=simetrico("electricidade");
  if(invoice.gas)out.gas=simetrico("gas");
  if(invoice.eletricidade&&invoice.gas){
    out.dual=priceFor(invoice,mk("dual"),days).cost;
    if(!out.dual&&out.electricidade&&out.gas)
      out.dual={energia:(out.electricidade.energia||0)+(out.gas.energia||0),
        termoFixo:(out.electricidade.termoFixo||0)+(out.gas.termoFixo||0),
        total:out.electricidade.total+out.gas.total,
        estimado:out.electricidade.estimado||out.gas.estimado,fonte:"componentes da fatura (energia + termo fixo)"};
  }
  return out;
}
function compareOnce(invoice, tariffs) {
  const inputIssues=validateInvoice(invoice);
  if(inputIssues.length) return {status:"insufficient_data",warnings:dedupeWarnings(inputIssues.map(m=>warning("INVOICE_DATA_MISSING",m))),results:[]};
  if(!Array.isArray(tariffs)||!tariffs.length) return {status:"no_compatible_tariff",warnings:[warning("NO_REAL_TARIFF","Não existem tarifas reais carregadas para comparar.")],results:[]};
  const days=finite(invoice.periodo?.dias)&&invoice.periodo.dias>0?invoice.periodo.dias:daysBetween(invoice.periodo?.inicio,invoice.periodo?.fim);
  const atuais=custoAtualPorGrupo(invoice,days);
  const results=[],warnings=[];
  const estados=estadosTarifaSocial(
    (invoice.tarifaSocialEletricidade!==undefined||invoice.tarifaSocialGas!==undefined)
      ?{electricidade:invoice.tarifaSocialEletricidade,gas:invoice.tarifaSocialGas}
      :invoice.tarifaSocial,invoice);
  const tarifaSocial=estados.electricidade==="sim"||estados.gas==="sim"?"sim"
    :(estados.electricidade==="nao-sei"||estados.gas==="nao-sei")?"nao-sei":"nao";
  if(tarifaSocial==="sim")warnings.push(warning("SOCIAL_TARIFF_APPLIED","Tarifa social detetada/confirmada: aplicámos o desconto social de referência (33,8% na eletricidade e 31,2% no gás nos escalões 1-2, sem taxas/impostos) às ofertas e ao teu custo atual na mesma base, para a poupança não ficar inflacionada."));
  else if(tarifaSocial==="nao-sei")warnings.push(warning("SOCIAL_TARIFF_UNKNOWN","Não sabemos se tens tarifa social, por isso as ofertas são mostradas sem esse desconto. Se a tiveres, ela acompanha-te em qualquer comercializadora e os preços ficam mais baixos."));
  for(const tariffOriginal of tariffs){
    const tariff=aplicarTarifaSocial(tariffOriginal,estados,invoice);
    if(!tariff || !["electricidade","gas","dual"].includes(tariff.tipo)) {warnings.push(warning("INVALID_TARIFF","Tarifa sem tipo válido.",tariff));continue;}
    if(tariff.tipo==="electricidade"&&!invoice.eletricidade)continue;
    if(tariff.tipo==="gas"&&!invoice.gas)continue;
    if(tariff.tipo==="dual"&&!(invoice.eletricidade&&invoice.gas))continue;
    const priced=priceFor(invoice,tariff,days);
    if(priced.issues.length){warnings.push(...priced.issues.map(m=>warning("INCOMPATIBLE_OR_INCOMPLETE_TARIFF",m,tariff)));continue;}
    const grupo=tariff.tipo;
    const custoAtual=atuais[grupo]||null;
    const diasGrupo=grupo==="gas"?(invoice.gas?.dias||days):grupo==="electricidade"?(invoice.eletricidade?.dias||days):days;
    const diferenca=custoAtual?Math.round((custoAtual.total-priced.cost.total)*100)/100:null;
    results.push({tarifa:tariff,grupo,dias:diasGrupo,custos:priced.cost,custoAtual,
      tarifaSocial,tarifaSocialPorEnergia:estados,
      tarifaSocialAplicada:(grupo==="gas"?estados.gas:estados.electricidade)==="sim",
      descontoTarifaSocial:tarifaSocial==="sim"?{...DESCONTO_TARIFA_SOCIAL}:null,
      diferenca,poupanca:diferenca,
      poupancaMes:diferenca!==null&&diasGrupo>0?Math.round(diferenca*365/12/diasGrupo*100)/100:null,
      poupancaAno:diferenca!==null&&diasGrupo>0?Math.round(diferenca*365/diasGrupo*100)/100:null,
      compensa:diferenca!==null&&diferenca>0.005,maiorPoupanca:false});
  }
  if(results.length&&results.some(r=>!r.custoAtual))
    warnings.push(warning("CURRENT_COST_UNAVAILABLE","Ofertas por ordem de poupança para o teu consumo, valores sem IVA. Sem preços atuais na fatura, a poupança é confirmada na análise gratuita."));
  if(results.length&&results.every(r=>r.custoAtual&&!r.compensa))
    warnings.push(warning("NO_SAVING","Se já estiveres numa boa tarifa, dizemos-te para não mudares. Nenhuma destas ofertas compensa face ao teu preço atual."));
  const ordem={electricidade:0,gas:1,dual:2};
  // Por ordem decrescente de poupança (equivale a menor custo); sem custo
  // atual conhecido, ordena por custo e nunca inventa poupança.
  results.sort((a,b)=>ordem[a.grupo]-ordem[b.grupo]
    ||((b.poupanca??-Infinity)-(a.poupanca??-Infinity))
    ||a.custos.total-b.custos.total);
  const gruposVistos=new Set();
  for(const r of results){
    if(gruposVistos.has(r.grupo))continue;
    gruposVistos.add(r.grupo);
    if(r.compensa)r.maiorPoupanca=true;
  }
  return {status:results.length?"compared":"no_compatible_tariff",days,results,warnings:dedupeWarnings(warnings)};
}
function compareConfirmedInvoice(invoice, tariffs) {
  const first=compareOnce(invoice,tariffs);
  const temEletricidade=first.results.some(r=>r.grupo==="electricidade"||r.grupo==="dual");
  const e=invoice?.eletricidade;
  if(temEletricidade||!e)return first;
  // Sem ofertas para o ciclo da fatura (ex.: tri-horário a 6,90 kVA),
  // agregar o consumo: tri -> bi (fora = ponta+cheias) -> simples (total).
  const variantes=[];
  if(normCycle(e.ciclo)==="trihorario"&&nonNegative(e.pontaKwh)&&nonNegative(e.cheiasKwh)&&nonNegative(e.vazioKwh)){
    variantes.push({...e,ciclo:"bi-horario",foraVazioKwh:e.pontaKwh+e.cheiasKwh});
    variantes.push({...e,ciclo:"simples",simplesKwh:e.pontaKwh+e.cheiasKwh+e.vazioKwh});
  }else if(normCycle(e.ciclo)==="bihorario"&&nonNegative(e.foraVazioKwh)&&nonNegative(e.vazioKwh)){
    variantes.push({...e,ciclo:"simples",simplesKwh:e.foraVazioKwh+e.vazioKwh});
  }
  for(const eletricidade of variantes){
    const atual=invoice.tarifaAtual?{...invoice.tarifaAtual,eletricidade:{...(invoice.tarifaAtual.eletricidade||{}),ciclo:eletricidade.ciclo}}:invoice.tarifaAtual;
    const retry=compareOnce({...invoice,eletricidade,tarifaAtual:atual},tariffs);
    if(retry.results.some(r=>r.grupo==="electricidade"||r.grupo==="dual")){
      retry.warnings=dedupeWarnings([warning("CYCLE_AGGREGATED","Comparámos o teu consumo total nas ofertas disponíveis para a tua potência."),...retry.warnings]);
      return retry;
    }
    if(retry.results.length&&!first.results.length)return retry;
  }
  return first;
}
function exposeConfirmedInvoiceSnapshot(raw, confirmed) {
  if(!confirmed) return {status:"unconfirmed",warning:"A fatura ainda não foi confirmada manualmente.",snapshot:null};
  const number=v=>{if(v===null||v===undefined||String(v).trim()==="")return null;const n=Number(String(v).replace(",","."));return Number.isFinite(n)?n:null;};
  const dateDays=daysBetween(raw.periodoInicio,raw.periodoFim);
  const tarifaTexto=String(raw.tarifa||"").toLowerCase();
  const cicloTarifa=tarifaTexto.includes("tri")?"tri-horario":tarifaTexto.includes("bi")?"bi-horario":tarifaTexto.includes("simples")?"simples":null;
  // Candidatos de consumo de eletricidade: período da fatura primeiro,
  // histórico anual depois. Luz e gás ficam sempre separados.
  const candidatos=[
    {ciclo:"tri-horario",dias:dateDays,fonte:"periodo",valores:{pontaKwh:number(raw.ponta),cheiasKwh:number(raw.cheias),vazioKwh:number(raw.vazio)}},
    {ciclo:"bi-horario",dias:dateDays,fonte:"periodo",valores:{foraVazioKwh:number(raw.fora),vazioKwh:number(raw.vazio)}},
    {ciclo:"simples",dias:dateDays,fonte:"periodo",valores:{simplesKwh:number(raw.simples)}},
    {ciclo:"tri-horario",dias:365,fonte:"anual",valores:{pontaKwh:number(raw.anualPonta),cheiasKwh:number(raw.anualCheias),vazioKwh:number(raw.anualVazio)}},
    {ciclo:"bi-horario",dias:365,fonte:"anual",valores:{foraVazioKwh:number(raw.anualFora),vazioKwh:number(raw.anualVazio)}},
    {ciclo:"simples",dias:365,fonte:"anual",valores:{simplesKwh:number(raw.anualSimples)}}
  ].filter(c=>Object.values(c.valores).every(v=>nonNegative(v))&&Object.values(c.valores).reduce((a,b)=>a+b,0)>0&&(c.fonte==="anual"||c.dias));
  const escolhido=candidatos.find(c=>c.ciclo===cicloTarifa&&c.fonte==="periodo")
    ||candidatos.find(c=>c.fonte==="periodo")
    ||candidatos.find(c=>c.ciclo===cicloTarifa)
    ||candidatos[0]||null;
  const cycle=escolhido?.ciclo||cicloTarifa||"simples";
  const potencia=number(raw.potencia);
  const eletricidade=escolhido&&potencia>0?{potenciaKva:potencia,ciclo:cycle,dias:escolhido.dias,
    simplesKwh:escolhido.valores.simplesKwh??null,foraVazioKwh:escolhido.valores.foraVazioKwh??null,
    vazioKwh:escolhido.valores.vazioKwh??null,pontaKwh:escolhido.valores.pontaKwh??null,cheiasKwh:escolhido.valores.cheiasKwh??null}:null;
  // Gás: kWh explícito, ou m³ convertido (PCS da fatura ou fator padrão
  // aproximado). Nunca bloqueia a eletricidade nem mistura consumos.
  const gasM3=number(raw.gasM3),gasPcs=number(raw.gasPcs);
  let gas=null;
  const anualGas=number(raw.anualGas);
  if(anualGas!==null&&anualGas>0){
    gas={consumoKwh:anualGas,consumoM3:gasM3,pcsKwhM3:gasPcs,dias:365,convertidoM3:false};
  }else if(number(raw.gas)!==null&&number(raw.gas)>0){
    gas={consumoKwh:number(raw.gas),consumoM3:gasM3,pcsKwhM3:gasPcs,dias:dateDays||30,convertidoM3:false};
  }else if(gasM3!==null&&gasM3>0){
    const conv=converterGasM3ParaKwh(gasM3,gasPcs);
    gas={consumoKwh:conv.kwh,consumoM3:gasM3,pcsKwhM3:gasPcs,dias:dateDays||30,convertidoM3:true,fatorConversao:conv.fator,conversaoAproximada:conv.aproximado};
  }
  if(gas){
    let escalao=number(raw.gasEscalao);
    if(!(escalao>=1&&escalao<=4)){
      const m3Periodo=gas.consumoM3??(gas.consumoKwh/FATOR_CONVERSAO_GAS_M3_KWH_PADRAO);
      escalao=escalaoGasPorM3Anual(m3Periodo*365/(gas.dias||365));
      gas.escalaoEstimado=true;
    }
    gas.escalao=escalao;
    if(!gas.escalao)gas=null;
  }
  const comparisonDays=eletricidade?.dias||gas?.dias||dateDays;
  const iva=raw.ivaIncluido==="Sim"||raw.ivaIncluido==="sim"?true:raw.ivaIncluido==="Não"||raw.ivaIncluido==="Nao"||raw.ivaIncluido==="não"?false:null;
  const snapshot={periodo:{inicio:raw.periodoInicio||null,fim:raw.periodoFim||null,dias:comparisonDays},
    tarifaSocial:normalizarTarifaSocial(raw.tarifaSocial),
    tarifaSocialEletricidade:normalizarTarifaSocial(raw.tarifaSocialEletricidade??raw.tarifaSocial),
    tarifaSocialGas:normalizarTarifaSocial(raw.tarifaSocialGas??raw.tarifaSocial),
    ivaIncluido:iva,
    eletricidade,
    gas,
    tarifaAtual:raw.tarifaAtual||{
      tipo:eletricidade&&gas?"dual":gas?"gas":"electricidade",
      ivaIncluido:iva,
      eletricidade:{ciclo:cycle,potenciaKva:potencia,precoSimples:number(raw.precoSimples),precoForaVazio:number(raw.precoFora),precoVazio:number(raw.precoVazio),precoCheias:number(raw.precoCheias),precoPonta:number(raw.precoPonta),termoFixoDia:number(raw.termoEletricidade)},
      gas:{escalao:gas?.escalao??number(raw.gasEscalao),precoKwh:number(raw.precoGas),termoFixoDia:number(raw.termoGas)},
      componentes:raw.custoAtualComponentes||null
    }};
  return {status:"confirmed",snapshot};
}

// Catálogo local (data/catalogo-ofertas.json): ofertas residenciais de
// eletricidade prontas para cálculo, preços-base sem IVA e sem descontos
// condicionais. Cada ciclo suportado vira uma tarifa do motor.
function etiquetasOferta(o){
  const etiquetas=[];
  const texto=[o.offer,o.supplier,...(o.discountConditions||[]),o.notes||""].join(" ");
  if(o.fidelity===false)etiquetas.push("Sem fidelização");
  if(/desconto/i.test(texto)&&/(1\.º ano|primeiro ano)/i.test(texto))etiquetas.push("Desconto no 1.º ano");
  if(/verde|renov[aá]vel/i.test(String(o.offer||"")))etiquetas.push("Energia verde");
  if(/online/i.test(texto)&&/s[oó] online|contrata[cç][aã]o online|gest[aã]o online/i.test(texto))etiquetas.push("Só online");
  return etiquetas;
}
function mapCatalogOffers(catalog, powerKva, today, gasEscalao) {
  const offers=Array.isArray(catalog?.offers)?catalog.offers:[];
  const day=today||new Date().toISOString().slice(0,10);
  const key=String(powerKva);
  const band=(bands)=>{const b=(bands||[]).find(b=>Array.isArray(b.powerBandKva)&&powerKva>=b.powerBandKva[0]-1e-9&&powerKva<=b.powerBandKva[1]+1e-9);return b||null;};
  const base=v=>(v&&typeof v==="object")?(finite(v.base)?v.base:null):(finite(v)?v:null);
  const tariffs=[];
  for(const o of offers){
    if(o.segment!=="residencial")continue;
    if(o.energy==="gas"){
      if(o.validFrom&&o.validFrom>day)continue;
      if(o.validUntil&&o.validUntil<day)continue;
      for(const band of (o.gasConsumptionBandsM3Year||[])){
        if(gasEscalao&&Number(band.band)!==Number(gasEscalao))continue;
        if(!finite(band.fixedEurDay)||!finite(band.energyEurKwh))continue;
        tariffs.push({id:o.id+"-gas-"+band.band,tipo:"gas",plano:o.offer,comercializador:o.supplier,
          ivaIncluido:false,real:true,etiquetas:etiquetasOferta(o),descontoCondicional:(o.discountConditions||[]).join(" ")||null,precosAtualizados:catalog.lastReviewed||null,
          fonteDocumental:(o.sourceFiles||[]).join(", ")||"catálogo wivolta",
          gas:{escalao:Number(band.band),termoFixoDia:band.fixedEurDay,precoKwh:band.energyEurKwh}});
      }
      continue;
    }
    if(o.energy!=="electricity")continue;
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
        ivaIncluido:false,real:true,etiquetas:etiquetasOferta(o),descontoCondicional:(o.discountConditions||[]).join(" ")||null,precosAtualizados:catalog.lastReviewed||null,
        fonteDocumental:(o.sourceFiles||[]).join(", ")||"catálogo wivolta",eletricidade});
    }
  }
  return tariffs;
}
const api={daysBetween,validateInvoice,compareConfirmedInvoice,exposeConfirmedInvoiceSnapshot,mapCatalogOffers,converterGasM3ParaKwh,escalaoGasPorM3Anual,FATOR_CONVERSAO_GAS_M3_KWH_PADRAO,DESCONTO_TARIFA_SOCIAL,normalizarTarifaSocial,aplicarTarifaSocial};
if(typeof module!=="undefined"&&module.exports) module.exports=api;
if(typeof globalThis!=="undefined") globalThis.WivoltaRealTariffComparison=api;
