import { describe, expect, test } from 'vitest';
import { createChain } from '../src/chain.js';
import type { TelemetryEvent } from '../src/telemetry.js';
import { CONTRACT, FakeAdapter } from './fake-adapter.js';

const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
const abi = [
  { type: 'constructor', stateMutability: 'nonpayable', inputs: [] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
] as const;
const REVERT_DATA = '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000a4f6e6c79206f776e657200000000000000000000000000000000000000000000';

function setup(onTelemetry?: (e: TelemetryEvent) => unknown) {
  const events: TelemetryEvent[] = [];
  const local = new FakeAdapter();
  const sepolia = new FakeAdapter();
  local.reads.balanceOf = 7n;
  const chain = createChain({
    networks: { local: { adapter: local }, sepolia: { adapter: sepolia } },
    onTelemetry: onTelemetry ?? ((e) => { events.push(e); }),
  });
  const c = chain.contract(abi, { local: CONTRACT, sepolia: CONTRACT }, { name: 'Token' });
  return { chain, c, local, sepolia, events };
}

describe('entrega isolada', () => {
  test('sem callback nenhum evento e mesmo resultado', async () => {
    const local = new FakeAdapter();
    local.reads.balanceOf = 7n;
    const chain = createChain({ networks: { local: { adapter: local } } });
    expect(await chain.contract(abi, { local: CONTRACT }).on('local').balanceOf(A)).toBe(7n);
  });
  test('callback que lança não afeta a transação', async () => {
    const { c } = setup(() => { throw new Error('boom'); });
    expect((await c.on('local').transfer(A, 1n)).status).toBe('success');
  });
  test('callback assíncrono lento não é aguardado nem rejeição vaza', async () => {
    let resolved = false;
    const { c } = setup(() => new Promise((_, reject) => setTimeout(() => { resolved = true; reject(new Error('tarde')); }, 300)));
    const start = performance.now();
    expect(await c.on('local').balanceOf(A)).toBe(7n);
    expect(performance.now() - start).toBeLessThan(200);
    expect(resolved).toBe(false);
  });
});

describe('leituras', () => {
  test('um evento com identificação e fases', async () => {
    const { c, events } = setup();
    await c.on('local').balanceOf(A);
    expect(events).toHaveLength(1);
    const [e] = events;
    expect(e).toMatchObject({ network: 'local', adapter: 'fake', contract: 'Token', fn: 'balanceOf(address)', op: 'read', status: 'ok' });
    expect(Object.keys(e.phases).sort()).toEqual(['call', 'normalize', 'validate']);
    expect(e.totalMs).toBeGreaterThanOrEqual(Object.values(e.phases).reduce((a, b) => a + b, 0));
    expect(e.gasLimit).toBeUndefined();
  });
  test('argumento inválido: falha em validate', async () => {
    const { c, events } = setup();
    await expect(c.on('local').balanceOf('0x123' as any)).rejects.toThrow();
    expect(events[0]).toMatchObject({ status: 'error', errorKind: 'invalid-argument', failedPhase: 'validate' });
  });
});

describe('transações e deploy', () => {
  test('fases, gas, custo e consultas', async () => {
    const events: TelemetryEvent[] = [];
    const local = new FakeAdapter();
    local.pendingPolls = 1;
    const chain = createChain({ networks: { local: { adapter: local, receiptPollingMs: 10 } }, onTelemetry: (e) => { events.push(e); } });
    const r = await chain.contract(abi, { local: CONTRACT }).on('local').transfer(A, 1n);
    const e = events[0];
    expect(e).toMatchObject({ op: 'write', status: 'ok', fn: 'transfer(address,uint256)', hash: r.hash, gasEstimate: 100_000n, gasLimit: 120_000n, gasUsed: 21_000n, effectiveGasPrice: 30n, costWei: r.costWei, receiptPolls: 2 });
    expect(Object.keys(e.phases).sort()).toEqual(['estimate', 'fee', 'nonce', 'normalize', 'receipt', 'submit', 'validate']);
    expect(e.phases.receipt!).toBeGreaterThanOrEqual(9);
  });
  test('gas explícito: sem estimate', async () => {
    const { c, events } = setup();
    await c.on('local').transfer(A, 1n, { gas: 50_000n });
    expect(events[0].phases.estimate).toBeUndefined();
    expect(events[0].gasEstimate).toBeUndefined();
    expect(events[0].gasLimit).toBe(50_000n);
  });
  test('revert na estimativa: falha em estimate com duração de validate', async () => {
    const { c, local, events } = setup();
    local.estimateError = { message: 'execution reverted', data: REVERT_DATA };
    await expect(c.on('local').transfer(A, 1n)).rejects.toThrow();
    expect(events[0]).toMatchObject({ status: 'error', errorKind: 'revert', failedPhase: 'estimate' });
    expect(events[0].phases.validate).toBeGreaterThanOrEqual(0);
  });
  test('revert minerado: falha em receipt e mantém gas usado', async () => {
    const { c, local, events } = setup();
    local.revertMined = true;
    local.readError = { message: 'execution reverted', data: REVERT_DATA };
    await expect(c.on('local').transfer(A, 1n, { gas: 50_000n })).rejects.toThrow('Only owner');
    expect(events[0]).toMatchObject({ status: 'error', errorKind: 'revert', failedPhase: 'receipt', gasUsed: 21_000n, receiptPolls: 1 });
  });
  test('all() e deploy em várias redes: um evento por rede', async () => {
    const { chain, c, events } = setup();
    await c.all().transfer(A, 1n);
    expect(events.map((e) => e.network).sort()).toEqual(['local', 'sepolia']);
    events.length = 0;
    await chain.deploy({ abi, bytecode: '0x6080' }, ['local', 'sepolia']);
    expect(events.map((e) => [e.network, e.op, e.fn]).sort()).toEqual([['local', 'deploy', 'constructor'], ['sepolia', 'deploy', 'constructor']]);
  });
});
