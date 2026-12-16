## MODIFIED Requirements

### Requirement: Erros mapeados para status HTTP
O sistema SHALL responder erros com corpo `{ "error": { "kind", "reason" } }` e status por `kind`: `invalid-argument` 400, `revert`, `out-of-gas` e `funds` 422, `nonce` 409, `rpc` 502, `timeout` 504, `config` e `unknown` 500. O corpo MUST NOT incluir a causa original do erro.

#### Scenario: Revert
- **WHEN** uma transação reverte com motivo "Only owner"
- **THEN** o sistema responde 422 com `{ "error": { "kind": "revert", "reason": "Only owner" } }`

#### Scenario: Nó inacessível
- **WHEN** o RPC da rede está fora do ar
- **THEN** o sistema responde 502 com `kind` `rpc`

#### Scenario: Limite de gas esgotado
- **WHEN** uma transação exposta esgota o limite de gas
- **THEN** o sistema responde 422 com `kind` `out-of-gas`
