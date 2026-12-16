# Spec Delta

## ADDED Requirements

### Requirement: Espera de confirmação independente do adaptador
O sistema SHALL controlar a espera pela confirmação de transações, usando o adaptador apenas para enviar a transação e para cada consulta ao recibo, de modo que o intervalo de consulta e o tempo máximo sejam idênticos para qualquer adaptador na mesma configuração de rede.

#### Scenario: Mesma espera em dois adaptadores
- **GIVEN** duas redes com a mesma configuração de espera, uma com o adaptador viem e outra com o adaptador web3.js v1
- **WHEN** a mesma transação é executada nas duas redes
- **THEN** as duas consultam o recibo no mesmo intervalo e o evento de telemetria de cada uma informa o número de consultas feitas

#### Scenario: Nenhuma consulta após o timeout
- **WHEN** uma transação estoura o tempo máximo de confirmação em qualquer adaptador
- **THEN** o adaptador não faz novas consultas ao nó sobre essa transação
