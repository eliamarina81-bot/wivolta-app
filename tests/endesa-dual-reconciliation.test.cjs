const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const html=fs.readFileSync(require("node:path").join(__dirname,"..","index.html"),"utf8")+"<script>"+fs.readFileSync(require("node:path").join(__dirname,"..","lib/app-main.js"),"utf8")+"</script>";
const fixture=JSON.parse(fs.readFileSync(require("node:path").join(__dirname,"fixtures","endesa-dual-reconciliation.json"),"utf8"));
const start=html.indexOf("function extractInvoiceReconciliation(text){");
const end=html.indexOf("function parseFaturaText(text){",start);
assert.ok(start>=0&&end>start,"extrator de reconciliação disponível");
const context=vm.createContext({Date,Number,Math});
vm.runInContext(html.slice(start,end),context);
const result=context.extractInvoiceReconciliation(fixture.text);
test("Endesa: identifica ciclo principal e duração de 31 dias",()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(result.periodo_fatura)),fixture.periodo_fatura);
});
test("Endesa: mantém deduções em euros e nunca as confunde com kWh",()=>{
 const deductions=result.linhas.filter(x=>x.tipo_leitura==="acerto");
 assert.deepEqual(JSON.parse(JSON.stringify(deductions.map(x=>x.valor_eur))),[-36.62,-33.68,-23.94]);
 assert.ok(deductions.every(x=>x.kwh===null));
});
test("Endesa: classifica cada período individualmente",()=>{
 const estimated=result.linhas.find(x=>x.commodity==="luz"&&x.tipo_leitura==="estimado");
 const real=result.linhas.find(x=>x.commodity==="luz"&&x.tipo_leitura==="real");
 assert.equal(estimated.dentro_periodo_fatura,true);
 assert.equal(real.dentro_periodo_fatura,false);
});
test("Endesa: isola IEC de 889 kWh sem agregar ao consumo",()=>{
 assert.equal(result.taxa_iec_kwh,889);
 const iec=result.linhas.find(x=>x.tipo_leitura==="taxa_iec");
 assert.equal(iec.estado,"nao_agregar_ao_consumo");
 assert.equal(result.consumo_bruto_detetado.luz_kwh,null);
});
test("Endesa dual: mantém gás em m³ sem inventar kWh e bloqueia comparação",()=>{
 assert.equal(result.consumo_bruto_detetado.gas_m3,10);
 assert.equal(result.consumo_bruto_detetado.gas_escalao,3);
 assert.equal(result.consumo_bruto_detetado.gas_kwh,null);
 assert.equal(result.validacao.permitir_comparacao,false);
});
test("Endesa: conserva os totais separados por energia e total global",()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(result.totais_fatura)),fixture.totais_fatura);
});
