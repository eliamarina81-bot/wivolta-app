"use strict";
(function(root){
  const norm = value => String(value||"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase();
  const fieldScope = field => /^(gas|gas_|preco_gas|termo_fixo_gas|consumo_anual_gas)/i.test(String(field||"")) ? "gas" :
    /^(periodo_|total_fatura|iva_incluido|fornecedor)/i.test(String(field||"")) ? "shared" : "electricidade";
  const includes = (mode,scope) => scope==="shared" || mode==="dual" || mode===scope;
  function blockersForMode(items,mode="dual"){
    const selected=["electricidade","gas","dual"].includes(mode)?mode:"dual";
    return (Array.isArray(items)?items:[]).filter(item=>{
      if(typeof item==="string") return true;
      return item && item.status!=="confirmed_by_user" && includes(selected,item.scope||fieldScope(item.campo||item.field));
    });
  }
  function recordManualResolution(history,conflict,chosenValue){
    const audit=Array.isArray(history)?history.slice():[];
    const entry={...conflict,valor_ocr:conflict?.valor_ocr??null,valor_ia:conflict?.valor_ia??null,
      valor_escolhido:String(chosenValue??"").trim(),estado:"confirmed_by_user",resolvido_em:new Date().toISOString()};
    audit.push(entry);
    return audit;
  }
  function extractEvidenceLines(text,period={}){
    const source=String(text||"").replace(/\\u00a0/g," ");
    const dateRe=/(\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})\\s*(?:a|[-–])\\s*(\\d{1,2}[/.]\\d{1,2}[/.]\\d{4})/i;
    const parseDate=s=>{const m=String(s||"").match(/^(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4})$/);return m?new Date(Date.UTC(+m[3],+m[2]-1,+m[1])):null;};
    const iso=d=>d?d.toISOString().slice(0,10):null;
    const number=s=>{if(s==null)return null;let v=String(s).replace(/[.](?=\\d{3}(?:\\D|$))/g,"").replace(",",".");const n=Number(v);return Number.isFinite(n)?n:null;};
    const startPeriod=period.inicio||null,endPeriod=period.fim||null;
    const result=[];
    for(const line of source.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean)){
      const normalized=norm(line);
      const isGas=/\\bgas\\b|gas natural/.test(normalized);
      const isLight=/eletricidade|energia eletrica|\\bluz\\b/.test(normalized);
      if(isGas===isLight) continue;
      const date=line.match(dateRe); if(!date) continue;
      const a=parseDate(date[1]),b=parseDate(date[2]); if(!a||!b||b<a)continue;
      let type=null;
      if(/\\biec\\b|imposto especial de consumo/.test(normalized)) type="taxa_iec";
      else if(/nota\\s+(?:de\\s+)?debito|\\bacerto\\b|\\bnd\\s*20\\d{2}/.test(normalized)) type="nota_de_debito";
      else if(/estimad/.test(normalized)) type="estimado";
      else if(/\\breal\\b|leitura real/.test(normalized)) type="real";
      if(!type)continue;
      const tail=line.slice(date.index+date[0].length);
      const kwhMatch=tail.match(/(-?\\d+(?:[.,]\\d+)?)\\s*kwh\\b/i);
      const eurMatch=tail.match(/(-?\\d{1,3}(?:[ .]\\d{3})*(?:[,.]\\d{2})|-?\\d+(?:[,.]\\d{2}))\\s*€/i);
      const inside=Boolean(startPeriod&&endPeriod&&iso(a)>=startPeriod&&iso(b)<=endPeriod);
      result.push({commodity:isGas?"gas":"luz",tipo_leitura:type,data_inicio:iso(a),data_fim:iso(b),
        dentro_periodo_fatura:inside,kwh:kwhMatch?number(kwhMatch[1]):null,
        valor_eur:eurMatch?number(eurMatch[1]):null,
        estado:type==="taxa_iec"?"nao_agregar_ao_consumo":type==="nota_de_debito"?"reconciliacao_necessaria":inside?"por_validar":"fora_do_periodo_principal",
        origem:"linha_fatura",linha_original:line});
    }
    return result;
  }
  root.WivoltaInvoiceReconciliation={fieldScope,blockersForMode,recordManualResolution,extractEvidenceLines};
})(typeof window!=="undefined"?window:globalThis);
