import { afterAll, beforeAll, expect, test } from 'vitest';
import { rpcCall, startAnvil, type Anvil } from '../src/anvil.js';
import { startRpcCounter } from '../src/rpc-counter.js';

let anvil: Anvil;
beforeAll(async () => { anvil = await startAnvil(); });
afterAll(async () => { await anvil?.stop(); });

test('anvil sobe em porta livre e responde ao RPC', async () => {
  expect(await rpcCall(anvil.rpc, 'eth_blockNumber')).toBe('0x0');
});

test('proxy de contagem conta chamadas simples e em lote por cliente', async () => {
  const proxy = await startRpcCounter(anvil.rpc);
  try {
    expect(await rpcCall(proxy.url('a'), 'eth_chainId')).toBe('0x7a69');
    const res = await fetch(proxy.url('b'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_chainId', params: [] },
      ]),
    });
    expect(((await res.json()) as unknown[]).length).toBe(2);
    expect(Object.fromEntries(proxy.take('a'))).toEqual({ eth_chainId: 1 });
    expect(Object.fromEntries(proxy.take('b'))).toEqual({ eth_blockNumber: 1, eth_chainId: 1 });
    expect(proxy.take('a').size).toBe(0);
  } finally {
    await proxy.stop();
  }
});
