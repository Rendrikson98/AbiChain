// Verificado por `npm run typecheck`: as linhas @ts-expect-error precisam produzir erro de tipo.
import { describe, expectTypeOf, test } from 'vitest';
import { createChain } from '../src/chain.js';
import type { Receipt } from '../src/receipt.js';
import { FakeAdapter } from './fake-adapter.js';

const abi = [
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'getReserves', stateMutability: 'view', inputs: [], outputs: [{ name: 'r0', type: 'uint112' }, { name: 'r1', type: 'uint112' }] },
  { type: 'function', name: 'pair', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint8' }, { name: '', type: 'address' }] },
  { type: 'function', name: 'getItem', stateMutability: 'view', inputs: [], outputs: [{ name: 'item', type: 'tuple', components: [{ name: 'owner', type: 'address' }, { name: 'values', type: 'uint256[]' }] }] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }], outputs: [] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
] as const;

const chain = createChain({ networks: { local: { adapter: new FakeAdapter() } } });
const c = chain.contract(abi, { local: '0x5FbDB2315678afecb367f032d93F642f64180aa3' });
const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4' as const;

// Nunca executada: só o compilador a avalia.
function typeOnly() {
  const t = c.on('local');
  expectTypeOf(t.balanceOf(A)).resolves.toEqualTypeOf<bigint>();
  expectTypeOf(t.getReserves()).resolves.toEqualTypeOf<{ r0: bigint; r1: bigint }>();
  expectTypeOf(t.getItem()).resolves.toEqualTypeOf<{ owner: `0x${string}`; values: bigint[] }>();
  expectTypeOf(t.transfer(A, 1n)).resolves.toEqualTypeOf<Receipt>();
  t.transfer(A, 1n, { gas: 1n });
  t.mint(A);
  t.mint(A, 1n);
  // @ts-expect-error argumento do tipo errado
  t.balanceOf(123);
  // @ts-expect-error função inexistente
  t.nope();
  // @ts-expect-error quantidade errada
  t.transfer(A);
  expectTypeOf(c.all().balanceOf(A)).resolves.toMatchTypeOf<Record<string, unknown>>();
}

describe('tipagem inferida da ABI', () => {
  test('arquivo compila (ver npm run typecheck)', () => { expectTypeOf(typeOnly).toBeFunction(); });
});
