(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.WivoltaComparisonEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const isNumber = value => typeof value === "number" && Number.isFinite(value);
  const nonNegative = value => isNumber(value) && value >= 0;

  function validateCommon(input, offer) {
    if (!input || !offer) throw new TypeError("Dados de consumo e oferta são obrigatórios.");
    if (!isNumber(input.potenciaKva) || input.potenciaKva <= 0) throw new RangeError("Potência inválida.");
    if (!nonNegative(offer.termoFixoDia)) throw new RangeError("Termo diário em falta ou inválido.");
    if (offer.potenciaMinKva != null && input.potenciaKva < offer.potenciaMinKva) throw new RangeError("Potência abaixo do escalão da oferta.");
    if (offer.potenciaMaxKva != null && input.potenciaKva > offer.potenciaMaxKva) throw new RangeError("Potência acima do escalão da oferta.");
  }

  function result(energyCost, input, offer) {
    const powerCost = offer.termoFixoDia * (input.dias || 365);
    return {
      energia: energyCost,
      potencia: powerCost,
      total: energyCost + powerCost,
      dias: input.dias || 365,
      ivaIncluido: offer.ivaIncluido === true,
      descontoAplicado: false
    };
  }

  function simple(input, offer) {
    validateCommon(input, offer);
    if (!nonNegative(input.consumoKwh) || !nonNegative(offer.precoSimples)) throw new RangeError("Consumo ou preço simples inválido.");
    return result(input.consumoKwh * offer.precoSimples, input, offer);
  }

  function biHourly(input, offer) {
    validateCommon(input, offer);
    if (!nonNegative(input.consumoForaVazioKwh) || !nonNegative(input.consumoVazioKwh) ||
        !nonNegative(offer.precoForaVazio) || !nonNegative(offer.precoVazio)) {
      throw new RangeError("Faltam consumos ou preços bi-horários válidos.");
    }
    return result(
      input.consumoForaVazioKwh * offer.precoForaVazio +
      input.consumoVazioKwh * offer.precoVazio,
      input, offer
    );
  }

  function triHourly(input, offer) {
    validateCommon(input, offer);
    if (!nonNegative(input.consumoPontaKwh) || !nonNegative(input.consumoCheiasKwh) ||
        !nonNegative(input.consumoVazioKwh) || !nonNegative(offer.precoPonta) ||
        !nonNegative(offer.precoCheias) || !nonNegative(offer.precoVazio)) {
      throw new RangeError("Faltam consumos ou preços tri-horários válidos.");
    }
    return result(
      input.consumoPontaKwh * offer.precoPonta +
      input.consumoCheiasKwh * offer.precoCheias +
      input.consumoVazioKwh * offer.precoVazio,
      input, offer
    );
  }

  function compare(input, offers) {
    if (!Array.isArray(offers)) throw new TypeError("A lista de ofertas é inválida.");
    const eligible = offers.map(offer => {
      try {
        let costs;
        if (offer.ciclo === "simples") costs = simple(input, offer);
        else if (offer.ciclo === "bi-horario") costs = biHourly(input, offer);
        else if (offer.ciclo === "tri-horario") costs = triHourly(input, offer);
        else return null;
        return { ...offer, custos: costs };
      } catch (_) {
        return null;
      }
    }).filter(Boolean);
    return eligible.sort((a, b) => a.custos.total - b.custos.total);
  }

  function topThreeBySupplier(rankedOffers, limit = 3) {
    if (!Array.isArray(rankedOffers)) return [];
    const bestBySupplier = new Map();
    for (const offer of rankedOffers) {
      const supplier = String(offer?.comercializador || "").trim();
      if (!supplier) continue;
      const key = supplier.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLocaleLowerCase("pt-PT");
      if (!bestBySupplier.has(key)) bestBySupplier.set(key, offer);
    }
    return Array.from(bestBySupplier.values())
      .sort((a, b) => a.custos.total - b.custos.total)
      .slice(0, Math.max(0, Math.floor(limit)));
  }

  return { simple, biHourly, triHourly, compare, topThreeBySupplier };
});
