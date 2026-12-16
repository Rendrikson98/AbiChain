# Proposal

## Why

O experimento 4.4 expôs duas falhas na biblioteca, reproduzidas no Anvil com o contrato do StreamingChain.

1. **Falta de gas aparece como "revert sem motivo".** Em transações concorrentes, todas estimam o gas sobre o mesmo estado. A que vira a 5ª visualização dispara `makePayment`, que faz transferências de ETH e custa mais, e esgota o limite. O recibo vem revertido. O replay da chamada no estado atual não reverte, então o erro final diz `revert sem motivo (motivo indisponível)`. Quem lê o erro não tem como saber que a causa foi o limite de gas, nem que reenviar com mais gas resolveria.
2. **Não há limite de gas fixo por rede.** O original do StreamingChain usava um limite fixo, 6 721 975, em todas as transações, e por isso não sofria disso. Na biblioteca, `gas` só existe como opção de cada chamada: a configuração da rede o exclui (`Omit<CallOptions, 'value' | 'gas'>`). Para manter o limite fixo, a adoção precisaria repeti-lo em cada chamada, e a adoção do 4.2 o perdeu.

## What Changes

- **Novo `kind` `out-of-gas`.** Quando a transação é minerada e revertida com `gasUsed` igual ao limite enviado, o core lança `ChainError` com `kind: 'out-of-gas'` e um motivo que informa o limite esgotado. Isso substitui o `revert sem motivo`. O replay continua rodando antes: se ele trouxer um motivo de revert, vale o `revert` com motivo.
- **`gas` como padrão da rede.** A configuração `gas` de cada rede passa a aceitar `gas`, o limite fixo. A precedência é: `gas` da chamada, depois `gas` da rede, depois estimativa × margem. O valor é validado na configuração, como inteiro positivo.
- **REST:** `out-of-gas` responde 422, como `revert` e `funds`.
- **Avaliação (fora da biblioteca):** a adoção do 4.2 no branch local do StreamingChain passa a declarar `gas: 6_721_975n` nas redes, como o original. O 4.2 e o 4.4 são reavaliados.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `result-normalization`: o requisito "Erro normalizado" ganha o `kind` `out-of-gas`.
- `multi-network`: o requisito "Padrões de gas por rede" passa a aceitar `gas`.
- `contract-client`: o requisito "Limite de gas" passa a considerar o limite da rede.
- `rest-handler`: o requisito "Erros mapeados para status HTTP" inclui `out-of-gas`.

## Impact

- `packages/core/src/errors.ts` (`ChainErrorKind`), `chain.ts` (pipeline `send` e tipo `NetworkConfig`), `gas.ts` (`resolveGas`) e a validação da configuração de rede.
- `packages/rest/src/handler.ts` (tabela de status) e `openapi.ts`, se o documento lista os `kind`.
- `packages/conformance`: cenário de falta de gas com os dois adaptadores e cenário do limite fixo da rede.
- READMEs do core e do REST.
- Quem compara `kind` com uma lista fechada passa a receber um valor novo. Como não há versão publicada, não há migração.
