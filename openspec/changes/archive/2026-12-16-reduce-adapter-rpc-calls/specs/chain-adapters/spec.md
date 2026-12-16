# Spec Delta

## ADDED Requirements

### Requirement: Envio sem consultas redundantes ao nó
O sistema SHALL enviar cada transação ou deploy, depois de o core definir gas, taxa e nonce, com uma única chamada ao nó, sem consultar de novo estimativa, taxa, nonce ou identificador da rede. Cada adaptador SHALL consultar o identificador da rede (`chainId`) no máximo uma vez durante sua existência.

#### Scenario: Transação sem chamadas extras no envio
- **GIVEN** uma rede com qualquer adaptador que já executou uma transação
- **WHEN** uma nova transação é executada
- **THEN** o envio usa exatamente uma chamada `eth_sendRawTransaction` e a operação inteira não faz nenhuma chamada `eth_chainId`, `eth_fillTransaction` ou `eth_getTransactionCount`

#### Scenario: Deploy sem chamadas extras no envio
- **GIVEN** uma rede com qualquer adaptador que já executou uma transação
- **WHEN** um deploy é executado
- **THEN** o envio usa exatamente uma chamada `eth_sendRawTransaction` e a operação inteira não faz nenhuma chamada `eth_chainId`, `eth_fillTransaction` ou `eth_getTransactionCount`

#### Scenario: Mesmo número de chamadas de envio em dois adaptadores
- **WHEN** a mesma sequência de transações é executada com o adaptador viem e com o adaptador web3.js v1
- **THEN** a suíte de conformidade conta as chamadas ao nó de cada uma e encontra, nos dois, uma chamada `eth_sendRawTransaction` por transação e uma única chamada `eth_chainId` no total
