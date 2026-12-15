# nonce-management Specification

## Purpose

Permitir que uma aplicação envie transações concorrentes a partir da mesma conta na mesma rede sem conflitos de nonce.

## Requirements

### Requirement: Nonces sequenciais sob concorrência
O sistema SHALL atribuir nonces consecutivos e únicos às transações enviadas concorrentemente pela mesma conta na mesma rede, inclusive deploys, independentemente do adaptador.

#### Scenario: Dez transações simultâneas
- **WHEN** a aplicação dispara dez transações da mesma conta na mesma rede sem aguardar uma à outra
- **THEN** as dez transações são confirmadas com nonces consecutivos e nenhuma falha por conflito de nonce

### Requirement: Contadores independentes por rede e conta
O sistema SHALL manter a sequência de nonce separada para cada combinação de rede e conta.

#### Scenario: Mesma conta em duas redes
- **WHEN** a aplicação envia transações da mesma conta nas redes `local` e `sepolia` ao mesmo tempo
- **THEN** a sequência de nonce de cada rede avança de forma independente

### Requirement: Ressincronização após falha
O sistema SHALL ressincronizar a sequência com o nonce pendente informado pela rede quando uma transação falha antes de ser aceita pelo nó ou quando a rede rejeita um nonce.

#### Scenario: Transação rejeitada antes do envio
- **GIVEN** uma transação que falha na estimativa de gas por revert
- **WHEN** a aplicação envia a transação seguinte
- **THEN** a transação seguinte usa o nonce correto e é confirmada

#### Scenario: Conta usada por outra ferramenta
- **GIVEN** a conta enviou uma transação por fora da biblioteca
- **WHEN** a próxima transação da biblioteca é rejeitada por nonce desatualizado
- **THEN** o sistema lança erro com `kind` igual a `nonce` e a transação seguinte usa o nonce ressincronizado
