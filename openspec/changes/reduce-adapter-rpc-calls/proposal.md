# Proposal

## Why

O experimento 4.1 (overhead da camada, em `../biblioteca-avaliacao`) mostrou que o processamento do core custa menos de 0,1 ms por operação, e que a diferença de tempo contra o uso direto vem do número de chamadas ao nó. Por transação, já com o nonce em cache, a biblioteca+viem faz 6 chamadas e o viem direto faz 3; a biblioteca+web3 faz 5.

Parte dessas chamadas é redundante. Os adaptadores consultam de novo o nó por dados que o core já entregou ou que nunca mudam na mesma rede. Numa rede real, cada chamada custa dezenas de milissegundos, e o artigo vai comparar justamente essa camada.

Causas confirmadas no código e na contagem:
- **viem:** o envio usa `writeContract`/`deployContract` com `chain: null`. Sem `chainId` na requisição, o viem chama `eth_fillTransaction` antes de assinar, mesmo com gas, taxa e nonce já informados pelo core. A estimativa de gas (`estimateContractGas`) passa pelo mesmo preparo e também usa `eth_fillTransaction`. Num nó sem esse método, o viem cai para consultas individuais (`chainId`, nonce, bloco), o que dá ainda mais chamadas nos dois pontos.
- **web3:** `accounts.signTransaction` sem `chainId` consulta `eth_chainId` a cada transação.

## What Changes

- Os dois adaptadores passam a obter o `chainId` da rede uma única vez e a guardá-lo, na primeira transação ou deploy.
- O adaptador viem passa a assinar localmente, com a conta e o `chainId` em cache, e a enviar a transação assinada com `eth_sendRawTransaction`. Deixa de usar `writeContract`/`deployContract` no envio, que hoje refazem a preparação da transação.
- O adaptador viem passa a estimar o gas com uma chamada `eth_estimateGas` direta, mantendo a decodificação do motivo de revert pela ABI.
- O adaptador web3 passa o `chainId` em cache para `signTransaction`.
- Nova regra para todo adaptador: com o envio já preparado pelo core, ele faz uma única chamada ao nó, sem refazer estimativa, taxa, nonce ou `chainId`.
- A suíte de conformidade passa a contar as chamadas JSON-RPC de uma transação e de um deploy, por um proxy de contagem diante do Anvil, e falha se o envio fizer chamadas além do `eth_sendRawTransaction` ou repetir `eth_chainId`.

Resultado esperado por transação, já com nonce e `chainId` em cache: viem de 6 para 5 chamadas, web3 de 5 para 4.

Fora desta change:
- **A política de taxa.** O viem usa `estimateFeesPerGas`, com duas chamadas, e o web3 usa só o bloco, com uma. Mudar isso altera o valor da taxa, não só o número de chamadas.
- **O número de estimativas.** Continua sendo uma por operação, necessária para o teto de custo.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `chain-adapters`: novo requisito de envio sem consultas redundantes ao nó (uma chamada por envio e `chainId` consultado uma vez por adaptador), verificado pela suíte de conformidade.

## Impact

- `packages/adapter-viem`: `submitWrite`/`submitDeploy` passam a assinar com a conta local e enviar o bruto; `estimateGas` passa a chamar `eth_estimateGas` direto; cache do `chainId`.
- `packages/adapter-web3`: cache do `chainId` passado a `signTransaction`.
- `packages/conformance`: proxy de contagem de chamadas JSON-RPC e casos novos na suíte, executados nos dois adaptadores.
- README dos adaptadores: nota sobre a obtenção do `chainId` e o envio.
- A interface `ChainAdapter` e a API pública não mudam.
- Na avaliação, rodar de novo o experimento 4.1: a contagem e os tempos registrados no ROADMAP ficam desatualizados.
