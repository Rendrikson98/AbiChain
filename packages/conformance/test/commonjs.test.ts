// Spec package-distribution: os pacotes carregam por require num processo CommonJS de verdade (design C3).
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { ANVIL_KEYS, startAnvil, type Anvil } from '../src/anvil.js';

const consumer = fileURLToPath(new URL('./fixtures/commonjs-consumer.cjs', import.meta.url));
const artifact = fileURLToPath(new URL('../out/Conformance.sol/Conformance.json', import.meta.url));

let anvil: Anvil;
beforeAll(async () => { anvil = await startAnvil(); });
afterAll(async () => { await anvil?.stop(); });

test('projeto CommonJS usa core, adaptadores e REST com require', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [consumer, anvil.rpc, artifact, ANVIL_KEYS[0], ANVIL_KEYS[1]]);
  expect(JSON.parse(stdout.trim().split('\n').at(-1)!)).toEqual({
    counters: { viem: '5', web3: '5' },
    rest: { result: '5' },
    sameChainError: true,
    instanceOfImported: true,
    reason: 'Only owner',
  });
});
