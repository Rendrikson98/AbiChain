# AbiChain

AbiChain is a TypeScript library for calling smart contracts on EVM networks without tying the application to a specific client library. The contract methods come from the ABI, and an adapter connects each network through [viem](https://viem.sh) or [web3.js](https://github.com/ChainSafe/web3.js) 1.x.

Client libraries return numbers, receipts, and errors in different formats, so replacing one usually means changing application code. With AbiChain, the application receives the same formats from both adapters, and replacing the client library is a change in the network configuration.

## Features

- **Methods from the ABI**, with TypeScript inference and no code generation.
- **Common formats** for returned values, transaction receipts, and errors.
- **Several networks** in the same instance, each with its own adapter.
- **Transaction control**: gas margin, cost limit, and nonce allocation for concurrent transactions.
- **Optional telemetry** with the duration of each phase, gas, and cost.
- **Optional REST API** generated from the ABI, with an OpenAPI 3.1 document.

## Packages

| Package | Purpose |
|---|---|
| [`@abichain/core`](packages/core) | Contract access, normalization, and transaction control |
| [`@abichain/adapter-viem`](packages/adapter-viem) | Connection through viem 2 |
| [`@abichain/adapter-web3`](packages/adapter-web3) | Connection through web3.js 1.x (tested with 1.10.4) |
| [`@abichain/rest`](packages/rest) | HTTP routes and OpenAPI document from the ABI |
| [`packages/conformance`](packages/conformance) | Test suite that every adapter must pass (internal) |

The detailed reference in each package is written in Portuguese.

## Installation

Requires Node.js 22.12 or later. The packages are not published on npm; build them from this repository:

```sh
git clone https://github.com/Rendrikson98/AbiChain.git abichain
cd abichain
npm install
npm run build
npm pack --workspace packages/core --workspace packages/adapter-viem
```

Then install the generated files in your project, together with the client library:

```sh
npm install ../abichain/abichain-core-1.0.0.tgz ../abichain/abichain-adapter-viem-1.0.0.tgz viem@2
```

For web3.js, use `packages/adapter-web3` and `web3@1` instead. The REST package is `packages/rest`. The packages are ES modules and can also be loaded with `require`.

## Quick start

```ts
// examples/counter.ts
import { ChainError, createChain, type Hex } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';

// With `as const`, function names, arguments, and return values are typed from the ABI.
const abi = [
  { type: 'function', name: 'counter', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'increment', stateMutability: 'nonpayable', inputs: [], outputs: [] },
] as const;

export async function counter(rpc: string, privateKey: Hex, address: Hex) {
  const chain = createChain({
    networks: { sepolia: { adapter: viemAdapter({ rpc, privateKey }) } },
  });
  const contract = chain.contract(abi, { sepolia: address }).on('sepolia');

  try {
    const before = await contract.counter(); // read: bigint
    const receipt = await contract.increment(); // transaction: waits for the receipt
    return { before, gasUsed: receipt.gasUsed, costWei: receipt.costWei };
  } catch (e) {
    if (e instanceof ChainError) console.error(e.kind, e.reason); // e.g. 'revert' and its reason
    throw e;
  }
}
```

Without `privateKey`, the network is read-only. Do not write the key in the source code; load it from an environment variable or a secret manager.

## Replacing the client library

Only the adapter changes. The contract calls and the format of the results stay the same:

```ts
// Before
networks: { sepolia: { adapter: web3Adapter({ rpc, privateKey }) } }

// After
networks: { sepolia: { adapter: viemAdapter({ rpc, privateKey }) } }
```

Adopting AbiChain in an existing application requires rewriting its direct contract calls once. Fee suggestions still depend on the client library unless prices are configured.

## Several networks

`on(network)` runs on one network. `all()` runs on every network of the contract in parallel and reports each result separately, so a failure in one network does not hide the others:

```ts
const chain = createChain({
  networks: {
    sepolia: { adapter: viemAdapter({ rpc: sepoliaRpc, privateKey }) },
    amoy: { adapter: web3Adapter({ rpc: amoyRpc, privateKey }) },
  },
});
const contract = chain.contract(abi, { sepolia: sepoliaAddress, amoy: amoyAddress });

const results = await contract.all().counter();
// { sepolia: { status: 'fulfilled', value: 5n }, amoy: { status: 'rejected', error: ChainError } }
```

`chain.deploy({ abi, bytecode, args }, network)` deploys a contract; with a list of networks, it returns one result per network.

## Gas and cost limit

Set defaults per network, and override them in a call by passing an options object after the function arguments:

```ts
const chain = createChain({
  networks: {
    sepolia: {
      adapter: viemAdapter({ rpc, privateKey }),
      gas: { gasMargin: 0.3, maxCostWei: 10n ** 16n }, // 30% over the estimate, at most 0.01 ETH
    },
  },
});

await contract.on('sepolia').increment({ maxCostWei: 10n ** 15n });
```

A transaction whose maximum cost exceeds `maxCostWei` is refused before being sent, with a `ChainError` of kind `funds`.

## Errors

Failures are reported as a `ChainError` with `kind`, `reason`, `network`, `contract`, `fn`, and `cause` (the original error). The text in `reason` may be in Portuguese; use `kind` in application logic.

| `kind` | Meaning |
|---|---|
| `revert` | The contract rejected the operation; `reason` has the message when available |
| `out-of-gas` | The transaction used up its gas limit |
| `funds` | Insufficient balance or cost limit exceeded |
| `nonce` | Nonce rejected by the node |
| `timeout` | No receipt within the configured time, or a request timed out |
| `rpc` | Connection failure |
| `invalid-argument`, `config` | Invalid argument or configuration |
| `unknown` | Not classified |

After a `timeout`, the transaction may still be included in a block. Check it before sending again.

## Telemetry

```ts
const chain = createChain({
  networks,
  onTelemetry: (event) => console.log(event.fn, event.status, event.totalMs, event.gasUsed),
});
```

One event is emitted per operation. Without the callback, nothing is measured.

## REST API

```ts
import { createRestHandler } from '@abichain/rest';

const handler = createRestHandler({
  chain,
  basePath: '/api',
  contracts: { Counter: { abi, addresses: { sepolia: address }, write: ['increment'] } },
  authorize: (request, call) => call.op === 'read' || isAllowed(request), // isAllowed: your authentication
});
```

The handler receives a `Request` and returns a `Response`. Reads are exposed as `GET`, and only the functions listed in `write` are exposed as `POST`. Exposing writes requires `authorize` and a `maxCostWei` limit on the network. Rate limiting is left to the application. See [`packages/rest`](packages/rest) for Express, Hono, and the security rules.

## Limitations

- EVM networks only.
- No contract events, browser wallets, or custom Solidity error decoding.
- Nonces are allocated in memory; several processes sharing an account may collide.
- A transaction is considered complete when its receipt is available; there is no wait for additional confirmations.

## Development

The tests start local networks with Anvil, so [Foundry](https://getfoundry.sh) must be installed.

```sh
npm install
npm run build
npm run typecheck
npm test
```

A new adapter implements the `ChainAdapter` interface and must pass the suite in [`packages/conformance`](packages/conformance).

## License

[MIT](LICENSE)
