# contract-client Specification

## Purpose

Expor à aplicação as funções de um contrato inteligente a partir apenas da sua ABI, sem que o desenvolvedor escreva código de acesso por função.

## Requirements

### Requirement: Funções derivadas da ABI
O sistema SHALL disponibilizar, para cada função declarada na ABI de um contrato, um método de mesmo nome que a aplicação pode invocar sem nenhuma definição adicional.

#### Scenario: Função disponível sem definição manual
- **GIVEN** uma ABI que declara a função `balanceOf(address)`
- **WHEN** a aplicação registra o contrato com essa ABI e um endereço
- **THEN** o método `balanceOf` está disponível para invocação

#### Scenario: Função inexistente
- **WHEN** a aplicação invoca um nome que não existe na ABI
- **THEN** o sistema lança um erro de argumento inválido sem acessar a rede

### Requirement: Leitura para funções view e pure
O sistema SHALL executar funções com `stateMutability` `view` ou `pure` como leitura, sem assinatura e sem custo de gas, devolvendo o valor normalizado.

#### Scenario: Leitura sem chave privada
- **GIVEN** uma rede configurada sem chave privada
- **WHEN** a aplicação invoca uma função `view`
- **THEN** o sistema devolve o valor de retorno normalizado

### Requirement: Transação para funções nonpayable e payable
O sistema SHALL executar funções `nonpayable` e `payable` como transação assinada pela conta da rede, aguardar sua inclusão em bloco e devolver o recibo normalizado.

#### Scenario: Transação confirmada
- **WHEN** a aplicação invoca uma função `nonpayable` com argumentos válidos
- **THEN** o sistema devolve o recibo normalizado com status de sucesso

#### Scenario: Transação sem chave privada
- **GIVEN** uma rede configurada sem chave privada
- **WHEN** a aplicação invoca uma função `nonpayable`
- **THEN** o sistema lança um erro de configuração sem acessar a rede

### Requirement: Opções da chamada
O sistema SHALL tratar um argumento adicional além das entradas declaradas na ABI como objeto de opções, aceitando `value` (somente em funções `payable`), `gas`, `gasMargin`, `maxFeePerGas`, `maxPriorityFeePerGas`, `gasPrice` e `maxCostWei`.

#### Scenario: Envio de valor em função payable
- **WHEN** a aplicação invoca uma função `payable` com `{ value: 1000n }` como último argumento
- **THEN** a transação transfere 1000 wei ao contrato

#### Scenario: Valor em função não payable
- **WHEN** a aplicação informa `value` em uma função `nonpayable`
- **THEN** o sistema lança um erro de argumento inválido sem acessar a rede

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

### Requirement: Preço do gas
O sistema SHALL permitir definir quanto pagar por unidade de gas, por `maxFeePerGas` e `maxPriorityFeePerGas` em redes EIP-1559 ou por `gasPrice` em redes legadas; sem configuração, SHALL usar o preço sugerido pela rede.

#### Scenario: Preço EIP-1559 informado
- **WHEN** a aplicação invoca uma transação com `maxFeePerGas` e `maxPriorityFeePerGas`
- **THEN** a transação é enviada com esses valores

#### Scenario: Preço legado informado
- **WHEN** a aplicação invoca uma transação com `gasPrice`
- **THEN** a transação é enviada com esse preço

#### Scenario: Modelos de preço misturados
- **WHEN** a aplicação informa `gasPrice` junto com `maxFeePerGas` ou `maxPriorityFeePerGas`
- **THEN** o sistema lança um erro de argumento inválido sem acessar a rede

### Requirement: Precedência da configuração de gas
O sistema SHALL resolver cada opção de gas pelo valor mais específico disponível: opção da chamada, depois padrão da rede, depois padrão da biblioteca, resolvendo o modelo de preço (EIP-1559 ou legado) como um conjunto, sem misturar níveis.

#### Scenario: Chamada sobrepõe a rede
- **GIVEN** a rede configurada com margem de 30%
- **WHEN** a aplicação invoca uma transação com `gasMargin: 0.5`
- **THEN** o sistema usa margem de 50%

#### Scenario: Padrão da rede aplicado
- **GIVEN** a rede configurada com `maxFeePerGas`
- **WHEN** a aplicação invoca uma transação sem opções de gas
- **THEN** a transação usa o `maxFeePerGas` da rede

#### Scenario: Modelo de preço da chamada substitui o da rede
- **GIVEN** a rede configurada com `maxFeePerGas` e `maxPriorityFeePerGas`
- **WHEN** a aplicação invoca uma transação com `gasPrice`
- **THEN** a transação usa somente `gasPrice`, sem erro de modelos misturados

### Requirement: Teto de custo
O sistema SHALL, quando houver `maxCostWei` configurado na chamada ou na rede, calcular antes do envio o custo máximo da transação (limite de gas × preço máximo por unidade, somado ao `value`) e recusar o envio se ele ultrapassar o teto.

#### Scenario: Custo acima do teto
- **GIVEN** um teto `maxCostWei` menor que o custo máximo calculado
- **WHEN** a aplicação invoca a transação
- **THEN** o sistema lança erro com `kind` igual a `funds`, informando custo calculado e teto, sem enviar a transação e sem consumir nonce

#### Scenario: Custo dentro do teto
- **GIVEN** um teto `maxCostWei` maior que o custo máximo calculado
- **WHEN** a aplicação invoca a transação
- **THEN** a transação é enviada normalmente

#### Scenario: Teto em deploy
- **GIVEN** um teto `maxCostWei` menor que o custo máximo do deploy
- **WHEN** a aplicação implanta o contrato
- **THEN** o sistema lança erro com `kind` igual a `funds` sem enviar o deploy

### Requirement: Validação de argumentos pela ABI
O sistema SHALL validar quantidade e tipo de cada argumento contra a ABI antes de acessar a rede, aceitando inteiros como `bigint`, `number` seguro ou string decimal.

#### Scenario: Quantidade incorreta
- **WHEN** a aplicação invoca `transfer(address,uint256)` com um único argumento
- **THEN** o sistema lança um erro de argumento inválido indicando a assinatura esperada

#### Scenario: Endereço inválido
- **WHEN** a aplicação passa `"0x123"` em um parâmetro `address`
- **THEN** o sistema lança um erro de argumento inválido

#### Scenario: Número inseguro
- **WHEN** a aplicação passa um `number` maior que 2^53 - 1 em um parâmetro `uint256`
- **THEN** o sistema lança um erro de argumento inválido recomendando `bigint`

### Requirement: Funções sobrecarregadas
O sistema SHALL resolver funções sobrecarregadas pela quantidade de argumentos e SHALL aceitar a assinatura completa como nome quando a quantidade não for suficiente para desambiguar.

#### Scenario: Resolução por quantidade
- **GIVEN** uma ABI com `mint(address)` e `mint(address,uint256)`
- **WHEN** a aplicação invoca `mint` com dois argumentos
- **THEN** o sistema executa `mint(address,uint256)`

#### Scenario: Ambiguidade
- **GIVEN** uma ABI com `set(uint256)` e `set(address)`
- **WHEN** a aplicação invoca `set` com um argumento
- **THEN** o sistema lança um erro de argumento inválido listando as assinaturas possíveis

#### Scenario: Assinatura completa
- **WHEN** a aplicação invoca `contract['set(address)'](addr)`
- **THEN** o sistema executa `set(address)`

### Requirement: Deploy a partir da ABI
O sistema SHALL implantar um contrato a partir da ABI, do bytecode e dos argumentos do construtor, validados contra a ABI, devolvendo o endereço implantado e o recibo normalizado.

#### Scenario: Deploy com construtor payable
- **WHEN** a aplicação implanta um contrato com construtor `payable` informando argumentos e `value`
- **THEN** o sistema devolve o endereço do contrato e o recibo com status de sucesso

### Requirement: Tipagem inferida da ABI
O sistema SHALL inferir, em TypeScript, nomes de funções, tipos de argumentos e tipos de retorno quando a ABI é declarada com `as const`.

#### Scenario: Erro de tipo em tempo de compilação
- **GIVEN** uma ABI declarada `as const` com `balanceOf(address)`
- **WHEN** a aplicação invoca `balanceOf(123)` em código TypeScript
- **THEN** o compilador TypeScript reporta erro de tipo
