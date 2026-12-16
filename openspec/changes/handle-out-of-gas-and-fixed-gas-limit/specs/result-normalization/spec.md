## MODIFIED Requirements

### Requirement: Erro normalizado
O sistema SHALL lançar todo erro como um erro único da biblioteca contendo `network`, `contract`, `fn`, `kind`, `reason` legível e `cause` com o erro original, onde `kind` é um de `revert`, `out-of-gas`, `rpc`, `funds`, `nonce`, `timeout`, `invalid-argument`, `config` ou `unknown`. Uma transação minerada e revertida que consumiu todo o limite de gas enviado, sem motivo de revert obtido pelo replay, SHALL ser lançada com `kind` igual a `out-of-gas` e `reason` informando o limite esgotado.

#### Scenario: Revert com mensagem
- **WHEN** uma transação reverte com `require(false, "Only owner")`
- **THEN** o sistema lança erro com `kind` igual a `revert` e `reason` igual a `Only owner`

#### Scenario: Revert sem mensagem
- **WHEN** uma transação reverte sem mensagem
- **THEN** o sistema lança erro com `kind` igual a `revert` e `reason` indicando revert sem motivo

#### Scenario: Erro não classificado
- **WHEN** a biblioteca de conexão produz um erro em formato desconhecido
- **THEN** o sistema lança erro com `kind` igual a `unknown` e o erro original em `cause`

#### Scenario: Limite de gas esgotado
- **WHEN** uma transação é enviada com um limite de gas abaixo do necessário, é minerada e reverte consumindo todo o limite
- **THEN** o sistema lança erro com `kind` igual a `out-of-gas`, `reason` contendo o limite enviado e o recibo em `cause`
