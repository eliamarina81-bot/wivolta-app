(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;if(root)root.WivoltaSupabaseOfferAdapter=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";

const CYCLE_MAP = {
  simples: "simples",
  "bi-horario": "bi-horario",
  "tri-horario": "tri-horario"
};

function isValidOnDate(row, date) {
  if (row.validade_inicio && row.validade_inicio > date) return false;
  if (row.validade_fim && row.validade_fim < date) return false;
  return true;
}

function mapSupabaseOffer(row, today = new Date().toISOString().slice(0, 10)) {
  const cycle = CYCLE_MAP[row.ciclo];
  const base = {
    id: row.id || null,
    real: row.id != null,
    comercializador: row.comercializador,
    plano: row.plano,
    ciclo: cycle,
    estadoOriginal: row.estado,
    validadeInicio: row.validade_inicio,
    validadeFim: row.validade_fim,
    fonteDocumental: row.fonte_documental || null,
    descontoPercentagem: Number(row.desconto_percentagem || 0),
    descontoCondicoes: row.desconto_condicoes || null,
    descontoAplicado: false,
    fidelizacaoMeses: Number(row.fidelizacao_meses || 0),
    temFidelizacao: Number(row.fidelizacao_meses || 0) > 0,
    servicosObrigatorios: row.servicos_obrigatorios || null,
    ivaIncluido: row.iva_incluido === true,
    potenciaMinKva: row.potencia_min_kva == null ? null : Number(row.potencia_min_kva),
    potenciaMaxKva: row.potencia_max_kva == null ? null : Number(row.potencia_max_kva),
    termoFixoDia: row.termo_fixo_dia == null ? null : Number(row.termo_fixo_dia)
  };

  const pendingReasons = [];
  if (!row.comercializador || !row.plano) pendingReasons.push("Identificação da oferta incompleta");
  if (!cycle) pendingReasons.push("Ciclo horário desconhecido");
  if (row.estado !== "ativo") pendingReasons.push("Oferta não está ativa/validada no catálogo");
  if (!isValidOnDate(row, today)) pendingReasons.push("Ficha fora do período de validade");
  if (!row.fonte_documental) pendingReasons.push("Fonte documental em falta");
  if (base.termoFixoDia == null || !Number.isFinite(base.termoFixoDia) || base.termoFixoDia < 0) pendingReasons.push("Termo fixo diário em falta ou inválido");

  const priceFields = cycle === "simples"
    ? [["preco_simples", "precoSimples"]]
    : cycle === "bi-horario"
      ? [["preco_fora_vazio", "precoForaVazio"], ["preco_vazio", "precoVazio"]]
      : cycle === "tri-horario"
        ? [["preco_ponta", "precoPonta"], ["preco_cheias", "precoCheias"], ["preco_vazio", "precoVazio"]]
        : [];

  for (const [source, target] of priceFields) {
    const value = row[source];
    if (value == null || !Number.isFinite(Number(value)) || Number(value) < 0) {
      pendingReasons.push("Preço obrigatório em falta/inválido: " + source);
    } else {
      base[target] = Number(value);
    }
  }

  const ready = pendingReasons.length === 0;
  return {
    ...base,
    status: ready ? "ready" : "pending_validation",
    pendingReasons,
    elegivelParaRanking: ready && row.estado === "ativo" && isValidOnDate(row, today)
  };
}

function separateOffers(rows, today) {
  const mapped = (rows || []).map(row => mapSupabaseOffer(row, today));
  return {
    ready: mapped.filter(row => row.status === "ready"),
    pending: mapped.filter(row => row.status !== "ready")
  };
}

return { mapSupabaseOffer, separateOffers };
});
