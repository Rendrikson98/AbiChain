// Grupo 8: duas redes Anvil simultâneas, uma por adaptador, e troca de adaptador sem mudar a aplicação.
import { createChain } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { multichain } from '../../../examples/multichain.js';
import { quickstart } from '../../../examples/quickstart.js';
import { app, withViem, withWeb3 } from '../../../examples/web3-to-viem.js';
import { ANVIL_KEYS, startAnvil, type Anvil } from '../src/anvil.js';
import { loadConformanceArtifact } from '../src/artifact.js';

const { abi, bytecode } = loadConformanceArtifact();
const pk = ANVIL_KEYS[0];
const PRICE = { gasPrice: 2_000_000_000n };
/** Remove os campos que variam por transação (permitido pela spec chain-adapters). */
const stable = (v: any): any => {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'hash' && k !== 'blockNumber' && k !== 'network').map(([k, x]) => [k, stable(x)]));
  }
  return v;
};

let a: Anvil;
let b: Anvil;
beforeAll(async () => { [a, b] = await Promise.all([startAnvil(), startAnvil()]); });
afterAll(async () => { await Promise.all([a?.stop(), b?.stop()]); });

describe('8.1 duas redes simultâneas, uma por adaptador', () => {
  test('on, all e deploy multi-rede produzem resultados idênticos', async () => {
    const chain = createChain({
      networks: {
        legacy: { adapter: web3Adapter({ rpc: a.rpc, privateKey: pk }), gas: PRICE },
        modern: { adapter: viemAdapter({ rpc: b.rpc, privateKey: pk }), gas: PRICE },
      },
    });
    const deployed = await chain.deploy({ abi, bytecode, args: [5n], value: 1000n }, ['legacy', 'modern']);
    expect(deployed.legacy.status).toBe('fulfilled');
    expect(deployed.modern.status).toBe('fulfilled');
    const [dl, dm] = [deployed.legacy, deployed.modern].map((d: any) => d.value);
    expect(stable(dl)).toStrictEqual(stable(dm));

    const c: any = chain.contract(abi, { legacy: dl.address, modern: dm.address });
    for (const fn of ['getItems', 'getNamedOutputs', 'getUnnamedOutputs', 'getInt', 'getFixedArray']) {
      const r = await c.all()[fn]();
      expect(r.legacy.status).toBe('fulfilled');
      expect(r.legacy).toStrictEqual(r.modern);
      expect(await c.on('legacy')[fn]()).toStrictEqual(r.modern.value);
    }
    const writes = await c.all().increment();
    expect(stable(writes.legacy)).toStrictEqual(stable(writes.modern));
    const reverts = await c.all().failWithReason();
    expect(reverts.legacy.error.reason).toBe('Only owner');
    expect(reverts.modern.error.reason).toBe('Only owner');
  });
});

describe('8.2 troca de adaptador sem alterar a aplicação', () => {
  test('o mesmo app() com web3 v1 e com viem produz saídas idênticas', async () => {
    const run = async (chain: ReturnType<typeof withWeb3>) => {
      const { address } = await chain.deploy({ abi, bytecode, args: [5n], ...PRICE }, 'local');
      return stable(await app(chain, abi, address));
    };
    const before = await run(withWeb3(a.rpc, pk));
    const after = await run(withViem(b.rpc, pk));
    expect(after).toStrictEqual(before);
  });
});

describe('exemplos da documentação executam contra o Anvil', () => {
  test('quickstart', async () => {
    const r = await quickstart(a.rpc, pk, abi, bytecode);
    expect(r.counter).toBe(5n);
    expect(r.receipt.status).toBe('success');
  });
  test('multichain', async () => {
    const r = await multichain(a.rpc, b.rpc, pk, abi, bytecode);
    expect(r.reads.legacy).toStrictEqual(r.reads.modern);
    expect(r.writes.legacy.status).toBe('fulfilled');
    expect(r.writes.modern.status).toBe('fulfilled');
    expect(r.refused).toBe('funds');
  });
});
