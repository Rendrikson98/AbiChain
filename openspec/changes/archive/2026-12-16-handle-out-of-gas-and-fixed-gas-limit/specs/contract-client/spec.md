## MODIFIED Requirements

### Requirement: Limite de gas
O sistema SHALL usar o limite de gas informado quando houver, na chamada ou como padrão da rede, com a chamada prevalecendo; sem nenhum dos dois, SHALL estimar o gas e acrescentar a margem configurada, que por padrão é 20%.

#### Scenario: Gas não informado
- **WHEN** a aplicação invoca uma transação sem informar `gas` nem margem, numa rede sem `gas`
- **THEN** o sistema envia a transação com limite igual à estimativa acrescida de 20%

#### Scenario: Margem configurada
- **WHEN** a aplicação invoca uma transação com `gasMargin: 0.5`
- **THEN** o limite enviado é a estimativa acrescida de 50%

#### Scenario: Limite explícito
- **WHEN** a aplicação informa `gas: 100000n`
- **THEN** o sistema não estima e envia a transação com limite 100000

#### Scenario: Margem inválida
- **WHEN** a aplicação informa `gasMargin` negativo
- **THEN** o sistema lança um erro de argumento inválido sem acessar a rede

#### Scenario: Chamada sobrepõe o limite da rede
- **GIVEN** a rede configurada com `gas: 500000n`
- **WHEN** a aplicação invoca uma transação com `gas: 100000n`
- **THEN** a transação é enviada com limite 100000
