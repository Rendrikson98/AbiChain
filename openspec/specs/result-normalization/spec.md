# result-normalization Specification

## Purpose

Garantir que a aplicação receba valores, recibos e erros sempre no mesmo formato, determinado apenas pelos tipos da ABI, independentemente da biblioteca de conexão utilizada.

## Requirements

### Requirement: Inteiros como bigint
O sistema SHALL devolver todo valor de tipo `uint<N>` ou `int<N>`, inclusive `enum` representado como `uint8`, como `bigint`, preservando o sinal.

#### Scenario: uint256 grande
- **WHEN** uma função retorna `uint256` com valor 10^30
- **THEN** a aplicação recebe o `bigint` 10^30 sem perda de precisão

#### Scenario: int negativo
- **WHEN** uma função retorna `int256` com valor -5
- **THEN** a aplicação recebe o `bigint` -5

### Requirement: Endereços em checksum
O sistema SHALL devolver todo valor de tipo `address` como string no formato de checksum EIP-55.

#### Scenario: Endereço retornado
- **WHEN** uma função retorna um `address`
- **THEN** a aplicação recebe o endereço com prefixo `0x` e capitalização EIP-55

### Requirement: Bytes, bool e string
O sistema SHALL devolver `bytes` e `bytes<N>` como string hexadecimal minúscula com prefixo `0x`, `bool` como booleano e `string` como string.

#### Scenario: bytes32
- **WHEN** uma função retorna `bytes32`
- **THEN** a aplicação recebe uma string `0x` seguida de 64 caracteres hexadecimais minúsculos

### Requirement: Arrays
O sistema SHALL devolver arrays dinâmicos e de tamanho fixo como array, normalizando cada item pelo tipo do elemento.

#### Scenario: Array de uint
- **WHEN** uma função retorna `uint256[]` com três itens
- **THEN** a aplicação recebe um array com três `bigint`

### Requirement: Tuples e structs
O sistema SHALL devolver um `tuple` como objeto contendo somente as chaves nomeadas quando todos os componentes têm nome, e como array quando algum componente não tem nome, aplicando a regra recursivamente.

#### Scenario: Struct nomeado
- **WHEN** uma função retorna um struct com campos `total` (uint256) e `owner` (address)
- **THEN** a aplicação recebe `{ total: <bigint>, owner: <endereço checksum> }`, sem chaves numéricas

#### Scenario: Struct aninhado em array
- **WHEN** uma função retorna um array de structs que contêm outro struct
- **THEN** cada item e cada struct interno seguem as mesmas regras de normalização

### Requirement: Forma do retorno
O sistema SHALL devolver o próprio valor quando a função tem uma única saída, aplicar a regra de tuple quando tem várias saídas e devolver `undefined` quando não tem saídas.

#### Scenario: Saída única
- **WHEN** uma função `view` declara uma única saída `uint256`
- **THEN** a aplicação recebe o `bigint` diretamente, sem objeto envolvendo

#### Scenario: Várias saídas nomeadas
- **WHEN** uma função declara as saídas `reserve0` e `reserve1`
- **THEN** a aplicação recebe `{ reserve0, reserve1 }`

### Requirement: Recibo normalizado
O sistema SHALL devolver, para toda transação e deploy confirmados, um recibo com `network`, `hash`, `status`, `blockNumber`, `gasUsed`, `effectiveGasPrice`, `costWei` (gasUsed × effectiveGasPrice) e, em deploys, `contractAddress`, com valores numéricos em `bigint`.

#### Scenario: Recibo de transação
- **WHEN** uma transação é confirmada
- **THEN** o recibo contém todos os campos listados e `costWei` igual a `gasUsed` × `effectiveGasPrice`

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

### Requirement: Normalização independente de aplicação
O sistema SHALL determinar a normalização exclusivamente pelos tipos declarados na ABI, sem regras específicas para nomes de funções ou contratos.

#### Scenario: Contrato arbitrário
- **GIVEN** a ABI de um contrato nunca usado antes pela biblioteca
- **WHEN** a aplicação invoca qualquer de suas funções
- **THEN** os valores são normalizados pelas mesmas regras de tipo, sem configuração adicional
