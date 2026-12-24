// Grupo 8: duas redes Anvil simultâneas, uma por adaptador, e troca de adaptador sem mudar a aplicação.
import { createChain, type TelemetryEvent } from '@abichain/core';
import { viemAdapter } from '@abichain/adapter-viem';
import { web3Adapter } from '@abichain/adapter-web3';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { counter } from '../../../examples/counter.js';
import { multichain } from '../../../examples/multichain.js';
import { quickstart } from '../../../examples/quickstart.js';
import { telemetry } from '../../../examples/telemetry.js';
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

describe('telemetria entre adaptadores', () => {
  test('mesmos campos e mesmos valores de gas; só durações diferem', async () => {
    const events: TelemetryEvent[] = [];
    const chain = createChain({
      networks: {
        legacy: { adapter: web3Adapter({ rpc: a.rpc, privateKey: ANVIL_KEYS[3] }), gas: PRICE, receiptPollingMs: 20 },
        modern: { adapter: viemAdapter({ rpc: b.rpc, privateKey: ANVIL_KEYS[3] }), gas: PRICE, receiptPollingMs: 20 },
      },
      onTelemetry: (e) => { events.push(e); },
    });
    const d: any = await chain.deploy({ abi, bytecode, args: [5n] }, ['legacy', 'modern']);
    const c: any = chain.contract(abi, { legacy: d.legacy.value.address, modern: d.modern.value.address });
    await c.all().getItems();
    await c.all().increment();
    await c.all().failWithReason();
    // Só durações, consultas, hash e identificação da rede/adaptador podem variar.
    const comparable = (net: string) => events.filter((e) => e.network === net).map((e) => {
      const { phases, totalMs, receiptPolls, hash, network, adapter, ...rest } = e;
      return { ...rest, phases: Object.keys(phases).sort() };
    });
    expect(comparable('legacy')).toHaveLength(4);
    expect(comparable('legacy')).toStrictEqual(comparable('modern'));
    expect(new Set(events.map((e) => e.adapter))).toStrictEqual(new Set(['web3', 'viem']));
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
  test('counter (README da raiz)', async () => {
    const { address } = await withViem(a.rpc, ANVIL_KEYS[2]).deploy({ abi, bytecode, args: [5n] }, 'local');
    const r = await counter(a.rpc, ANVIL_KEYS[2], address);
    expect(r.before).toBe(5n);
    expect(r.gasUsed).toBeGreaterThan(0n);
  });
  test('telemetry', async () => {
    const csv = (await telemetry(a.rpc, ANVIL_KEYS[1], abi, bytecode)).split('\n');
    expect(csv).toHaveLength(4);
    expect(csv[0]).toMatch(/^network,adapter,fn,op,/);
    expect(csv.slice(1).map((l) => l.split(',').slice(0, 5).join(','))).toStrictEqual([
      'local,viem,constructor,deploy,ok', 'local,viem,counter(),read,ok', 'local,viem,increment(),write,ok',
    ]);
  });
  test('multichain', async () => {
    const r = await multichain(a.rpc, b.rpc, pk, abi, bytecode);
    expect(r.reads.legacy).toStrictEqual(r.reads.modern);
    expect(r.writes.legacy.status).toBe('fulfilled');
    expect(r.writes.modern.status).toBe('fulfilled');
    expect(r.refused).toBe('funds');
  });
});
