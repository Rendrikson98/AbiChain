import { afterAll, beforeAll, expect, test } from 'vitest';
import { rpcCall, startAnvil, type Anvil } from '../src/anvil.js';

let anvil: Anvil;
beforeAll(async () => { anvil = await startAnvil(); });
afterAll(async () => { await anvil?.stop(); });

test('anvil sobe em porta livre e responde ao RPC', async () => {
  expect(await rpcCall(anvil.rpc, 'eth_blockNumber')).toBe('0x0');
});
