# Design

## Context

Os quatro pacotes são ESM (`"type": "module"`). Em `exports`, cada um declara apenas `types` e `import`, apontando para `dist/index.js`. Os campos `main` e `types` de topo já existem.

No Node 22.12 em diante, `require` carrega um módulo ESM sem flag, desde que ele não use `await` no topo, e os quatro pacotes não usam. O carregador CommonJS, porém, consulta `exports` com as condições `require`, `node` e `default`. Como nenhuma delas aparece, o pacote é recusado antes de o arquivo ser lido.

A motivação está na proposal.md, e o comportamento exigido, na spec `package-distribution` desta change.

## Goals / Non-Goals

**Goals:**
- Um único artefato, `dist/index.js`, servindo a `import` e a `require`, com a mesma instância do módulo.
- Uma verificação que rode num processo CommonJS de verdade, não dentro do carregador do Vitest.

**Non-Goals:**
- Build CommonJS separado.
- Suporte a Node abaixo de 22.12.
- Mudar código-fonte dos pacotes.

## Decisions

### C1. Condição `default` em `exports`
Cada pacote passa a declarar:

```json
"exports": { ".": { "types": "./dist/index.d.ts", "import": "./dist/index.js", "default": "./dist/index.js" } }
```

A condição `default` é a última a ser consultada. Ela atende ao `require` e a qualquer outro ambiente que não declare `import`.

A alternativa era a condição `require`, mais explícita, mas que deixaria de fora ambientes que só pedem `default`, como alguns bundlers. O `import` continua declarado para deixar claro que o artefato é ESM.

### C2. `engines.node` = `>=22.12`
É a primeira versão da linha 22 com `require` de ESM sem flag, e o projeto testa nas linhas 22 e 24.

A alternativa era `>=20.19`, que também carrega ESM por `require`, mas a linha 20 nunca foi testada aqui.

### C3. Consumidor CommonJS num processo filho
Entra em `packages/conformance/test/fixtures/commonjs-consumer.cjs` um script CommonJS que:
1. carrega `@abichain/core`, `@abichain/adapter-viem`, `@abichain/adapter-web3` e `@abichain/rest` com `require`;
2. cria uma rede com cada adaptador contra o RPC recebido por argumento;
3. faz deploy do contrato de conformidade e lê `counter`;
4. cria um handler REST e lê pela rota;
5. compara o `ChainError` do `require` com o obtido por `await import('@abichain/core')`;
6. imprime o resultado em JSON.

O teste `test/commonjs.test.ts` sobe um Anvil, executa o script com `node` e confere a saída.

A alternativa era usar `createRequire` dentro do teste Vitest. Foi rejeitada porque o Vitest intercepta a resolução de módulos, e o teste poderia passar sem que um projeto CommonJS real funcionasse.

### C4. Tipos para consumidores TypeScript CommonJS
Nada muda. A resolução clássica (`moduleResolution: node`/`node10`), usada por projetos como o StreamingChain-Backend (TypeScript 4.9), lê o campo `types` de topo. Resoluções `node16`/`nodenext` em CommonJS dependem do suporte do TypeScript a `require` de ESM, o que fica fora desta change (ver Non-Goals da proposal).

## Risks / Trade-offs

- **[Em algumas versões 22.x, `require` de ESM imprime um aviso experimental]** → Ele não afeta o funcionamento. O teste confere a saída do script, não o stderr.
- **[Um pacote futuro com `await` no topo quebraria o `require`]** → O teste da C3 carrega os quatro pacotes e falharia.
- **[`engines` só avisa: o npm não bloqueia a instalação por padrão]** → Fica documentado no README, que é o que a spec exige.

## Migration Plan

Não há versão publicada. Para projetos ESM a mudança só acrescenta uma condição, e o comportamento é o mesmo.
