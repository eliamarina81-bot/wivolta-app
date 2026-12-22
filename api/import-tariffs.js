const keys=["comercializador","tarifa","energia","segmento","potencia_kva","escalao_gas","consumo_anual_min_kwh","consumo_anual_max_kwh","termo_fixo_eur_dia_sem_iva","termo_fixo_eur_dia_com_iva","preco_simples_sem_iva","preco_simples_com_iva","preco_fora_vazio_sem_iva","preco_fora_vazio_com_iva","preco_vazio_sem_iva","preco_vazio_com_iva","preco_cheias_sem_iva","preco_cheias_com_iva","preco_ponta_sem_iva","preco_ponta_com_iva","preco_gas_kwh_sem_iva","preco_gas_kwh_com_iva","desconto","duracao_desconto","fidelizacao","debito_direto","fatura_eletronica","validade_inicio","validade_fim","fonte_pagina","observacoes"];
export default async function handler(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Método não permitido."})}
 try{
  const body=typeof req.body==="string"?JSON.parse(req.body||"{}"):req.body||{};
  if(body.action!=="save")return res.status(400).json({error:"A extração automática de preçários foi removida. Introduz e confirma os valores manualmente."});
  const {url,serviceKey}=getSupabase();
  const data=body.extracted;
  if(!data||typeof data!=="object")return res.status(400).json({error:"Dados em falta."});
  const clean={}; for(const k of keys)clean[k]=typeof data[k]==="string"?data[k].slice(0,500):"";
  if(!clean.comercializador||!clean.tarifa||!["eletricidade","gas","dual"].includes(clean.energia))return res.status(400).json({error:"Confirme comercializador, tarifa e tipo de energia."});
  const response=await fetch(url+"/rest/v1/importacoes_precarios?select=id", {method:"POST",headers:{"Content-Type":"application/json","apikey":serviceKey,"Authorization":"Bearer "+serviceKey,"Prefer":"return=representation"},body:JSON.stringify({dados:clean,estado:"aguarda_validacao",origem:"introducao_manual"})});
  if(!response.ok)throw new Error("Falha ao guardar pré-visualização no Supabase (HTTP "+response.status+").");
  const rows=await response.json();return res.status(200).json({saved:true,id:rows?.[0]?.id||null,estado:"aguarda_validacao"});
 }catch(e){return res.status(500).json({error:String(e?.message||"Erro interno").slice(0,240)})}
}
function getSupabase(){const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL;const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!serviceKey)throw new Error("Supabase não configurado.");return{url:url.replace(/\/+$/,""),serviceKey}}
