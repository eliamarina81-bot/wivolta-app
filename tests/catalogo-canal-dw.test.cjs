const test=require('node:test');const assert=require('node:assert');
const c=require('../data/catalogo-ofertas.json');
test('catálogo só tem ofertas com ficha do canal DW, sem Endesa Digital/Simples/Tranquilidade',()=>{
  const ids=c.offers.map(o=>o.id);
  for(const bad of ['endesa-digital-eletricidade-2026','endesa-digital-gas-2026','endesa-simples-eletricidade-2026','endesa-simples-gas-2026','endesa-tranquilidade-eletricidade-2026'])
    assert.ok(!ids.includes(bad),bad+' não deve estar no catálogo');
  for(const o of c.offers){
    const src=(o.sourceFiles||[]).join(' ');
    assert.ok(!/^https?:\/\//.test(src.trim()),o.id+' só tem fonte de site público: '+src);
  }
});
