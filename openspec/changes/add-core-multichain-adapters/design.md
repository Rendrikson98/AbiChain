# Design

## Context

Projeto novo, sem código existente. A motivação está em `proposal.md` (Why). O estudo de caso de referência é o StreamingChain-Backend (web3.js v1), cujo código mostra o padrão a eliminar: `new eth.Contract(abi, addr)` a cada chamada, escolha manual entre `.call()` e `.send({ from, gas, gasPrice })` com valores fixos, limpeza manual do `Result` (`parseEthResult`) e erros engolidos com `console.log`. Esse projeto serve apenas de avaliação; nada do desenho depende dele.

## Goals / Non-Goals

**Goals:**
- O core não importa nenhuma biblioteca blockchain; trocar de adaptador não altera o código da aplicação nem o formato do que ela recebe.
- Toda regra de normalização deriva do tipo declarado na ABI, nunca do nome de função ou contrato.
- Execução concorrente de transações da mesma conta sem conflito de nonce.

**Non-Goals:**
- Compatibilidade com a API do web3.js (`contract.methods.x().call()`): a adoção exige reescrever uma vez as chamadas para a API da biblioteca.
- Cobrir usos do web3.js fora de contratos (`web3.utils`, `eth.getBalance` etc.).
- Eventos, carteira de navegador, failover de RPC, API REST e telemetria (changes futuras).

## Decisions

### D1. Adaptador usa a biblioteca inteira; o core normaliza
O adaptador chama a API de alto nível da sua biblioteca (viem: `readContract`/`writeContract`/`deployContract`; web3 v1: `contract.methods.x().call()/send()`/`deploy()`) e devolve o resultado **bruto**. O core aplica a normalização usando o fragmento da ABI.
- *Alternativa rejeitada:* core codifica a ABI e o adaptador só faz JSON-RPC. Resultados idênticos por construção, mas o "adaptador web3" deixaria de usar o web3.js, esvaziando a migração e a contribuição do artigo.

### D2. Interface do adaptador mínima
```ts
interface ChainAdapter {
  read(req: { abi; address; functionName; args; from? }): Promise<unknown>;
  write(req: { abi; address; functionName; args; value?; gas; fee; nonce }): Promise<RawReceipt>;
  deploy(req: { abi; bytecode; args; value?; gas; fee; nonce }): Promise<RawReceipt>;
  estimateGas(req: WriteRequest | DeployRequest): Promise<bigint>;
  suggestFee(): Promise<Fee>;              // Fee = { maxFeePerGas; maxPriorityFeePerGas } | { gasPrice }
  getPendingNonce(): Promise<number>;
  account(): string | undefined;           // endereço derivado da chave privada
  toChainError(raw: unknown): ChainErrorParts; // classifica o erro bruto
}
```
Cada adaptador é criado por rede (`viemAdapter({ rpc, privateKey })`, `web3Adapter({ rpc, privateKey })`). Estimativa de gas, resolução de preço, teto de custo, nonce, validação de argumentos e normalização ficam no core para serem iguais entre adaptadores; o adaptador só traduz o `fee` já resolvido para os campos da sua biblioteca.

### D3. Normalização recursiva por tipo da ABI
`normalize(raw, abiParam)` percorre o valor junto ao parâmetro da ABI: `uint*/int*` → `bigint` (aceitando string, number, BN ou bigint como entrada bruta); `address` → checksum EIP-55; `bool`; `string`; `bytes*` → hex minúsculo; `T[]`/`T[N]` → array; `tuple` → objeto se todos os componentes têm nome, senão array. Retornos múltiplos seguem a regra de tuple; retorno único devolve o valor direto. Regras detalhadas em `specs/result-normalization`.
- O spike (tarefa 1) registra as saídas brutas reais de ambas as bibliotecas antes da implementação; divergências encontradas atualizam a normalização, não as specs.

#### Achados do spike (`docs/spike-saidas-brutas.md`, viem 2.58.13 × web3.js 1.10.4, Anvil 1.10.1)

| Regra | viem (bruto) | web3 v1 (bruto) | Consequência |
|---|---|---|---|
| Inteiros | `bigint`, mas `number` em tipos pequenos (`uint8`, `int8`, enum) | sempre string decimal (`"-5"`, `"1000…"`) | normalizar de `bigint \| number \| string` para `bigint` |
| Várias saídas | **array**, mesmo com saídas nomeadas | `Result` com chaves `'0'`,`'1'` **e** nomes | ler **por posição** a partir dos `outputs` da ABI, nunca pelas chaves |
| Struct | objeto nomeado | array posicional aninhado | idem: normalização posicional |
| Sem saída | `undefined` | `Result{}` | devolver `undefined` |
| address / bytes | já em checksum / hex minúsculo | idem | regra mantida (entrada `0xABCD` sai `0xabcd`) |
| Recibo | `status: 'success'\|'reverted'`, campos `bigint`, `type: 'eip1559'` | `status: boolean`, campos `number`, `type: '0x2'` | normalizar status e numéricos |
| Revert minerado (gas explícito) | **devolve** recibo com `status: 'reverted'` | **lança** erro com `receipt` anexado | core unifica em `ChainError revert`; motivo obtido por replay (D9) |
| Revert na estimativa/leitura | `cause.reason` = motivo (ou `"execution reverted"` sem motivo) | `data` = `Error(string)` ABI-encoded (ou `"0x"`), mensagem `Returned error: execution reverted: …` | core decodifica `Error(string)`/`Panic(uint256)` do `data`; adaptador só extrai `data` e mensagem |
| Saldo insuficiente | `details: "Insufficient funds for gas * price + value"` | `Returned error: Insufficient funds…` | `kind: 'funds'` por padrão `/insufficient funds/i` |
| Nonce | `details: "nonce too low"` | `Returned error: nonce too low` | `kind: 'nonce'` por `/nonce too low\|replacement transaction/i` |
| RPC fora do ar | `HttpRequestError` / `fetch failed` | `CONNECTION ERROR`, `code: 'ECONNREFUSED'` | `kind: 'rpc'` |
| Gas em transação | estima sozinho | **com carteira local não estima** (`gasLimit is too low. given 0`) | confirma D2/D7: o core sempre envia `gas` resolvido |
| Sugestão de preço | `estimateFeesPerGas` → EIP-1559 | só `getGasPrice` (+ `baseFeePerGas` do bloco) | adaptador web3 monta EIP-1559 via `eth_maxPriorityFeePerGas` + base fee |
| Sobrecarga | escolhe pelos `args` | exige `methods['mint(address,uint256)']` | core resolve o fragmento e passa ao adaptador uma ABI de **um único fragmento** |

### D9. Motivo de revert em transação minerada
Com `gas` explícito, a estimativa (que traz o motivo) não acontece e o recibo minerado não contém o motivo. Ao receber recibo revertido, o core reexecuta a mesma chamada como leitura (`adapter.read` com `from` = conta da rede) para obter o motivo; se a reexecução não reverter, `reason` informa revert sem motivo disponível. Por isso `read` aceita `from` opcional.

### D4. Dependências do core
`abitype` (tipos para inferência a partir de `abi as const` e utilitários de ABI) e `@noble/hashes` (keccak256 para checksum EIP-55 e seletores). Ambos são independentes de biblioteca de conexão.
- *Alternativa rejeitada:* pedir checksum ao adaptador — faria a normalização depender do adaptador, que é exatamente o que ela deve evitar.

### D5. API pública
```ts
const chain = createChain({
  networks: {
    local:   { adapter: web3Adapter({ rpc, privateKey }), gas: { gasPrice: 20_000_000_000n } },
    sepolia: { adapter: viemAdapter({ rpc, privateKey }),
               gas: { gasMargin: 0.3, maxFeePerGas: 50_000_000_000n, maxPriorityFeePerGas: 2_000_000_000n,
                      maxCostWei: 10n ** 16n } },
  },
});
const token = chain.contract(abi, { local: '0x…', sepolia: '0x…' });
await token.on('sepolia').balanceOf(addr);           // leitura
await token.on('local').transfer(to, 10n, { gas });   // transação → recibo
await token.all().balanceOf(addr);                    // { local: {status, value|error}, sepolia: … }
await chain.deploy({ abi, bytecode, args, value }, ['local', 'sepolia']);
```
- Opções da chamada: um argumento extra além das entradas da ABI é tratado como objeto de opções (`value`, `gas`, `gasMargin`, `maxFeePerGas`, `maxPriorityFeePerGas`, `gasPrice`, `maxCostWei`). Não há ambiguidade porque a contagem de entradas é conhecida.
- `all()` e deploy multi-rede devolvem um resultado por rede no estilo `Promise.allSettled`; a falha de uma rede não interrompe as outras.
- Sobrecargas: nome simples resolve pela quantidade de argumentos; empate exige a assinatura completa (`token['transfer(address,uint256)']`).

### D6. Gerenciador de nonce
Contador em memória por par (rede, conta), inicializado com o nonce `pending` do nó na primeira transação. Cada envio reserva o próximo número de forma síncrona imediatamente antes de entregar a transação ao adaptador, depois da estimativa de gas e da checagem de teto, garantindo ordem sob concorrência e que transações recusadas pelo teto não consumam nonce. Se a transação falhar antes de ser aceita pelo nó, o contador é descartado e ressincronizado na próxima transação.
- *Limite:* não coordena múltiplos processos usando a mesma conta (documentado).

### D7. Gas: limite, preço e teto
Pipeline de uma transação no core: validar argumentos → resolver configuração → limite de gas → preço → teto → reservar nonce → adaptador.
- **Resolução:** cada opção vale pelo nível mais específico (chamada > rede > padrão da biblioteca). O modelo de preço é resolvido como conjunto: se a chamada traz `gasPrice` ou campos EIP-1559, ela substitui por inteiro o modelo da rede; misturar os dois modelos no mesmo nível é erro (`invalid-argument` na chamada, `config` na rede).
- **Limite:** `gas` explícito vence; senão `estimateGas × (1 + margem)`, margem padrão 0,2, arredondado para cima.
- **Preço:** configurado ou, na falta, `adapter.suggestFee()`.
- **Teto:** com `maxCostWei` presente, `custoMáximo = limite × (maxFeePerGas ?? gasPrice) + value`. Acima do teto lança `funds` antes de reservar nonce. Usa o preço máximo, não o efetivo, porque é o pior caso que a conta pode pagar.
- *Alternativa rejeitada:* teto sobre o custo estimado com preço efetivo — subestima em picos de preço, que é exatamente quando o teto precisa agir.
- Os adaptadores traduzem `fee` para os campos da biblioteca (viem: `maxFeePerGas`/`gasPrice`; web3 v1: `maxFeePerGas`/`gasPrice` no objeto de `send`); um caso da suíte de conformidade fixa preço e confere `effectiveGasPrice` no recibo.

### D8. Monorepo e ferramentas
npm workspaces (sem gerenciador extra), `tsc` para build (ESM + d.ts), Vitest para testes, Foundry (`forge build` para compilar o contrato sintético, `anvil` como nó local). A suíte de conformidade fica em um pacote privado `packages/conformance` parametrizado por fábrica de adaptador.

## Risks / Trade-offs

- [Mensagens de revert variam entre nós e bibliotecas] → `toChainError` de cada adaptador cobre os formatos observados no spike; o caso fica na suíte de conformidade; formatos não reconhecidos viram `kind: 'unknown'` com `cause` preservada.
- [web3.js v1 está encerrado e pode ter incompatibilidades com Node atual] → fixar `web3@1.10.4`, rodar a suíte no Node LTS atual; se falhar, documentar a versão de Node suportada pelo adaptador.
- [Inferência de tipos complexa pode tornar o build lento ou os erros de tipo ilegíveis] → usar os tipos do `abitype` em vez de tipos próprios; ABI sem `as const` cai para tipos genéricos sem quebrar.
- [Nonce em memória perde sincronia se outra ferramenta usar a mesma conta] → ressincronização após falha "nonce too low"; limitação documentada.
- [Esperar confirmação em toda transação aumenta latência] → comportamento previsível na fase 1; envio sem espera pode entrar depois.

## Open Questions

- Nome definitivo da biblioteca e escopo npm (não altera specs nem tarefas; os pacotes usam nomes de trabalho até a definição).
- Licença.
