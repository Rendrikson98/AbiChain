# telemetry Specification

## Purpose

Medir cada operação da biblioteca, decompondo-a em fases e registrando gas e custo, para permitir avaliar o overhead da camada, comparar adaptadores e calibrar a margem de gas, sem interferir na operação medida.

## Requirements

### Requirement: Telemetria opcional por callback
O sistema SHALL aceitar, na criação da instância, uma função de callback de telemetria opcional. Sem callback, o sistema MUST NOT coletar medições nem emitir eventos.

#### Scenario: Callback configurado
- **GIVEN** uma instância criada com callback de telemetria
- **WHEN** a aplicação executa uma leitura
- **THEN** o callback recebe exatamente um evento para essa leitura

#### Scenario: Sem callback
- **GIVEN** uma instância criada sem callback de telemetria
- **WHEN** a aplicação executa leituras e transações
- **THEN** as operações se comportam como antes e nenhum evento é emitido

### Requirement: Um evento por operação
O sistema SHALL emitir um evento ao término de cada leitura, transação ou deploy, com sucesso ou erro. Em execuções sobre várias redes, o sistema SHALL emitir um evento por rede.

#### Scenario: Execução em todas as redes
- **GIVEN** um contrato com endereço em três redes e callback configurado
- **WHEN** a aplicação executa uma transação com `all()`
- **THEN** o callback recebe três eventos, um com o nome de cada rede

#### Scenario: Deploy em várias redes
- **WHEN** a aplicação faz deploy em duas redes
- **THEN** o callback recebe dois eventos com operação `deploy`

### Requirement: Identificação da operação
Cada evento SHALL identificar a rede, o adaptador, o contrato (quando nomeado), a função (assinatura resolvida, ou `constructor` em deploy), o tipo de operação (`read`, `write` ou `deploy`) e o status (`ok` ou `error`).

#### Scenario: Evento de transação bem-sucedida
- **WHEN** uma transação na rede `local` com o adaptador viem é confirmada
- **THEN** o evento traz rede `local`, adaptador `viem`, a assinatura da função, operação `write` e status `ok`

### Requirement: Duração por fase
Cada evento SHALL trazer a duração em milissegundos de cada fase executada e a duração total. Leituras: `validate`, `call`, `normalize`. Transações e deploys: `validate`, `estimate`, `fee`, `nonce`, `submit`, `receipt`, `normalize`. Fases não executadas MUST ser omitidas.

#### Scenario: Fases de uma transação
- **WHEN** uma transação sem `gas` explícito é confirmada
- **THEN** o evento traz duração para `validate`, `estimate`, `fee`, `nonce`, `submit`, `receipt` e `normalize`, e a duração total não é menor que a soma das fases

#### Scenario: Gas informado pela aplicação
- **WHEN** a aplicação informa `gas` explícito em uma transação
- **THEN** o evento não traz a fase `estimate`

### Requirement: Erro no evento
Quando a operação falha, o evento SHALL trazer o `kind` do erro normalizado e a fase em que a falha ocorreu, contendo as durações das fases concluídas até ali.

#### Scenario: Revert na estimativa
- **WHEN** uma transação reverte durante a estimativa de gas
- **THEN** o evento traz status `error`, `kind` `revert`, fase de falha `estimate` e a duração de `validate`

#### Scenario: Argumento inválido
- **WHEN** a aplicação chama uma função com argumento incompatível com a ABI
- **THEN** o evento traz status `error`, `kind` `invalid-argument` e fase de falha `validate`

### Requirement: Dados de gas e custo
Eventos de transação e deploy SHALL trazer, quando disponíveis, a estimativa de gas, o limite enviado, o `gasUsed`, o preço efetivo, o custo em wei e o número de consultas feitas até obter o recibo.

#### Scenario: Avaliação da margem
- **GIVEN** a margem de gas padrão de 20%
- **WHEN** uma transação sem `gas` explícito é confirmada
- **THEN** o evento traz a estimativa, o limite igual à estimativa acrescida de 20% e o `gasUsed` do recibo

#### Scenario: Gas informado sem estimativa
- **WHEN** a aplicação informa `gas` explícito
- **THEN** o evento traz o limite enviado e não traz estimativa

### Requirement: Telemetria não interfere na operação
O sistema SHALL invocar o callback sem aguardar seu resultado e MUST descartar qualquer erro lançado por ele, sem alterar o valor devolvido nem o erro lançado pela operação.

#### Scenario: Callback que lança erro
- **GIVEN** um callback de telemetria que lança erro
- **WHEN** a aplicação executa uma transação válida
- **THEN** a aplicação recebe o recibo normalmente

#### Scenario: Callback assíncrono lento
- **GIVEN** um callback que devolve uma promise que demora a resolver
- **WHEN** a aplicação executa uma leitura
- **THEN** a leitura resolve sem esperar o callback
