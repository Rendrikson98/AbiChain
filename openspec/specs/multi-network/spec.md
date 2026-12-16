# multi-network Specification

## Purpose

Permitir que uma única aplicação opere simultaneamente em várias redes blockchain, cada uma com sua própria conexão, conta e biblioteca de conexão.

## Requirements

### Requirement: Registro de redes
O sistema SHALL aceitar a configuração de várias redes nomeadas em uma única instância, cada uma com seu próprio endereço RPC, chave privada opcional e adaptador.

#### Scenario: Duas redes com adaptadores diferentes
- **GIVEN** a rede `local` configurada com o adaptador web3.js v1 e a rede `sepolia` com o adaptador viem
- **WHEN** a aplicação invoca a mesma função de leitura nas duas redes
- **THEN** cada chamada é atendida pelo adaptador da sua rede

#### Scenario: Rede não registrada
- **WHEN** a aplicação solicita uma rede que não foi configurada
- **THEN** o sistema lança um erro de configuração que nomeia a rede

### Requirement: Padrões de gas por rede
O sistema SHALL aceitar, na configuração de cada rede, valores padrão de `gas`, `gasMargin`, `maxFeePerGas`, `maxPriorityFeePerGas`, `gasPrice` e `maxCostWei`, aplicados a todas as transações e deploys daquela rede, validados no momento da configuração. Com `gas` definido na rede, o sistema SHALL usar esse limite sem estimar, salvo quando a chamada informar o seu.

#### Scenario: Padrões distintos por rede
- **GIVEN** a rede `local` com `gasPrice` e a rede `sepolia` com `maxFeePerGas` e `maxPriorityFeePerGas`
- **WHEN** a aplicação executa a mesma transação com `all()`
- **THEN** cada rede envia a transação com o seu próprio modelo de preço

#### Scenario: Configuração de rede inválida
- **WHEN** a aplicação configura uma rede com `gasPrice` e `maxFeePerGas` ao mesmo tempo
- **THEN** o sistema lança um erro de configuração ao criar a instância

#### Scenario: Limite fixo da rede
- **GIVEN** a rede configurada com `gas: 500000n`
- **WHEN** a aplicação invoca uma transação e um deploy sem informar `gas`
- **THEN** os dois são enviados com limite 500000, sem estimar

#### Scenario: Limite inválido na rede
- **WHEN** a aplicação configura uma rede com `gas` zero ou negativo
- **THEN** o sistema lança um erro de configuração ao criar a instância

### Requirement: Endereço do contrato por rede
O sistema SHALL permitir registrar um contrato com um endereço distinto por rede, usando a mesma ABI.

#### Scenario: Contrato ausente em uma rede
- **GIVEN** um contrato registrado apenas na rede `sepolia`
- **WHEN** a aplicação invoca uma função dele na rede `local`
- **THEN** o sistema lança um erro de configuração informando que o contrato não tem endereço nessa rede

### Requirement: Execução em uma rede
O sistema SHALL permitir selecionar uma rede específica para a execução de uma função do contrato.

#### Scenario: Seleção de rede
- **WHEN** a aplicação invoca `contrato.on('sepolia').balanceOf(addr)`
- **THEN** a leitura é executada somente na rede `sepolia`

### Requirement: Execução em todas as redes
O sistema SHALL permitir executar uma função em todas as redes em que o contrato tem endereço, em paralelo, devolvendo um resultado por rede em que cada entrada indica sucesso com o valor ou falha com o erro.

#### Scenario: Leitura em paralelo
- **GIVEN** um contrato registrado nas redes `local` e `sepolia`
- **WHEN** a aplicação invoca `contrato.all().balanceOf(addr)`
- **THEN** o sistema devolve um objeto com uma entrada para `local` e outra para `sepolia`, cada uma com o valor normalizado

#### Scenario: Falha isolada
- **GIVEN** a rede `sepolia` inacessível
- **WHEN** a aplicação invoca `contrato.all().balanceOf(addr)`
- **THEN** a entrada `sepolia` contém o erro e a entrada `local` contém o valor, sem que a chamada lance exceção

### Requirement: Deploy em várias redes
O sistema SHALL permitir implantar o mesmo contrato em uma lista de redes em uma única chamada, devolvendo por rede o endereço e o recibo ou o erro.

#### Scenario: Deploy em duas redes
- **WHEN** a aplicação implanta um contrato nas redes `local` e `sepolia`
- **THEN** o sistema devolve, para cada rede, o endereço implantado e o recibo

#### Scenario: Falha em uma das redes
- **GIVEN** a conta da rede `sepolia` sem saldo
- **WHEN** a aplicação implanta o contrato nas redes `local` e `sepolia`
- **THEN** o deploy em `local` é concluído e a entrada `sepolia` contém erro do tipo saldo insuficiente

### Requirement: Isolamento entre redes
O sistema SHALL manter conexão, conta, nonce, configuração de gas e adaptador de cada rede independentes, de modo que a falha ou lentidão de uma rede não altere o resultado das demais.

#### Scenario: Rede lenta
- **GIVEN** a rede `sepolia` com tempo de resposta alto
- **WHEN** a aplicação executa uma leitura em `local`
- **THEN** a leitura em `local` é concluída sem aguardar `sepolia`

### Requirement: Espera de confirmação por rede
O sistema SHALL aguardar a inclusão de uma transação em bloco consultando o recibo em intervalo fixo, configurável por rede (padrão 1 s), até o tempo máximo de confirmação da rede (padrão 120 s). Ao atingir o tempo máximo, o sistema MUST parar de consultar e lançar erro `timeout`.

#### Scenario: Intervalos distintos por rede
- **GIVEN** a rede `local` com intervalo de 50 ms e a rede `sepolia` com o padrão
- **WHEN** a aplicação executa uma transação em cada rede
- **THEN** a rede `local` consulta o recibo a cada 50 ms e a rede `sepolia` a cada 1 s

#### Scenario: Tempo máximo atingido
- **GIVEN** uma rede com tempo máximo de confirmação de 200 ms e uma transação que não é minerada
- **WHEN** a aplicação executa a transação
- **THEN** o sistema lança erro `timeout` e nenhuma consulta ao recibo é feita após o erro

#### Scenario: Configuração de espera inválida
- **WHEN** a aplicação configura uma rede com intervalo de consulta ou tempo máximo não positivo
- **THEN** o sistema lança um erro de configuração ao criar a instância
