function getText(message) {
  if (typeof message?.content === "string") return message.content.trim();
  if (Array.isArray(message?.content)) return message.content.filter(p => p?.type === "text").map(p => p.text || "").join("\n").trim();
  return "";
}
function parseObject(raw) {
  const s=String(raw||"").trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
  try{return JSON.parse(s)}catch{}
  const a=s.indexOf("{"), b=s.lastIndexOf("}");
  if(a<0||b<=a)return null;
  try{return JSON.parse(s.slice(a,b+1))}catch{return null}
}
const keys=["comercializador","tarifa","energia","segmento","potencia_kva","escalao_gas","consumo_anual_min_kwh","consumo_anual_max_kwh","termo_fixo_eur_dia_sem_iva","termo_fixo_eur_dia_com_iva","preco_simples_sem_iva","preco_simples_com_iva","preco_fora_vazio_sem_iva","preco_fora_vazio_com_iva","preco_vazio_sem_iva","preco_vazio_com_iva","preco_cheias_sem_iva","preco_cheias_com_iva","preco_ponta_sem_iva","preco_ponta_com_iva","preco_gas_kwh_sem_iva","preco_gas_kwh_com_iva","desconto","duracao_desconto","fidelizacao","debito_direto","fatura_eletronica","validade_inicio","validade_fim","fonte_pagina","observacoes"];
export default async function handler(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Método não permitido."})}
 try{
  const key=process.env.OPENROUTER_API_KEY;
  if(!key)return res.status(503).json({error:"OpenRouter não configurado neste ambiente."});
  const body=typeof req.body==="string"?JSON.parse(req.body||"{}"):req.body||{};
  if(body.action==="save"){
   const {url,serviceKey}=getSupabase();
   const data=body.extracted;
   if(!data||typeof data!=="object")return res.status(400).json({error:"Dados em falta."});
   const clean={}; for(const k of keys)clean[k]=typeof data[k]==="string"?data[k].slice(0,500):"";
   if(!clean.comercializador||!clean.tarifa||!["eletricidade","gas","dual"].includes(clean.energia))return res.status(400).json({error:"Confirme comercializador, tarifa e tipo de energia."});
   const response=await fetch(url+"/rest/v1/importacoes_precarios?select=id", {method:"POST",headers:{"Content-Type":"application/json","apikey":serviceKey,"Authorization":"Bearer "+serviceKey,"Prefer":"return=representation"},body:JSON.stringify({dados:clean,estado:"aguarda_validacao",origem:"upload_manual"})});
   if(!response.ok)throw new Error("Falha ao guardar pré-visualização no Supabase (HTTP "+response.status+").");
   const rows=await response.json();return res.status(200).json({saved:true,id:rows?.[0]?.id||null,estado:"aguarda_validacao"});
  }
  const text=typeof body.text==="string"?body.text.slice(0,30000):"";
  const imgs=Array.isArray(body.images)?body.images.slice(0,4):[];
  if(!text.trim()&&!imgs.length)return res.status(400).json({error:"O documento não contém texto ou imagem legível."});
  const content=[{type:"text",text:"Extrai os dados deste PREÇÁRIO comercial de eletricidade e/ou gás em Portugal. Não é uma fatura de cliente. Não inventes nem calcules valores, limites, escalões ou datas. Mantém cada linha/variante separada. Se a tabela apresentar dois preços sem explicar a diferença, cria registos distintos e explica a ambiguidade. Não confundas preços com IVA e sem IVA. Escalão de gás apenas se explicitamente identificado; limites anuais apenas se constarem. Devolve APENAS JSON {\"tarifas\":[...]} com cada objeto a usar estas chaves string: "+keys.join(", ")+". Energia só eletricidade, gas ou dual. Se não estiver explícito, vazio. Preços em formato decimal com ponto. Documento/texto:\n"+text}];
  for(const image of imgs){if(typeof image==="string"&&/^data:image\/(png|jpeg|webp);base64,/i.test(image)&&image.length<1800000)content.push({type:"image_url",image_url:{url:image,detail:"high"}})}
  const schema={type:"object",properties:{tarifas:{type:"array",items:{type:"object",properties:Object.fromEntries(keys.map(k=>[k,{type:"string"}])),required:keys,additionalProperties:false}}},required:["tarifas"],additionalProperties:false};
  const upstream=await fetch("https://openrouter.ai/api/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+key,"HTTP-Referer":"https://wivolta.vercel.app","X-Title":"Wivolta tariff importer"},body:JSON.stringify({model:"nvidia/nemotron-3.5-super-vl:free",temperature:0.1,max_tokens:5000,response_format:{type:"json_schema",json_schema:{name:"wivolta_tariff_import",strict:true,schema}},messages:[{role:"system",content:"És um extrator documental rigoroso de tarifários de energia. Nunca inventes, infiras nem completes campos ausentes. Deixa strings vazias quando não estiverem explícitos."},{role:"user",content}]})});
  const raw=await upstream.text();let data={};try{data=JSON.parse(raw)}catch{}
  if(!upstream.ok)return res.status(502).json({error:"A IA não conseguiu analisar o preçário.",diagnostic:"HTTP "+upstream.status});
  const parsed=parseObject(getText(data?.choices?.[0]?.message));
  if(!parsed||!Array.isArray(parsed.tarifas))return res.status(502).json({error:"A IA devolveu um formato inválido. Nenhum dado foi guardado."});
  const tarifas=parsed.tarifas.slice(0,100).map(row=>Object.fromEntries(keys.map(k=>[k,typeof row?.[k]==="string"?row[k].slice(0,500):""])));
  return res.status(200).json({tarifas,provider:"openrouter",model:data.model||"openrouter/free"});
 }catch(e){return res.status(500).json({error:String(e?.message||"Erro interno").slice(0,240)})}
}
function getSupabase(){const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL;const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!serviceKey)throw new Error("Supabase não configurado.");return{url:url.replace(/\/+$/,""),serviceKey}}
