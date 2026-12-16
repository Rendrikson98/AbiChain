# Design

## Context

O pipeline de escrita (`send`, em `packages/core/src/chain.ts`) resolve o limite assim: se a chamada trouxer `gas`, usa esse valor; senão, estima e aplica a margem (`resolveGas` e `applyMargin`, em `gas.ts`). A configuração de rede aceita só `NETWORK_GAS_KEYS = ['gasMargin', 'maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice', 'maxCostWei']`, validadas por `validateGasOptions`, e o tipo `NetworkConfig.gas` exclui `gas`.

Quando o recibo volta com `status: 'reverted'`, o core executa o `replay`, uma chamada de leitura no estado atual, para tentar obter o motivo. Se o replay não lançar, o erro é `revert` com `revert sem motivo (motivo indisponível)`.

A reprodução no StreamingChain mostra o caso concreto. Três `updateInfoVideo` concorrentes estimam gas sobre o mesmo estado. A transação que dispara `makePayment` esgota o limite. O replay no estado final não reverte.

## Goals / Non-Goals

**Goals:**
- Distinguir falta de gas de revert sem motivo, com um `kind` que o chamador possa tratar.
- Permitir um limite fixo por rede, com a mesma precedência das demais opções de gas.

**Non-Goals:**
- Reenviar automaticamente com mais gas. A decisão de gastar mais fica com quem chama.
- Estimar de forma serializada para transações concorrentes.
- Mudar o comportamento de leituras ou da estimativa quando ela mesma falha. Essa falha continua `revert`, com o motivo que o nó informar.

## Decisions

### G1. Critério de falta de gas: consumo ≥ 63/64 do limite, sem motivo no replay
O recibo não informa a causa de um revert. O sinal disponível é quanto gas a transação consumiu em relação ao limite enviado.

Uma falta de gas no frame de topo consome o limite inteiro. Uma falta de gas numa subchamada deixa ao chamador só 1/64 do gas restante (EIP-150). Se o chamador então reverte por propagação, o consumo fica entre 63/64 do limite e o limite. Daí o critério: `gasUsed × 64 ≥ limite × 63`, só depois de o replay não trazer motivo.

Se o replay trouxer motivo, continua valendo o `revert` com esse motivo. Um `require` real tem precedência sobre a heurística.

Alternativas descartadas:
- `gasUsed == limite`: não cobre a falta de gas em subchamadas.
- `debug_traceTransaction`: nem todo nó expõe esse método, e ele exigiria um método novo no adaptador.

A implementação confirma o critério na reprodução do StreamingChain, ver as tarefas.

### G2. `kind` novo `out-of-gas`, e não `revert` com outro motivo
Um `kind` próprio permite tratar o caso, por exemplo reenviando com `gas` maior, sem comparar texto.

O `reason` informa o limite e o consumo: `limite de gas esgotado: <gasUsed> de <limite>`. O recibo vai em `cause`.

Resta um falso positivo: código antigo que usa a instrução `INVALID` (`assert` antes do Solidity 0.8) também consome todo o gas. O `reason` menciona essa possibilidade.

### G3. `gas` na configuração da rede
`gas` entra em `NETWORK_GAS_KEYS`, com a mesma validação de inteiro positivo que a opção da chamada já tem. O tipo `NetworkConfig.gas` passa a ser `Omit<CallOptions, 'value'>`.

Em `resolveGas`, o limite fica `call.gas ?? network.gas`. Com `gas` definido em qualquer nível, a estimativa não roda, e a margem é ignorada, como já acontece com o `gas` da chamada. O teto de custo (`maxCostWei`) continua calculado sobre o limite resolvido.

### G4. REST
A tabela `STATUS` do handler ganha `'out-of-gas': 422`. O documento OpenAPI descreve `kind` como `string` livre e não muda.

## Risks / Trade-offs

- **[Um `kind` novo quebra quem compara com uma lista fechada]** → Não há versão publicada. O README lista os `kind`.
- **[Heurística 63/64 confunde instrução `INVALID` com falta de gas]** → O `reason` cita os dois casos. O efeito prático é o mesmo: a transação consumiu todo o gas.
- **[Limite fixo alto gasta mais saldo reservado e pode estourar o `maxCostWei`]** → O teto já usa o limite resolvido, então a recusa acontece antes do envio, com `funds`.

## Migration Plan

Não há versão publicada. Na avaliação, a adoção do 4.2 passa a declarar `gas: 6_721_975n` nas redes, e o 4.2 e o 4.4 são reavaliados.
