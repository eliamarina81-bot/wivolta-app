# Motor de comparação Wivolta — contrato de cálculo

Estado: implementação inicial isolada em branch de testes. Ainda não ligada ao formulário público nem ao catálogo de produção.

## Unidade e período
- Preços de energia em EUR/kWh.
- Termo fixo em EUR/dia.
- Consumos e termo fixo são multiplicados pelo mesmo período (365 dias por defeito; pode ser indicado outro número de dias).
- O resultado é uma estimativa de energia + termo fixo, sem taxas adicionais não modeladas. O campo ivaIncluido apenas informa se o preço de origem inclui IVA; não calcula nem remove IVA.

## Ciclos
- Simples: consumo simples × preço simples.
- Bi-horário: consumo fora de vazio × preço fora de vazio + consumo vazio × preço vazio.
- Tri-horário: consumo ponta × preço ponta + consumo cheias × preço cheias + consumo vazio × preço vazio.
- Não se distribui consumo por percentagens presumidas. O motor exige os kWh por período para bi e tri-horário.

## Elegibilidade e descontos
- Potência fora do intervalo da oferta invalida a oferta.
- Preços/consumos em falta ou negativos invalidam a oferta.
- Descontos anunciados não são aplicados ao custo; ficam apenas como informação comercial até validação das condições.
- O motor não declara poupança face à fatura atual. Isso exige calcular também a fatura atual com os seus preços, período, impostos e condições.

## Limites atuais
- Não cobre gás, tarifas indexadas variáveis, taxas de acesso à rede separadas, serviços obrigatórios, fidelização, penalizações, campanhas condicionais nem comparação de faturas com períodos diferentes.
- Antes de ligar à interface: mapear os nomes reais das colunas Supabase, confirmar IVA/unidades, filtrar estado e validade e testar com faturas de referência.
