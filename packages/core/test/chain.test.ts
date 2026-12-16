import { describe, expect, test } from 'vitest';
import { createChain } from '../src/chain.js';
import { ChainError } from '../src/errors.js';
import { ACCOUNT, CONTRACT, FakeAdapter } from './fake-adapter.js';

const A = '0x5B38Da6a701c568545dCfcB03FcB875f56beddC4';
const abi = [
  { type: 'constructor', stateMutability: 'payable', inputs: [{ name: 'start', type: 'uint256' }] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'transfer', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'deposit', stateMutability: 'payable', inputs: [], outputs: [] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }], outputs: [] },
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'n', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'set', stateMutability: 'nonpayable', inputs: [{ name: 'v', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'set', stateMutability: 'nonpayable', inputs: [{ name: 'a', type: 'address' }], outputs: [] },
] as const;
const BYTECODE = '0x6080';

function setup(gas: Record<string, Record<string, unknown>> = {}) {
  const local = new FakeAdapter();
  const sepolia = new FakeAdapter();
  const readonly = new FakeAdapter(null);
  const chain = createChain({
    networks: { local: { adapter: local, gas: gas.local }, sepolia: { adapter: sepolia, gas: gas.sepolia }, readonly: { adapter: readonly } },
  });
  const c = chain.contract(abi, { local: CONTRACT, sepolia: CONTRACT, readonly: CONTRACT }, { name: 'Token' });
  return { chain, c, local, sepolia, readonly };
}

async function rejects(p: Promise<unknown>): Promise<ChainError> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(ChainError); return e as ChainError; }
  throw new Error('não lançou');
}

describe('multi-network', () => {
  test('cada rede é atendida pelo seu adaptador', async () => {
    const { c, local, sepolia } = setup();
    local.reads.balanceOf = '1';
    sepolia.reads.balanceOf = 2n;
    expect(await c.on('local').balanceOf(A)).toBe(1n);
    expect(await c.on('sepolia').balanceOf(A)).toBe(2n);
  });
  test('rede não registrada', async () => {
    const { c } = setup();
    expect(() => c.on('mainnet')).toThrow(/mainnet/);
    try { c.on('mainnet'); } catch (e) { expect((e as ChainError).kind).toBe('config'); }
  });
  test('contrato registrado em rede inexistente', () => {
    const { chain } = setup();
    expect(() => chain.contract(abi, { mainnet: CONTRACT })).toThrow(ChainError);
  });
  test('contrato sem endereço na rede', () => {
    const local = new FakeAdapter();
    const chain = createChain({ networks: { local: { adapter: local }, sepolia: { adapter: new FakeAdapter() } } });
    const c = chain.contract(abi, { sepolia: CONTRACT });
    try { c.on('local'); throw new Error('não lançou'); } catch (e) {
      expect((e as ChainError).kind).toBe('config');
      expect((e as ChainError).reason).toContain('local');
    }
  });
  test('on() pode ser aguardado sem virar thenable', async () => {
    const { c } = setup();
    const m = await (c.on('local') as any);
    expect(typeof m.balanceOf).toBe('function');
  });
  test('all() lê em paralelo e devolve uma entrada por rede', async () => {
    const { c, local, sepolia, readonly } = setup();
    local.reads.balanceOf = 1n; sepolia.reads.balanceOf = '2'; readonly.reads.balanceOf = 3;
    expect(await c.all().balanceOf(A)).toStrictEqual({
      local: { status: 'fulfilled', value: 1n }, sepolia: { status: 'fulfilled', value: 2n }, readonly: { status: 'fulfilled', value: 3n },
    });
  });
  test('falha isolada em all() não lança', async () => {
    const { c, local, sepolia } = setup();
    local.reads.balanceOf = 1n;
    sepolia.readError = new Error("CONNECTION ERROR: Couldn't connect to node");
    const r = await c.all().balanceOf(A);
    expect(r.local).toStrictEqual({ status: 'fulfilled', value: 1n });
    expect(r.sepolia.status).toBe('rejected');
    expect((r.sepolia as any).error.kind).toBe('rpc');
    expect((r.sepolia as any).error.network).toBe('sepolia');
  });
  test('rede lenta não atrasa a outra', async () => {
    const { c, local, sepolia } = setup();
    local.reads.balanceOf = 1n;
    sepolia.hang = true;
    void c.on('sepolia').balanceOf(A);
    const start = Date.now();
    expect(await c.on('local').balanceOf(A)).toBe(1n);
    expect(Date.now() - start).toBeLessThan(500);
  });
  test('deploy em duas redes', async () => {
    const { chain } = setup();
    const r = await chain.deploy({ abi, bytecode: BYTECODE, args: [1n] }, ['local', 'sepolia']);
    for (const n of ['local', 'sepolia']) {
      expect(r[n].status).toBe('fulfilled');
      expect((r[n] as any).value.address).toBe(CONTRACT);
      expect((r[n] as any).value.receipt.network).toBe(n);
    }
  });
  test('deploy: falha de saldo em uma rede não afeta a outra', async () => {
    const { chain, sepolia } = setup();
    sepolia.writeError = () => new Error('Returned error: Insufficient funds for gas * price + value');
    const r = await chain.deploy({ abi, bytecode: BYTECODE, args: [1n] }, ['local', 'sepolia']);
    expect(r.local.status).toBe('fulfilled');
    expect((r.sepolia as any).error.kind).toBe('funds');
  });
  test('padrões de gas distintos por rede', async () => {
    const { c, local, sepolia } = setup({ local: { gasPrice: 5n }, sepolia: { maxFeePerGas: 50n, maxPriorityFeePerGas: 3n } });
    await c.all().deposit();
    expect(local.sent[0].fee).toStrictEqual({ gasPrice: 5n });
    expect(sepolia.sent[0].fee).toStrictEqual({ maxFeePerGas: 50n, maxPriorityFeePerGas: 3n });
  });
  test('configuração de rede inválida', () => {
    try {
      createChain({ networks: { x: { adapter: new FakeAdapter(), gas: { gasPrice: 1n, maxFeePerGas: 2n } } } });
      throw new Error('não lançou');
    } catch (e) { expect((e as ChainError).kind).toBe('config'); }
  });
});

describe('contract-client', () => {
  test('função inexistente não acessa a rede', async () => {
    const { c, local } = setup();
    expect((await rejects((c.on('local') as any).nope())).kind).toBe('invalid-argument');
    expect(local.calls).toHaveLength(0);
  });
  test('leitura sem chave privada', async () => {
    const { c, readonly } = setup();
    readonly.reads.balanceOf = '7';
    expect(await c.on('readonly').balanceOf(A)).toBe(7n);
  });
  test('transação sem chave privada não acessa a rede', async () => {
    const { c, readonly } = setup();
    expect((await rejects(c.on('readonly').deposit())).kind).toBe('config');
    expect(readonly.calls).toHaveLength(0);
  });
  test('transação confirmada devolve recibo normalizado', async () => {
    const { c } = setup();
    const r = await c.on('local').transfer(A, 1n);
    expect(r).toMatchObject({ network: 'local', status: 'success', gasUsed: 21_000n, costWei: 21_000n * 30n });
  });
  test('value em payable', async () => {
    const { c, local } = setup();
    await c.on('local').deposit({ value: 1000n });
    expect(local.sent[0].value).toBe(1000n);
  });
  test('value em não payable não acessa a rede', async () => {
    const { c, local } = setup();
    expect((await rejects((c.on('local') as any).transfer(A, 1n, { value: 1n }))).kind).toBe('invalid-argument');
    expect(local.calls).toHaveLength(0);
  });
  test('sobrecarga por quantidade, ambiguidade e assinatura completa', async () => {
    const { c, local } = setup();
    await c.on('local').mint(A, 2n);
    expect(local.sent[0].abi).toHaveLength(1);
    expect((local.sent[0].abi[0] as any).inputs).toHaveLength(2);
    expect((await rejects((c.on('local') as any).set(1n))).reason).toContain('set(address)');
    await (c.on('local') as any)['set(address)'](A);
    expect((local.sent[1].abi[0] as any).inputs[0].type).toBe('address');
  });
  test('deploy com construtor payable devolve endereço e recibo', async () => {
    const { chain, local } = setup();
    const d = await chain.deploy({ abi, bytecode: BYTECODE, args: [5n], value: 10n }, 'local');
    expect(d.address).toBe(CONTRACT);
    expect(d.receipt.status).toBe('success');
    expect(local.sent[0].value).toBe(10n);
    expect(local.sent[0].args).toStrictEqual([5n]);
  });
  test('revert minerado obtém o motivo por replay', async () => {
    const { c, local } = setup();
    local.revertMined = true;
    local.readError = { message: 'Returned error: execution reverted: Only owner' };
    const e = await rejects(c.on('local').transfer(A, 1n, { gas: 50_000n }));
    expect(e).toMatchObject({ kind: 'revert', reason: 'Only owner', network: 'local', contract: 'Token', fn: 'transfer(address,uint256)' });
    expect(local.calls.find((x) => x.method === 'read')!.req.from).toBe(ACCOUNT);
  });
  test('revert minerado que consome o limite sem motivo vira out-of-gas', async () => {
    const { c, local } = setup();
    local.revertMined = true;
    local.gasUsed = 49_300n; // >= 63/64 de 50 000: falta de gas numa subchamada
    const e = await rejects(c.on('local').transfer(A, 1n, { gas: 50_000n }));
    expect(e).toMatchObject({ kind: 'out-of-gas', fn: 'transfer(address,uint256)' });
    expect(e.reason).toContain('49300 de 50000');
  });
  test('consumo alto com motivo no replay continua revert', async () => {
    const { c, local } = setup();
    local.revertMined = true;
    local.gasUsed = 50_000n;
    local.readError = { message: 'Returned error: execution reverted: Only owner' };
    expect(await rejects(c.on('local').transfer(A, 1n, { gas: 50_000n }))).toMatchObject({ kind: 'revert', reason: 'Only owner' });
  });
  test('replay com erro de RPC não conta como motivo', async () => {
    const { c, local } = setup();
    local.revertMined = true;
    local.gasUsed = 50_000n;
    local.readError = new Error("CONNECTION ERROR: Couldn't connect to node");
    expect((await rejects(c.on('local').transfer(A, 1n, { gas: 50_000n }))).kind).toBe('out-of-gas');
  });
  test('revert sem motivo abaixo de 63/64 do limite continua revert', async () => {
    const { c, local } = setup();
    local.revertMined = true;
    local.gasUsed = 49_000n;
    expect((await rejects(c.on('local').transfer(A, 1n, { gas: 50_000n }))).kind).toBe('revert');
  });
  test('revert na estimativa decodifica Error(string)', async () => {
    const { c, local } = setup();
    local.estimateError = { message: 'Returned error: execution reverted', data: '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000000a4f6e6c79206f776e657200000000000000000000000000000000000000000000' };
    expect(await rejects(c.on('local').transfer(A, 1n))).toMatchObject({ kind: 'revert', reason: 'Only owner' });
  });
  test('confirmação após várias consultas no intervalo da rede', async () => {
    const local = new FakeAdapter();
    local.pendingPolls = 3;
    const chain = createChain({ networks: { local: { adapter: local, receiptPollingMs: 20 } } });
    const start = performance.now();
    const r = await chain.contract(abi, { local: CONTRACT }).on('local').deposit();
    expect(r.status).toBe('success');
    expect(local.count('getReceipt')).toBe(4);
    expect(performance.now() - start).toBeGreaterThanOrEqual(55);
  });
  test('timeout de confirmação para de consultar e descarta o nonce', async () => {
    const local = new FakeAdapter();
    local.pendingPolls = Infinity;
    const chain = createChain({ networks: { local: { adapter: local, timeoutMs: 100, receiptPollingMs: 20 } } });
    const c = chain.contract(abi, { local: CONTRACT });
    expect((await rejects(c.on('local').deposit())).kind).toBe('timeout');
    const polls = local.count('getReceipt');
    expect(polls).toBeGreaterThanOrEqual(4);
    await new Promise((r) => setTimeout(r, 80));
    expect(local.count('getReceipt')).toBe(polls);
    local.pendingPolls = 0;
    await c.on('local').deposit();
    expect(local.count('getPendingNonce')).toBe(2);
  });
  test('networkGas devolve cópia dos padrões da rede', () => {
    const { chain } = setup({ local: { maxCostWei: 10n ** 18n, gasMargin: 0.5 } });
    const g = chain.networkGas('local');
    expect(g).toMatchObject({ maxCostWei: 10n ** 18n, gasMargin: 0.5 });
    (g as any).maxCostWei = 1n;
    expect(chain.networkGas('local').maxCostWei).toBe(10n ** 18n);
    expect(chain.networkGas('sepolia').maxCostWei).toBeUndefined();
    expect(() => chain.networkGas('nenhuma')).toThrow(/não está configurada/);
  });
  test('espera inválida na configuração', () => {
    for (const cfg of [{ timeoutMs: 0 }, { receiptPollingMs: -1 }, { receiptPollingMs: 1.5 }]) {
      expect(() => createChain({ networks: { local: { adapter: new FakeAdapter(), ...cfg } } })).toThrow(/inteiro positivo/);
    }
  });
});

describe('gas', () => {
  test('sem gas: estimativa + 20%', async () => {
    const { c, local } = setup();
    await c.on('local').deposit();
    expect(local.sent[0].gas).toBe(120_000n);
  });
  test('margem configurada na chamada', async () => {
    const { c, local } = setup();
    await c.on('local').deposit({ gasMargin: 0.5 });
    expect(local.sent[0].gas).toBe(150_000n);
  });
  test('limite explícito não estima', async () => {
    const { c, local } = setup();
    await c.on('local').deposit({ gas: 100_000n });
    expect(local.sent[0].gas).toBe(100_000n);
    expect(local.count('estimateGas')).toBe(0);
  });
  test('margem negativa', async () => {
    const { c } = setup();
    expect((await rejects(c.on('local').deposit({ gasMargin: -1 }))).kind).toBe('invalid-argument');
  });
  test('preço EIP-1559 e legado informados', async () => {
    const { c, local } = setup();
    await c.on('local').deposit({ maxFeePerGas: 9n, maxPriorityFeePerGas: 1n });
    await c.on('local').deposit({ gasPrice: 7n });
    expect(local.sent[0].fee).toStrictEqual({ maxFeePerGas: 9n, maxPriorityFeePerGas: 1n });
    expect(local.sent[1].fee).toStrictEqual({ gasPrice: 7n });
    expect(local.count('suggestFee')).toBe(0);
  });
  test('sem preço usa a sugestão da rede', async () => {
    const { c, local } = setup();
    await c.on('local').deposit();
    expect(local.sent[0].fee).toStrictEqual({ maxFeePerGas: 30n, maxPriorityFeePerGas: 2n });
  });
  test('modelos misturados na chamada', async () => {
    const { c } = setup();
    expect((await rejects(c.on('local').deposit({ gasPrice: 1n, maxFeePerGas: 2n }))).kind).toBe('invalid-argument');
  });
  test('limite fixo da rede em transação e deploy, sem estimar', async () => {
    const { chain, c, local } = setup({ local: { gas: 500_000n } });
    await c.on('local').deposit();
    await chain.deploy({ abi, bytecode: BYTECODE, args: [1n] }, 'local');
    expect(local.sent.map((s) => s.gas)).toStrictEqual([500_000n, 500_000n]);
    expect(local.count('estimateGas')).toBe(0);
  });
  test('precedência: gas da chamada sobrepõe o limite da rede', async () => {
    const { c, local } = setup({ local: { gas: 500_000n } });
    await c.on('local').deposit({ gas: 100_000n });
    expect(local.sent[0].gas).toBe(100_000n);
  });
  test('limite inválido na rede', () => {
    for (const gas of [0n, -1n]) {
      try {
        createChain({ networks: { x: { adapter: new FakeAdapter(), gas: { gas } } } });
        throw new Error('não lançou');
      } catch (e) { expect((e as ChainError).kind).toBe('config'); }
    }
  });
  test('precedência: chamada sobrepõe a margem da rede', async () => {
    const { c, local } = setup({ local: { gasMargin: 0.3 } });
    await c.on('local').deposit();
    await c.on('local').deposit({ gasMargin: 0.5 });
    expect(local.sent.map((s) => s.gas)).toStrictEqual([130_000n, 150_000n]);
  });
  test('precedência: padrão de preço da rede aplicado', async () => {
    const { c, local } = setup({ local: { maxFeePerGas: 40n, maxPriorityFeePerGas: 4n } });
    await c.on('local').deposit();
    expect(local.sent[0].fee).toStrictEqual({ maxFeePerGas: 40n, maxPriorityFeePerGas: 4n });
  });
  test('precedência: modelo de preço da chamada substitui o da rede', async () => {
    const { c, local } = setup({ local: { maxFeePerGas: 40n, maxPriorityFeePerGas: 4n } });
    await c.on('local').deposit({ gasPrice: 3n });
    expect(local.sent[0].fee).toStrictEqual({ gasPrice: 3n });
  });
  test('teto: custo acima recusa sem enviar e sem consumir nonce', async () => {
    const { c, local } = setup();
    // 120000 gas × 30 = 3_600_000
    const e = await rejects(c.on('local').deposit({ maxCostWei: 3_599_999n }));
    expect(e.kind).toBe('funds');
    expect(e.reason).toContain('3600000');
    expect(local.count('write')).toBe(0);
    expect(local.count('getPendingNonce')).toBe(0);
    await c.on('local').deposit();
    expect(local.sent[0].nonce).toBe(0);
  });
  test('teto: custo dentro envia; value entra no custo', async () => {
    const { c, local } = setup();
    await c.on('local').deposit({ maxCostWei: 3_600_000n });
    expect(local.sent).toHaveLength(1);
    expect((await rejects(c.on('local').deposit({ value: 1n, maxCostWei: 3_600_000n }))).kind).toBe('funds');
  });
  test('teto da rede em deploy', async () => {
    const { chain, local } = setup({ local: { maxCostWei: 1n } });
    expect((await rejects(chain.deploy({ abi, bytecode: BYTECODE, args: [1n] }, 'local'))).kind).toBe('funds');
    expect(local.count('deploy')).toBe(0);
  });
});

describe('nonce', () => {
  test('dez transações simultâneas recebem nonces consecutivos', async () => {
    const { c, local } = setup();
    local.pendingNonce = 4;
    await Promise.all(Array.from({ length: 10 }, () => c.on('local').deposit()));
    expect(local.sent.map((s) => s.nonce).sort((a, b) => a - b)).toStrictEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(local.count('getPendingNonce')).toBe(1);
  });
  test('contadores independentes por rede', async () => {
    const { c, local, sepolia } = setup();
    sepolia.pendingNonce = 50;
    await Promise.all([c.on('local').deposit(), c.on('sepolia').deposit(), c.on('local').deposit(), c.on('sepolia').deposit()]);
    expect(local.sent.map((s) => s.nonce).sort()).toStrictEqual([0, 1]);
    expect(sepolia.sent.map((s) => s.nonce).sort()).toStrictEqual([50, 51]);
  });
  test('falha na estimativa não consome nonce', async () => {
    const { c, local } = setup();
    local.estimateError = { message: 'Returned error: execution reverted: x' };
    await rejects(c.on('local').deposit());
    local.estimateError = undefined;
    await c.on('local').deposit();
    expect(local.sent[0].nonce).toBe(0);
  });
  test('nonce desatualizado lança nonce e ressincroniza', async () => {
    const { c, local } = setup();
    await c.on('local').deposit();
    local.pendingNonce = 5; // outra ferramenta usou a conta
    local.writeError = (r) => (r.nonce < 5 ? new Error('Returned error: nonce too low') : undefined);
    expect((await rejects(c.on('local').deposit())).kind).toBe('nonce');
    await c.on('local').deposit();
    expect(local.sent.at(-1)!.nonce).toBe(5);
  });
});
