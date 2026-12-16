# rest-handler Specification

## Purpose

Expor por HTTP as funções de contratos a partir da ABI, como um handler independente de framework, com rotas de escrita protegidas por allowlist, autorização da aplicação e teto de custo.

## Requirements

### Requirement: Handler independente de framework
O sistema SHALL fornecer um handler que recebe um `Request` da API Web padrão e devolve uma `Response`, sem depender de framework HTTP, e uma ponte para servidores `node:http` e compatíveis.

#### Scenario: Mesmo handler em dois frameworks
- **GIVEN** um handler criado uma vez
- **WHEN** ele é plugado em um framework baseado em `Request`/`Response` e em um servidor Express pela ponte
- **THEN** a mesma requisição de leitura devolve o mesmo status e o mesmo corpo nos dois

### Requirement: Rotas de leitura
O sistema SHALL expor cada função `view` ou `pure` de um contrato registrado como `GET /{rede}/{contrato}/{função}`, recebendo os argumentos como array JSON no parâmetro `args` e devolvendo `{ "result": ... }`. Funções sobrecarregadas MUST aceitar a assinatura completa no lugar do nome.

#### Scenario: Leitura com argumentos
- **WHEN** o cliente envia `GET /local/Token/balanceOf?args=["0x5B38Da6a701c568545dCfcB03FcB875f56beddC4"]`
- **THEN** o sistema responde 200 com `{ "result": "<saldo em decimal>" }`

#### Scenario: Rede, contrato ou função inexistente
- **WHEN** o cliente requisita uma rede não configurada, um contrato não registrado ou uma função que não existe ou não é exposta
- **THEN** o sistema responde 404 sem acessar a rede

#### Scenario: Leitura por POST
- **WHEN** o cliente envia `POST` para uma função `view`
- **THEN** o sistema responde 405

### Requirement: Serialização JSON
O sistema SHALL serializar inteiros como string decimal e manter endereços em checksum, bytes em hex minúsculo, structs como objetos e arrays como arrays. Na entrada, inteiros MUST ser aceitos como string decimal ou número inteiro seguro.

#### Scenario: Inteiro maior que 2^53
- **WHEN** uma leitura devolve `10^30`
- **THEN** o corpo traz `"1000000000000000000000000000000"` como string

#### Scenario: Argumento inválido
- **WHEN** o cliente envia um argumento incompatível com o tipo da ABI ou JSON malformado
- **THEN** o sistema responde 400 com `kind` `invalid-argument` sem acessar a rede

### Requirement: Escrita desligada por padrão
O sistema SHALL expor como rota de transação (`POST /{rede}/{contrato}/{função}`) somente as funções `nonpayable` ou `payable` listadas na allowlist de escrita do contrato. Sem allowlist, nenhuma rota de escrita MUST existir.

#### Scenario: Função de escrita não listada
- **GIVEN** um contrato registrado sem `transfer` na allowlist
- **WHEN** o cliente envia `POST /local/Token/transfer`
- **THEN** o sistema responde 404 e nenhuma transação é enviada

#### Scenario: Função listada
- **GIVEN** `transfer` na allowlist e a chamada autorizada
- **WHEN** o cliente envia `POST /local/Token/transfer` com `{ "args": [...] }`
- **THEN** o sistema responde 200 com `{ "receipt": ... }` normalizado

#### Scenario: Allowlist com função inexistente ou de leitura
- **WHEN** a aplicação lista na allowlist uma função que não existe na ABI ou que é `view`/`pure`
- **THEN** o sistema lança erro de configuração ao criar o handler

### Requirement: Autorização obrigatória na escrita
O sistema SHALL exigir um hook de autorização da aplicação quando houver qualquer função de escrita exposta e SHALL chamá-lo antes de cada chamada com a requisição e a chamada resolvida (rede, contrato, função, operação, argumentos). Recusa MUST resultar em 403 sem acessar a rede.

#### Scenario: Escrita sem hook
- **WHEN** a aplicação cria o handler com allowlist de escrita e sem hook de autorização
- **THEN** o sistema lança erro de configuração

#### Scenario: Chamada recusada
- **GIVEN** um hook que recusa a requisição
- **WHEN** o cliente envia uma transação permitida pela allowlist
- **THEN** o sistema responde 403 e nenhuma transação é enviada

#### Scenario: Hook que falha
- **WHEN** o hook de autorização lança erro
- **THEN** o sistema responde 500 sem executar a chamada e sem expor a mensagem do erro

### Requirement: Teto de custo obrigatório na escrita
O sistema SHALL recusar, na criação do handler, a exposição de escrita em rede sem `maxCostWei` configurado.

#### Scenario: Rede sem teto
- **GIVEN** um contrato com allowlist de escrita e endereço na rede `local`, sem `maxCostWei` nos padrões da rede
- **WHEN** a aplicação cria o handler
- **THEN** o sistema lança erro de configuração que nomeia a rede

### Requirement: Opções aceitas do cliente
O sistema SHALL aceitar do cliente somente `value`, e apenas em funções `payable`; qualquer outra opção (`gas`, preço, margem, teto) MUST ser recusada com 400.

#### Scenario: Cliente tenta definir preço
- **WHEN** o cliente envia `{ "args": [], "options": { "gasPrice": "1" } }`
- **THEN** o sistema responde 400 e nenhuma transação é enviada

#### Scenario: Valor em função payable
- **WHEN** o cliente envia `{ "args": [], "options": { "value": "1000" } }` para uma função `payable` permitida e autorizada
- **THEN** a transação é enviada com `value` 1000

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

### Requirement: Documento OpenAPI
O sistema SHALL servir em `GET /openapi.json` um documento OpenAPI 3.1 gerado da ABI, contendo somente as rotas expostas, com esquemas de entrada e saída derivados dos tipos da ABI.

#### Scenario: Somente rotas expostas
- **GIVEN** um contrato com uma função de leitura e duas de escrita, uma delas na allowlist
- **WHEN** o cliente requisita `GET /openapi.json`
- **THEN** o documento descreve a rota `GET` da leitura e a rota `POST` da função listada, e não a outra

#### Scenario: Tipos da ABI no esquema
- **WHEN** uma função recebe `uint256` e `address`
- **THEN** o esquema descreve o inteiro como string decimal e o endereço como string hex de 20 bytes
