import { ChainError, createChain, REVERT_WITHOUT_REASON, type ChainAdapter, type Hex, type TelemetryEvent } from '@abichain/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ANVIL_KEYS, rpcCall, startAnvil, type Anvil } from './anvil.js';
import { loadConformanceArtifact } from './artifact.js';
import { startRpcCounter } from './rpc-counter.js';
import { ADDR_A, EXPECTED_ECHO, EXPECTED_ITEM, EXPECTED_READS, RECEIPT_KEYS } from './expected.js';

export type AdapterFactory = (opts: { rpc: string; privateKey?: Hex }) => ChainAdapter;

async function rejects(p: Promise<unknown>): Promise<ChainError> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(ChainError); return e as ChainError; }
  throw new Error('a chamada deveria ter falhado');
}

/**
 * Suíte de conformidade: o mesmo conjunto de casos e as mesmas saídas esperadas
 * para qualquer adaptador. Um caso que falha aponta a regra de normalização não atendida.
 */
export function runConformance(name: string, factory: AdapterFactory) {
  describe(`conformidade: ${name}`, () => {
    const { abi, bytecode } = loadConformanceArtifact();
    let anvil: Anvil;
    let c: any;
    let chain: ReturnType<typeof createChain>;
    let address: Hex;

    beforeAll(async () => {
      anvil = await startAnvil();
      chain = createChain({
        networks: {
          local: { adapter: factory({ rpc: anvil.rpc, privateKey: ANVIL_KEYS[0] }) },
          readonly: { adapter: factory({ rpc: anvil.rpc }) },
        },
      });
      const deployed = await chain.deploy({ abi, bytecode, args: [5n], value: 1000n, name: 'Conformance' }, 'local');
      address = deployed.address;
      c = chain.contract(abi, { local: address, readonly: address }, { name: 'Conformance' });
    });
    afterAll(async () => { await anvil?.stop(); });

    describe('leituras normalizadas', () => {
      for (const [fn, expected] of Object.entries(EXPECTED_READS)) {
        test(fn, async () => { expect(await c.on('readonly')[fn]()).toStrictEqual(expected); });
      }
      test('echo com todos os escalares', async () => {
        const r = await c.on('local').echo('1', -2, ADDR_A.toLowerCase(), `0x${'11'.repeat(32)}`, 'oi', true);
        expect(r).toStrictEqual(EXPECTED_ECHO);
      });
      test('tuple de entrada como objeto e como array', async () => {
        expect(await c.on('local').echoItem({ owner: ADDR_A, amount: 42n, inner: { level: 3, tag: '0x01020304' }, values: [10, 20] }))
          .toStrictEqual(EXPECTED_ITEM);
        expect(await c.on('local').echoItem([ADDR_A, 42n, [3, '0x01020304'], [10n, 20n]])).toStrictEqual(EXPECTED_ITEM);
      });
      test('bytes de entrada maiúsculo volta minúsculo', async () => {
        expect(await c.on('local').echoBytes('0xABCD')).toBe('0xabcd');
      });
    });

    describe('transações', () => {
      test('recibo normalizado', async () => {
        const r = await c.on('local').increment();
        expect(Object.keys(r).sort()).toStrictEqual(RECEIPT_KEYS);
        expect(r.network).toBe('local');
        expect(r.status).toBe('success');
        expect(typeof r.blockNumber).toBe('bigint');
        expect(r.costWei).toBe(r.gasUsed * r.effectiveGasPrice);
        expect(r.hash).toMatch(/^0x[0-9a-f]{64}$/);
      });
      test('sobrecargas: quantidade, ambiguidade e assinatura completa', async () => {
        const before = await c.on('local').counter();
        await c.on('local').mint(ADDR_A);
        await c.on('local').mint(ADDR_A, 3n);
        expect(await c.on('local').counter()).toBe(before + 4n);
        expect((await rejects(c.on('local').set(1n))).kind).toBe('invalid-argument');
        await c.on('local')['set(address)'](ADDR_A);
        expect(await c.on('local').lastAddress()).toBe(ADDR_A);
      });
      test('payable transfere value', async () => {
        const before = await c.on('local').contractBalance();
        await c.on('local').deposit({ value: 500n });
        expect(await c.on('local').contractBalance()).toBe(before + 500n);
      });
      test('preço legado fixo', async () => {
        const r = await c.on('local').increment({ gasPrice: 3_000_000_000n });
        expect(r.effectiveGasPrice).toBe(3_000_000_000n);
      });
      test('preço EIP-1559 fixo', async () => {
        // maxFee = priority: preço efetivo = min(maxFee, baseFee + priority) = maxFee
        const r = await c.on('local').increment({ maxFeePerGas: 4_000_000_000n, maxPriorityFeePerGas: 4_000_000_000n });
        expect(r.effectiveGasPrice).toBe(4_000_000_000n);
      });
      test('dez transações concorrentes', async () => {
        const before = await c.on('local').counter();
        const receipts = await Promise.all(Array.from({ length: 10 }, () => c.on('local').increment()));
        expect(receipts.every((r: any) => r.status === 'success')).toBe(true);
        expect(await c.on('local').counter()).toBe(before + 10n);
      });
      test('teto de custo recusa sem enviar', async () => {
        const before = await c.on('local').counter();
        expect((await rejects(c.on('local').increment({ maxCostWei: 1n }))).kind).toBe('funds');
        expect(await c.on('local').counter()).toBe(before);
      });
      test('deploy devolve endereço e recibo', async () => {
        const d = await chain.deploy({ abi, bytecode, args: [1n] }, 'local');
        expect(d.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
        expect(d.receipt.contractAddress).toBe(d.address);
      });
    });

    describe('telemetria', () => {
      // Cadeia própria com callback, na mesma rede local, conta 2 para não disputar nonce com os outros casos.
      const events: TelemetryEvent[] = [];
      let tc: any;
      beforeAll(() => {
        const t = createChain({
          networks: { local: { adapter: factory({ rpc: anvil.rpc, privateKey: ANVIL_KEYS[2] }), receiptPollingMs: 20 } },
          onTelemetry: (e) => { events.push(e); },
        });
        tc = t.contract(abi, { local: address }, { name: 'Conformance' });
      });
      const last = () => events[events.length - 1];
      test('leitura', async () => {
        await tc.on('local').getUint();
        expect(last()).toMatchObject({ network: 'local', contract: 'Conformance', fn: 'getUint()', op: 'read', status: 'ok' });
        expect(Object.keys(last().phases).sort()).toEqual(['call', 'normalize', 'validate']);
        expect(last().adapter).toBe(factory({ rpc: anvil.rpc }).name);
      });
      test('transação: fases, margem e custo', async () => {
        const r = await tc.on('local').increment();
        const e = last();
        expect(e).toMatchObject({ op: 'write', status: 'ok', fn: 'increment()', hash: r.hash, gasUsed: r.gasUsed, effectiveGasPrice: r.effectiveGasPrice, costWei: r.costWei });
        expect(Object.keys(e.phases).sort()).toEqual(['estimate', 'fee', 'nonce', 'normalize', 'receipt', 'submit', 'validate']);
        expect(e.gasLimit).toBe((e.gasEstimate! * 12n + 9n) / 10n);
        expect(e.gasUsed!).toBeLessThanOrEqual(e.gasLimit!);
        expect(e.receiptPolls).toBeGreaterThanOrEqual(1);
      });
      test('revert na estimativa', async () => {
        await rejects(tc.on('local').failWithReason());
        expect(last()).toMatchObject({ status: 'error', errorKind: 'revert', failedPhase: 'estimate' });
      });
    });

    describe('chamadas ao nó', () => {
      // Conta 3 atrás de um proxy que conta os métodos JSON-RPC: o envio já preparado pelo core não repete consultas.
      const REDUNDANT = ['eth_sendRawTransaction', 'eth_chainId', 'eth_fillTransaction', 'eth_getTransactionCount'];
      const pick = (m: Map<string, number>) => Object.fromEntries(REDUNDANT.map((k) => [k, m.get(k) ?? 0]));
      let proxy: Awaited<ReturnType<typeof startRpcCounter>>;
      beforeAll(async () => { proxy = await startRpcCounter(anvil.rpc); });
      afterAll(async () => { await proxy?.stop(); });

      test('transação e deploy com um envio e chainId consultado uma vez', async () => {
        const counted = createChain({
          networks: { local: { adapter: factory({ rpc: proxy.url('n'), privateKey: ANVIL_KEYS[3] }), receiptPollingMs: 20 } },
        });
        const nc = counted.contract(abi, { local: address }).on('local') as any;
        await nc.increment(); // aquecimento: nonce inicial e chainId
        expect(proxy.take('n').get('eth_chainId') ?? 0).toBe(1);

        await nc.increment();
        const write = proxy.take('n');
        await counted.deploy({ abi, bytecode, args: [1n] }, 'local');
        const deploy = proxy.take('n');
        const expected = { eth_sendRawTransaction: 1, eth_chainId: 0, eth_fillTransaction: 0, eth_getTransactionCount: 0 };
        expect(pick(write)).toEqual(expected);
        expect(pick(deploy)).toEqual(expected);
      });
    });

    describe('erros normalizados', () => {
      test('revert com mensagem (estimativa)', async () => {
        expect(await rejects(c.on('local').failWithReason())).toMatchObject({
          kind: 'revert', reason: 'Only owner', network: 'local', contract: 'Conformance', fn: 'failWithReason()',
        });
      });
      test('revert sem mensagem', async () => {
        expect(await rejects(c.on('local').failWithoutReason())).toMatchObject({ kind: 'revert', reason: REVERT_WITHOUT_REASON });
      });
      test('revert minerado (gas explícito) recupera o motivo', async () => {
        expect(await rejects(c.on('local').failWithReason({ gas: 100_000n }))).toMatchObject({ kind: 'revert', reason: 'Only owner' });
      });
      test('limite de gas esgotado (minerada) vira out-of-gas', async () => {
        const e = await rejects(c.on('local').increment({ gas: 22_000n }));
        expect(e).toMatchObject({ kind: 'out-of-gas', fn: 'increment()' });
        expect(e.reason).toContain('22000');
        expect((e.cause as any).status).toBe('reverted');
      });
      test('revert em leitura', async () => {
        expect(await rejects(c.on('local').readRevert())).toMatchObject({ kind: 'revert', reason: 'Read failed' });
      });
      test('saldo insuficiente', async () => {
        expect((await rejects(c.on('local').deposit({ value: 10n ** 30n }))).kind).toBe('funds');
      });
      test('transação sem chave privada', async () => {
        expect((await rejects(c.on('readonly').increment())).kind).toBe('config');
      });
      test('RPC inacessível', async () => {
        const off = createChain({ networks: { off: { adapter: factory({ rpc: 'http://127.0.0.1:1' }) } } });
        const oc: any = off.contract(abi, { off: ADDR_A });
        expect((await rejects(oc.on('off').getUint())).kind).toBe('rpc');
      });
      test('timeout de confirmação sem consultas posteriores', async () => {
        const base = factory({ rpc: anvil.rpc, privateKey: ANVIL_KEYS[1] });
        let polls = 0;
        const counted: ChainAdapter = { ...base, getReceipt: (h) => { polls++; return base.getReceipt(h); } };
        const slow = createChain({ networks: { slow: { adapter: counted, timeoutMs: 300, receiptPollingMs: 50 } } });
        const sc: any = slow.contract(abi, { slow: address }, { name: 'Conformance' });
        await rpcCall(anvil.rpc, 'evm_setAutomine', [false]);
        try {
          expect((await rejects(sc.on('slow').increment())).kind).toBe('timeout');
          const after = polls;
          expect(after).toBeGreaterThanOrEqual(4);
          await new Promise((r) => setTimeout(r, 200));
          expect(polls).toBe(after);
        } finally {
          await rpcCall(anvil.rpc, 'evm_setAutomine', [true]);
          await rpcCall(anvil.rpc, 'evm_mine');
        }
      });
    });
  });
}
