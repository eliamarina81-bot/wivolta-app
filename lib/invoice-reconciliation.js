"use strict";
(function(root){
  const norm = value => String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const fieldScope = field => /^(gas|gas_|preco_gas|termo_fixo_gas|consumo_anual_gas)/i.test(String(field||"")) ? "gas" :
    /^(periodo_|total_fatura|iva_incluido|fornecedor)/i.test(String(field||"")) ? "shared" : "electricidade";
  const includes = (mode,scope) => scope==="shared" || mode==="dual" || mode===scope;
  function blockersForMode(items,mode="dual"){
    const selected=["electricidade","gas","dual"].includes(mode)?mode:"dual";
    return (Array.isArray(items)?items:[]).filter(item=>typeof item==="string" ? true : item && item.status!=="confirmed_by_user" && includes(selected,item.scope||fieldScope(item.campo||item.field)));
  }
  function resolveStructuralBlockers(items,field,value){
    if(!String(value??"").trim())return Array.isArray(items)?items.slice():[];
    const groups={electricidade:["ocr-simples","ocr-fora","ocr-vazio","ocr-cheias","ocr-ponta"],gas:["ocr-gas"],shared:["ocr-periodo-inicio","ocr-periodo-fim","ocr-total-fatura"]};
    return (Array.isArray(items)?items:[]).filter(item=>!groups[item.scope||"shared"]?.includes(String(field||"")));
  }
  function recordManualResolution(history,conflict,chosenValue){
    const audit=Array.isArray(history)?history.slice():[];
    audit.push({...conflict,valor_ocr:conflict?.valor_ocr??null,valor_alternativo:conflict?.valor_alternativo??null,valor_escolhido:String(chosenValue??"").trim(),estado:"confirmed_by_user",resolvido_em:new Date().toISOString()});
    return audit;
  }
  const months={janeiro:1,jan:1,fevereiro:2,fev:2,marco:3,mar:3,abril:4,abr:4,maio:5,mai:5,junho:6,jun:6,julho:7,jul:7,agosto:8,ago:8,setembro:9,set:9,outubro:10,out:10,novembro:11,nov:11,dezembro:12,dez:12};
  function parseDateToken(value,yearFallback){
    const raw=norm(value).replace(/\./g,"").trim();
    let m=raw.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
    if(m)return new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));
    m=raw.match(/^(\d{1,2})\s+de\s+([a-z]+)(?:\s+de)?(?:\s+(\d{4}))?$/);
    if(!m)return null;
    const month=months[m[2]];const year=Number(m[3]||yearFallback);if(!month||!year)return null;
    return new Date(Date.UTC(year,month-1,+m[1]));
  }
  function dateRangeIn(text){
    const s=String(text||"");
    const iso=/(20\d{2}-\d{1,2}-\d{1,2})\s*(?:a|[-–~])\s*(20\d{2}-\d{1,2}-\d{1,2})/.exec(s);
    if(iso){const d=v=>{const[a,b,c]=v.split("-").map(Number);return new Date(Date.UTC(a,b-1,c));};return {start:d(iso[1]),end:d(iso[2]),index:iso.index,length:iso[0].length,raw:iso[0]};}
    const numeric=/(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})\s*(?:a|[-–~])\s*(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})/i.exec(s);
    if(numeric)return {start:parseDateToken(numeric[1]),end:parseDateToken(numeric[2]),index:numeric.index,length:numeric[0].length,raw:numeric[0]};
    const tableDates=/(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})\s+(\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4})/.exec(s);
    if(tableDates)return {start:parseDateToken(tableDates[1]),end:parseDateToken(tableDates[2]),index:tableDates.index,length:tableDates[0].length,raw:tableDates[0]};
    const named=/(\d{1,2}\s+de\s+[a-zç]+(?:\s+de)?(?:\s+\d{4})?)\s*(?:a|[-–~])\s*(\d{1,2}\s+de\s+[a-zç]+(?:\s+de)?(?:\s+\d{4})?)/i.exec(s);
    if(named){
      const year=(named[2].match(/\b(20\d{2})\b/)||named[1].match(/\b(20\d{2})\b/)||[])[1];
      let start=parseDateToken(named[1],year),end=parseDateToken(named[2],year);
      if(start&&end&&end<start&&year&&!/\b20\d{2}\b/.test(named[1]))start=new Date(Date.UTC(end.getUTCFullYear()-1,start.getUTCMonth(),start.getUTCDate()));
      return {start,end,index:named.index,length:named[0].length,raw:named[0]};
    }
    const short=/(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s*(?:a|[-–~])\s*(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\s+(20\d{2})/i.exec(s);
    if(short){const y=short[5],a=parseDateToken(short[1]+" de "+short[2],y),b=parseDateToken(short[3]+" de "+short[4],y);return {start:a,end:b,index:short.index,length:short[0].length,raw:short[0]};}
    return null;
  }
  function parseInvoicePeriod(text){
    const s=String(text||"");const lines=s.split(/\r?\n/);
    for(let i=0;i<lines.length;i++){
      if(!/per[ií]odo\s+(?:de\s+)?fatura[cç][aã]o|per[ií]odo\s+da\s+fatura/i.test(norm(lines[i])))continue;
      const range=dateRangeIn([lines[i],lines[i+1]||""].join(" "));
      if(range?.start&&range?.end&&range.end>=range.start)return {inicio:range.start.toISOString().slice(0,10),fim:range.end.toISOString().slice(0,10),dias:Math.round((range.end-range.start)/86400000)+1};
    }
    return null;
  }
  function extractEvidenceLines(text,period={}){
    period=period||{};const source=String(text||"").replace(/\u00a0/g," ");
    const lines=source.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const startPeriod=period.inicio||null,endPeriod=period.fim||null;
    const number=s=>{if(s==null)return null;const n=Number(String(s).replace(/[.](?=\d{3}(?:\D|$))/g,"").replace(",","."));return Number.isFinite(n)?n:null;};
    const iso=d=>d?d.toISOString().slice(0,10):null;
    const result=[];let commodity=null,typeContext=null,dateContext=startPeriod&&endPeriod?{start:new Date(startPeriod+"T00:00:00Z"),end:new Date(endPeriod+"T00:00:00Z")}:null,section="",invoiceType="fatura";
    const push=(line,kwh,date,kind,comm,role="linha_faturada")=>{
      if(!date?.start||!date?.end||date.end<date.start||!comm||kwh===null)return;
      const kindFinal=kind||"por_identificar";const inside=Boolean(startPeriod&&endPeriod&&iso(date.start)>=startPeriod&&iso(date.end)<=endPeriod);
      result.push({commodity:comm,tipo_leitura:kindFinal,data_inicio:iso(date.start),data_fim:iso(date.end),dentro_periodo_fatura:inside,kwh,valor_eur:null,
        estado:kindFinal==="taxa_iec"?"nao_agregar_ao_consumo":kindFinal==="nota_debito"||kindFinal==="acerto"?"reconciliacao_necessaria":kindFinal==="por_identificar"?"validacao_necessaria":inside?"por_validar":"fora_do_periodo_principal",
        origem:"linha_fatura_contextual",papel:role,linha_original:line});
    };
    for(let i=0;i<lines.length;i++){
      const line=lines[i],n=norm(line),previousTypeContext=typeContext;
      if(/\bnota\s+de\s+debito\b|\bnd\s*20\d{2}\b/.test(n))invoiceType="nota_debito";
      if(/\bfatura\s+n[ºo°]/.test(n))invoiceType="fatura";
      if(/^\s*(eletricidade|energia eletrica|luz)\s*$/.test(n)||/^eletricidade\b/.test(n)||/detalhes da fatura\s*[-–:]?\s*eletricidade/.test(n)){commodity="luz";section="energia";typeContext=null;}
      else if(/^\s*(gas natural|g[aá]s)\s*$/.test(n)||/^gas natural\b/.test(n)||/detalhes da fatura\s*[-–:]?\s*g[aá]s/.test(n)){commodity="gas";section="energia";typeContext=null;}
      else if(/^detalhes da fatura\s*[-–:]?\s*taxas e impostos$|^taxas e impostos(?: sobre energia)?$|^imposto especial de consumo/.test(n))section="taxas";
      else if(/pre[cç]o tarifas acesso [aà]s redes/.test(n))section="acesso_redes";
      else if(/pre[cç]o da energia|energia ativa/.test(n))section="energia";
      if(/\biec\b|iecg[nc]|imposto especial de consumo/.test(n)){
        const k=line.match(/(-?\d+(?:[.,]\d+)?)\s*\(?\s*kwh\s*\)?\b/i),d=dateRangeIn(line)||dateContext;
        if(k&&d)push(line,number(k[1]),d,"taxa_iec",commodity||(/gas/i.test(n)?"gas":"luz"));
        continue;
      }
      if((/\b(real|consumo real)\b|consumo\s+(?:em\s+)?simples/.test(n))&&!/estimad/.test(n)&&!(previousTypeContext==="estimado"&&/consumo\s+simples/.test(n)))typeContext="real";
      if(/estimad|estimativa/.test(n))typeContext="estimado";
      if(/acerto/.test(n))typeContext="acerto";
      if(/nota\s+de\s+debito/.test(n)||invoiceType==="nota_debito")typeContext="nota_debito";
      const nextLine=lines[i+1]||"",nextDate=/^\s*\d/.test(nextLine)?dateRangeIn(nextLine):null,d=dateRangeIn(line)||nextDate;
      if(d?.start&&d?.end)dateContext=d;
      const hasKwh=/\b(?:kwh)\b/i.test(line),hasEnergyWord=/consumo|energia|kwh/i.test(n);
      if(!hasKwh||!hasEnergyWord||!commodity)continue;
      const nearby=lines.slice(Math.max(0,i-1),i+1).join(" ").toLowerCase();
      if(/consumo medido.*somado/.test(n)){const summary=line.match(/simples\s+(\d+(?:[.,]\d+)?)\s*kwh/i);if(summary)push(line,number(summary[1]),dateContext,typeContext||"real",commodity,"resumo_faturado");continue;}
      if(/leitura\s+(?:de\s+)?\d|recebemos uma leitura|consumo real entre estas datas|consumo real foi de.*m[³3]|corresponde a.*kwh|consumo anual/.test(n)||(/corresponde a|m[³3]/i.test(nearby)&&/kwh/i.test(line))||(/(?:x|×).*kwh/i.test(line)&&!/consumo/i.test(n)))continue;
      if(section==="acesso_redes"||section==="taxas")continue;
      const km=[...line.matchAll(/(-?\d+(?:[.,]\d+)?)\s*\(?\s*kwh\s*\)?\b/ig)];if(!km.length)continue;
      const kind=invoiceType==="nota_debito"?"nota_debito":typeContext;if(!kind)continue;
      const date=d?.start?d:dateContext;
      const estimatedSummary=previousTypeContext==="estimado"&&/consumo\s+simples/.test(n);
      const role=estimatedSummary?"resumo_faturado":(kind==="estimado"?"componente_leitura":"linha_faturada");
      for(const m of km)push(line,number(m[1]),date,kind,commodity,role);
    }
    return result.filter((row,index,all)=>all.findIndex(other=>[other.commodity,other.tipo_leitura,other.data_inicio,other.data_fim,other.kwh,other.linha_original].join("|")===[row.commodity,row.tipo_leitura,row.data_inicio,row.data_fim,row.kwh,row.linha_original].join("|"))===index);
  }
  function reconcileConsumptionRows(rows,commodity){
    const base=(Array.isArray(rows)?rows:[]).filter(row=>row&&row.commodity===commodity&&["real","estimado"].includes(row.tipo_leitura)&&row.dentro_periodo_fatura===true&&Number.isFinite(row.kwh)&&row.kwh>=0&&row.estado!=="nao_agregar_ao_consumo");
    const summaries=base.filter(row=>row.papel==="resumo_faturado");
    const components=base.filter(row=>row.papel!=="resumo_faturado");
    if(summaries.length>1)return {kwh:null,confirmado:false,motivo:"Mais do que um total faturado foi identificado.",linhas:base};
    if(summaries.length===1){
      const total=summaries[0].kwh;
      if(components.length){
        const componentTotal=components.reduce((sum,row)=>sum+row.kwh,0);
        if(Math.abs(componentTotal-total)>0.5)return {kwh:null,confirmado:false,motivo:"O total faturado diverge da soma das linhas de consumo.",total_faturado:total,total_componentes:Number(componentTotal.toFixed(3)),linhas:base};
      }
      return {kwh:total,confirmado:true,motivo:"Total faturado reconciliado com as linhas de consumo.",linhas:base};
    }
    if(!components.length)return {kwh:null,confirmado:false,motivo:"Não existem linhas de consumo suficientes no período.",linhas:base};
    const total=components.reduce((sum,row)=>sum+row.kwh,0);
    return {kwh:Number(total.toFixed(3)),confirmado:true,motivo:"Linhas faturadas do mesmo serviço e período agregadas.",linhas:base};
  }
  function ocrEvidenceIsReliable(used,confidence,minimum=65){
    if(!used)return true;
    const score=Number(confidence);
    return Number.isFinite(score)&&score>=minimum;
  }
  root.WivoltaInvoiceReconciliation={fieldScope,blockersForMode,resolveStructuralBlockers,recordManualResolution,extractEvidenceLines,parseInvoicePeriod,dateRangeIn,reconcileConsumptionRows,ocrEvidenceIsReliable};
})(typeof window!=="undefined"?window:globalThis);