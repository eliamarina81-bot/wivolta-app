const test=require("node:test");const assert=require("node:assert/strict");
const engine=require("../lib/real-tariff-comparison.cjs");
const invoice={periodo:{inicio:"2026-10-01",fim:"2026-10-30"},ivaIncluido:false,
 eletricidade:{potenciaKva:6.9,ciclo:"simples",simplesKwh:300},
 gas:{consumoKwh:200,consumoM3:18,pcsKwhM3:11.11,escalao:2},
 tarifaAtual:{tipo:"dual",ivaIncluido:false,
  eletricidade:{ciclo:"simples",potenciaMinKva:6.9,potenciaMaxKva:6.9,precoSimples:0.2,termoFixoDia:0.4},
  gas:{escalao:2,precoKwh:0.1,termoFixoDia:0.2}}};
const good={tipo:"dual",plano:"Plano Real",ivaIncluido:false,
 eletricidade:{ciclo:"simples",potenciaKva:6.9,precoSimples:0.1,termoFixoDia:0.3},
 gas:{escalao:2,precoKwh:0.08,termoFixoDia:0.1}};
test("poupança real: período exato, termo fixo e energia discriminados",()=>{const r=engine.compareConfirmedInvoice(invoice,[good]);assert.equal(r.status,"compared");assert.equal(r.days,30);assert.ok(r.results[0].diferenca>0);assert.equal(r.results[0].custos.termoFixo,12);assert.equal(r.results[0].custos.energia,46);console.log("POUPANCA",JSON.stringify({dias:r.days,custos:r.results[0].custos,diferenca:r.results[0].diferenca}));});
test("oferta mais cara devolve diferença negativa",()=>{const expensive={...good,plano:"Mais cara",eletricidade:{...good.eletricidade,precoSimples:0.3},gas:{...good.gas,precoKwh:0.2}};const r=engine.compareConfirmedInvoice(invoice,[expensive]);assert.ok(r.results[0].diferenca<0);console.log("MAIS_CARA",r.results[0].diferenca);});
test("incompatibilidade de escalão de gás e opção horária é excluída",()=>{const wrong={...good,gas:{...good.gas,escalao:1},eletricidade:{...good.eletricidade,ciclo:"bi-horario"}};const r=engine.compareConfirmedInvoice(invoice,[wrong]);assert.equal(r.results.length,0);assert.ok(r.warnings.some(w=>/Escalão/.test(w.message)));assert.ok(r.warnings.some(w=>/Opção horária/.test(w.message)));});
test("ausência de tarifa real compatível devolve aviso",()=>{const r=engine.compareConfirmedInvoice(invoice,[]);assert.equal(r.status,"no_compatible_tariff");});
test("dados da fatura e tarifas incompletos não geram estimativas",()=>{const bad={...invoice,eletricidade:{...invoice.eletricidade,potenciaKva:null}};assert.equal(engine.compareConfirmedInvoice(bad,[good]).status,"insufficient_data");const incomplete={...good,gas:{...good.gas,precoKwh:null}};const r=engine.compareConfirmedInvoice(invoice,[incomplete]);assert.equal(r.results.length,0);assert.ok(r.warnings.length);});
test("base de IVA diferente bloqueia comparação",()=>{const r=engine.compareConfirmedInvoice(invoice,[{...good,ivaIncluido:true}]);assert.equal(r.results.length,0);assert.ok(r.warnings.some(w=>/IVA/.test(w.message)));});
test("avisos repetidos por várias ofertas com base de IVA incompatível aparecem apenas uma vez",()=>{const offers=Array.from({length:25},(_,i)=>({...good,plano:"Oferta "+i,ivaIncluido:true}));const r=engine.compareConfirmedInvoice(invoice,offers);const iva=r.warnings.filter(w=>/Base de IVA da oferta diferente ou não confirmada face à fatura/.test(w.message));assert.equal(iva.length,1);assert.equal(r.results.length,0);});
test("retratro só é exposto após confirmação manual",()=>{assert.equal(engine.exposeConfirmedInvoiceSnapshot({},false).status,"unconfirmed");const x=engine.exposeConfirmedInvoiceSnapshot({periodoInicio:"2026-10-01",periodoFim:"2026-10-30",potencia:"6.9",tarifa:"Simples",simples:"300",ivaIncluido:"Não"},true);assert.equal(x.snapshot.periodo.dias,30);assert.equal(x.snapshot.eletricidade.potenciaKva,6.9);});

test("Endesa dual com gás não identificado: compara apenas eletricidade sem inventar consumo nem bloquear",()=>{
 const raw={periodoInicio:"2026-11-01",periodoFim:"2026-11-30",ivaIncluido:"Não",potencia:"6.90",tarifa:"Simples",simples:"4323",gas:"",gasM3:"Não identificado",gasPcs:"Não identificado",gasEscalao:"3",precoSimples:"",termoEletricidade:""};
 const exposed=engine.exposeConfirmedInvoiceSnapshot(raw,true);
 assert.equal(exposed.status,"confirmed");
 assert.equal(exposed.snapshot.gas,null,"gás sem kWh explícito não entra no cálculo");
 assert.equal(exposed.snapshot.tarifaAtual.tipo,"electricidade");
 const electric={tipo:"electricidade",plano:"Oferta elétrica real",ivaIncluido:false,eletricidade:{ciclo:"simples",potenciaMinKva:6.9,potenciaMaxKva:6.9,precoSimples:0.12,termoFixoDia:0.25}};
 const result=engine.compareConfirmedInvoice(exposed.snapshot,[electric]);
 assert.equal(result.status,"compared");
 assert.equal(result.results.length,1);
 assert.equal(result.results[0].custoAtual,null);
 assert.equal(result.results[0].diferenca,null);
 assert.ok(result.warnings.some(w=>/poupança é confirmada na análise gratuita/.test(w.message)));
});


test("consumo anual confirmado permite comparar sem datas do período",()=>{
 const raw={potencia:"6.9",tarifa:"Simples",anualSimples:"3000",gasM3:"18",gasPcs:"11.11",gasEscalao:"1",ivaIncluido:"Não",precoSimples:"0.2",termoEletricidade:"0.3"};
 const exposed=engine.exposeConfirmedInvoiceSnapshot(raw,true);
 assert.equal(exposed.status,"confirmed");
 assert.equal(exposed.snapshot.periodo.dias,365);
 assert.equal(exposed.snapshot.eletricidade.simplesKwh,3000);
 assert.equal(exposed.snapshot.gas.consumoKwh,199.98,"gás em m³ convertido com PCS da fatura (18 x 11,11)");assert.equal(exposed.snapshot.gas.convertidoM3,true);
 const offer={tipo:"electricidade",plano:"Oferta anual",ivaIncluido:false,eletricidade:{ciclo:"simples",potenciaKva:6.9,precoSimples:0.1,termoFixoDia:0.25}};
 const result=engine.compareConfirmedInvoice(exposed.snapshot,[offer]);
 assert.equal(result.status,"compared");
 assert.equal(result.days,365);
 assert.equal(result.results[0].custos.termoFixo,91.25);
 assert.equal(result.results[0].custos.energia,300);
});
test("gás com consumo anual confirmado permite comparação sem datas e sem potência elétrica",()=>{
 const raw={tarifa:"Simples",anualGas:"1200",gasEscalao:"1",ivaIncluido:"Não",precoGas:"0.1",termoGas:"0.2"};
 const exposed=engine.exposeConfirmedInvoiceSnapshot(raw,true);
 assert.equal(exposed.snapshot.eletricidade,null);
 assert.equal(exposed.snapshot.gas.consumoKwh,1200);
 assert.equal(exposed.snapshot.periodo.dias,365);
 const offer={tipo:"gas",plano:"Gás anual",ivaIncluido:false,gas:{escalao:1,precoKwh:0.08,termoFixoDia:0.15}};
 const result=engine.compareConfirmedInvoice(exposed.snapshot,[offer]);
 assert.equal(result.status,"compared");
 assert.equal(result.results[0].custos.energia,96);
 assert.equal(result.results[0].custos.termoFixo,54.75);
});

test("tarifa social da fatura aplica-se a todas as ofertas (caso Bruna)",()=>{
 const raw={periodoInicio:"2026-09-22",periodoFim:"2026-10-21",potencia:"6.9",tarifa:"Simples",simples:"371",ivaIncluido:"Não",precoSimples:"0.1172",termoEletricidade:"0.3803",tarifaSocial:"sim"};
 const exposed=engine.exposeConfirmedInvoiceSnapshot(raw,true);
 assert.equal(exposed.snapshot.tarifaSocial,"sim");
 const endesa={tipo:"electricidade",plano:"Tarifa Digital",comercializador:"Endesa",ivaIncluido:false,eletricidade:{ciclo:"simples",potenciaMinKva:6.9,potenciaMaxKva:6.9,precoSimples:0.1399,termoFixoDia:0.35}};
 const r=engine.compareConfirmedInvoice(exposed.snapshot,[endesa]);
 assert.equal(r.results.length,1);
 assert.ok(Math.abs(r.results[0].tarifa.eletricidade.precoSimples-0.0926)<0.0001,r.results[0].tarifa.eletricidade.precoSimples);
 assert.equal(r.results[0].tarifaSocialAplicada,true);
 assert.ok(r.results[0].compensa,"Endesa com tarifa social fica mais barata que Galp atual 0,1172");
 assert.ok(r.warnings.some(w=>w.code==="SOCIAL_TARIFF_APPLIED"));
 // custo atual não é descontado outra vez
 assert.ok(Math.abs(r.results[0].custoAtual.total-(371*0.1172+30*0.3803))<0.01);
});
test("sem saber tarifa social: ofertas sem desconto e com nota",()=>{
 const inv={periodo:{dias:30},ivaIncluido:false,tarifaSocial:"nao-sei",eletricidade:{potenciaKva:6.9,ciclo:"simples",simplesKwh:371},tarifaAtual:{tipo:"electricidade",ivaIncluido:false,eletricidade:{ciclo:"simples",precoSimples:0.1172,termoFixoDia:0.3803}}};
 const offer={tipo:"electricidade",plano:"Digital",ivaIncluido:false,eletricidade:{ciclo:"simples",precoSimples:0.1399,termoFixoDia:0.35}};
 const r=engine.compareConfirmedInvoice(inv,[offer]);
 assert.equal(r.results[0].tarifa.eletricidade.precoSimples,0.1399);
 assert.equal(r.results[0].tarifaSocialAplicada,false);
 assert.ok(r.warnings.some(w=>w.code==="SOCIAL_TARIFF_UNKNOWN"));
});
test("tarifa social gás 31,2% em energia e termo fixo",()=>{
 const t=engine.aplicarTarifaSocial({tipo:"gas",gas:{escalao:2,precoKwh:0.1,termoFixoDia:0.2}},"sim");
 assert.ok(Math.abs(t.gas.precoKwh-0.0688)<1e-9);
 assert.ok(Math.abs(t.gas.termoFixoDia-0.1376)<1e-9);
});
