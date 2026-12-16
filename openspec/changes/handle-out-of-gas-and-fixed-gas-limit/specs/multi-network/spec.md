## MODIFIED Requirements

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
