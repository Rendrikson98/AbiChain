# chain-adapters Specification

## Purpose

Desacoplar a aplicação da biblioteca de conexão blockchain, suportando bibliotecas intercambiáveis com garantia verificável de comportamento idêntico.

## Requirements

### Requirement: Bibliotecas suportadas
O sistema SHALL oferecer adaptadores para viem (versão 2) e web3.js (versão 1), cada um distribuído em pacote separado, de modo que a aplicação instale somente a biblioteca que usa.

#### Scenario: Instalação apenas do viem
- **GIVEN** uma aplicação que instalou somente o core e o adaptador viem
- **WHEN** a aplicação executa leituras e transações
- **THEN** o funcionamento não exige web3.js instalado

### Requirement: Troca de adaptador sem alterar a aplicação
O sistema SHALL permitir trocar o adaptador de uma rede alterando somente a configuração dessa rede, sem alteração nas chamadas da aplicação nem no formato dos valores, recibos e erros recebidos.

#### Scenario: Troca de web3.js para viem
- **GIVEN** uma aplicação funcionando com o adaptador web3.js v1 na rede `local`
- **WHEN** a configuração da rede `local` passa a usar o adaptador viem
- **THEN** as mesmas chamadas da aplicação produzem valores, recibos e erros no mesmo formato

### Requirement: Equivalência entre adaptadores
O sistema SHALL produzir, para a mesma ABI, o mesmo contrato, os mesmos argumentos e o mesmo estado da rede, saídas normalizadas idênticas em qualquer adaptador suportado, exceto em campos que variam por transação (`hash`, `blockNumber`).

#### Scenario: Mesma leitura em dois adaptadores
- **GIVEN** o mesmo contrato implantado em um nó local
- **WHEN** a mesma função de leitura é invocada pelo adaptador viem e pelo adaptador web3.js v1
- **THEN** os valores devolvidos são idênticos

#### Scenario: Mesmo revert em dois adaptadores
- **WHEN** a mesma transação que reverte com mensagem é executada pelos dois adaptadores
- **THEN** ambos lançam erro com mesmo `kind` e mesmo `reason`

### Requirement: Suíte de conformidade
O sistema SHALL incluir uma suíte de conformidade única, executável contra qualquer adaptador em um nó local, usando um contrato de teste sintético que cubra inteiros com e sem sinal, `address`, `bool`, `string`, `bytes`, `bytes<N>`, arrays dinâmicos e fixos, tuples aninhados, saídas com e sem nome, funções sobrecarregadas, funções e construtor `payable`, revert com e sem mensagem e transações concorrentes.

#### Scenario: Adaptador conforme
- **WHEN** a suíte de conformidade é executada contra um adaptador
- **THEN** todos os casos passam comparando com saídas esperadas únicas, compartilhadas por todos os adaptadores

#### Scenario: Novo adaptador
- **GIVEN** um adaptador para outra biblioteca de conexão
- **WHEN** a suíte de conformidade é executada contra ele
- **THEN** os casos que falham identificam exatamente as regras de normalização não atendidas

### Requirement: Espera de confirmação independente do adaptador
O sistema SHALL controlar a espera pela confirmação de transações, usando o adaptador apenas para enviar a transação e para cada consulta ao recibo, de modo que o intervalo de consulta e o tempo máximo sejam idênticos para qualquer adaptador na mesma configuração de rede.

#### Scenario: Mesma espera em dois adaptadores
- **GIVEN** duas redes com a mesma configuração de espera, uma com o adaptador viem e outra com o adaptador web3.js v1
- **WHEN** a mesma transação é executada nas duas redes
- **THEN** as duas consultam o recibo no mesmo intervalo e o evento de telemetria de cada uma informa o número de consultas feitas

#### Scenario: Nenhuma consulta após o timeout
- **WHEN** uma transação estoura o tempo máximo de confirmação em qualquer adaptador
- **THEN** o adaptador não faz novas consultas ao nó sobre essa transação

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
