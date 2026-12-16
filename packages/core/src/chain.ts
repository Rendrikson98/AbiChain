import type { AbiConstructor, AbiFunction } from './abi.js';
import { findConstructor, indexFunctions, isRead, resolveFunction, signature } from './abi.js';
import type { ChainAdapter, Fee, Hex } from './adapter.js';
import { isAddress, toChecksumAddress } from './checksum.js';
import { ChainError, REVERT_WITHOUT_REASON, configError, decodeRevertData } from './errors.js';
import { applyMargin, checkCostCap, resolveFee, resolveGas } from './gas.js';
import { NonceManager } from './nonce.js';
import { normalizeOutputs } from './normalize.js';
import { normalizeReceipt, type Receipt, type RawReceipt } from './receipt.js';
import { createRecorder, NULL_RECORDER, type Recorder, type TelemetryCallback, type TelemetryEvent } from './telemetry.js';
import type { ContractHandle, Deployed, Settled } from './types.js';
import { prepareCall, validateGasOptions, type CallOptions } from './validate.js';

export interface NetworkConfig {
  adapter: ChainAdapter;
  /** Padrões de gas da rede: gasMargin, maxFeePerGas, maxPriorityFeePerGas, gasPrice, maxCostWei. */
  gas?: Omit<CallOptions, 'value'>;
  /** Tempo máximo para a inclusão em bloco, contado do envio. Padrão: 120 s. */
  timeoutMs?: number;
  /** Intervalo entre consultas ao recibo. Padrão: 1 s. */
  receiptPollingMs?: number;
}

export interface ChainConfig {
  networks: Record<string, NetworkConfig>;
  /** Recebe um evento por operação (leitura, transação ou deploy). Sem callback, nada é medido. */
  onTelemetry?: TelemetryCallback;
}

export interface DeployParams {
  abi: readonly unknown[];
  bytecode: Hex;
  args?: readonly unknown[];
  name?: string;
  value?: bigint;
  gas?: bigint;
  gasMargin?: number;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  gasPrice?: bigint;
  maxCostWei?: bigint;
}

interface Network {
  name: string;
  adapter: ChainAdapter;
  gas: CallOptions;
  timeoutMs: number;
  receiptPollingMs: number;
}

interface Ctx { network: string; contract?: string; fn: string }

const NETWORK_GAS_KEYS = ['gas', 'gasMargin', 'maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice', 'maxCostWei'];

function withContext(e: unknown, adapter: ChainAdapter, ctx: Ctx): ChainError {
  if (e instanceof ChainError) {
    return new ChainError({ kind: e.kind, reason: e.reason, cause: e.cause ?? e, network: e.network ?? ctx.network, contract: e.contract ?? ctx.contract, fn: e.fn ?? ctx.fn });
  }
  const parts = adapter.toChainError(e);
  const reason = (parts.kind === 'revert' || parts.data) ? decodeRevertData(parts.data) ?? parts.reason : parts.reason;
  return new ChainError({ kind: parts.kind, reason, cause: e, ...ctx });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Espera do recibo no core (design T3): mesma cadência para qualquer adaptador e nenhuma consulta após o timeout.
 * shortcut: o prazo é checado entre consultas; uma consulta travada no RPC atrasa o timeout. Timeout por requisição se virar problema.
 */
async function waitReceipt(adapter: ChainAdapter, hash: Hex, net: Network, onPoll: () => void): Promise<RawReceipt> {
  const deadline = performance.now() + net.timeoutMs;
  for (;;) {
    onPoll();
    const raw = await adapter.getReceipt(hash);
    if (raw) return raw;
    if (performance.now() + net.receiptPollingMs > deadline) {
      throw new ChainError({ kind: 'timeout', reason: `sem confirmação em ${net.timeoutMs} ms (tx ${hash})` });
    }
    await sleep(net.receiptPollingMs);
  }
}

const positiveInt = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) > 0);

const settle = async <T>(p: Promise<T>): Promise<Settled<T>> => {
  try { return { status: 'fulfilled', value: await p }; } catch (e) { return { status: 'rejected', error: e as ChainError }; }
};

export function createChain(config: ChainConfig) {
  const networks = new Map<string, Network>();
  for (const [name, n] of Object.entries(config.networks ?? {})) {
    if (!n?.adapter) throw configError(`rede "${name}" sem adaptador`);
    const gas = validateGasOptions((n.gas ?? {}) as Record<string, unknown>, NETWORK_GAS_KEYS, (r) => configError(`rede "${name}": ${r}`));
    if (gas.gas === 0n) throw configError(`rede "${name}": gas deve ser inteiro positivo`);
    for (const k of ['timeoutMs', 'receiptPollingMs'] as const) {
      if (!positiveInt(n[k])) throw configError(`rede "${name}": ${k} deve ser inteiro positivo`);
    }
    networks.set(name, { name, adapter: n.adapter, gas, timeoutMs: n.timeoutMs ?? 120_000, receiptPollingMs: n.receiptPollingMs ?? 1_000 });
  }
  const nonces = new NonceManager();
  const { onTelemetry } = config;

  /** Executa uma operação com seu gravador e emite o evento ao terminar, com sucesso ou erro. */
  async function measured<T>(net: Network, op: TelemetryEvent['op'], ctx: Ctx, run: (rec: Recorder) => Promise<T>): Promise<T> {
    if (!onTelemetry) return run(NULL_RECORDER);
    const rec = createRecorder(onTelemetry, net.adapter.name, op);
    const id = () => ({ network: ctx.network, contract: ctx.contract, fn: ctx.fn });
    try {
      const value = await run(rec);
      rec.finish(id());
      return value;
    } catch (e) {
      rec.finish(id(), e);
      throw e;
    }
  }

  const network = (name: string): Network => {
    const n = networks.get(name);
    if (!n) throw configError(`rede "${name}" não está configurada`);
    return n;
  };

  /** Pipeline de escrita (design D7/T3): limite → preço → teto → nonce → envio → espera do recibo. */
  async function send(
    net: Network,
    ctx: Ctx,
    kind: 'write' | 'deploy',
    base: { abi: readonly unknown[]; args: unknown[]; address?: Hex; functionName?: string; bytecode?: Hex },
    options: CallOptions,
    rec: Recorder,
    replay?: () => Promise<unknown>,
  ): Promise<Receipt> {
    const { adapter } = net;
    const account = adapter.account();
    if (!account) throw new ChainError({ kind: 'config', reason: `rede "${net.name}" sem chave privada: transações exigem assinatura`, ...ctx });
    try {
      const resolved = resolveGas(options, net.gas);
      const estimateReq = kind === 'write'
        ? { type: 'write' as const, abi: base.abi, address: base.address!, functionName: base.functionName!, args: base.args, value: options.value }
        : { type: 'deploy' as const, abi: base.abi, bytecode: base.bytecode!, args: base.args, value: options.value };
      let gas = resolved.gas;
      if (gas === undefined) {
        const estimate = await rec.phase('estimate', () => adapter.estimateGas(estimateReq));
        gas = applyMargin(estimate, resolved.gasMargin);
        rec.set({ gasEstimate: estimate });
      }
      rec.set({ gasLimit: gas });
      const fee: Fee = await rec.phase('fee', async () => {
        const f = await resolveFee(resolved.price, adapter);
        checkCostCap(gas, f, options.value, resolved.maxCostWei);
        return f;
      });

      const key = `${net.name}:${account.toLowerCase()}`;
      const nonce = await rec.phase('nonce', () => nonces.reserve(key, () => adapter.getPendingNonce()));
      let raw: RawReceipt;
      try {
        const req = { abi: base.abi, args: base.args, value: options.value, gas, fee, nonce };
        const hash = await rec.phase('submit', () => kind === 'write'
          ? adapter.submitWrite({ ...req, address: base.address!, functionName: base.functionName! })
          : adapter.submitDeploy({ ...req, bytecode: base.bytecode! }));
        rec.set({ hash });
        raw = await rec.phase('receipt', () => waitReceipt(adapter, hash, net, rec.poll));
      } catch (e) {
        nonces.reset(key); // a transação pode não ter chegado ao nó: ressincroniza na próxima
        throw e;
      }

      const receipt = rec.phase('normalize', () => normalizeReceipt(raw, net.name));
      rec.set({ hash: receipt.hash, gasUsed: receipt.gasUsed, effectiveGasPrice: receipt.effectiveGasPrice, costWei: receipt.costWei });
      if (receipt.status === 'reverted') {
        rec.fail('receipt'); // minerada e revertida: o recibo reportou a falha
        let replayed: ChainError | undefined;
        if (replay) {
          try { await replay(); } catch (e) { replayed = withContext(e, adapter, ctx); }
        }
        // Design G1: sem motivo de revert no replay e consumo >= 63/64 do limite (EIP-150 deixa 1/64 ao chamador) = falta de gas.
        const motive = replayed?.kind === 'revert' && replayed.reason !== REVERT_WITHOUT_REASON;
        if (!motive && receipt.gasUsed * 64n >= gas * 63n) {
          throw new ChainError({
            kind: 'out-of-gas', cause: receipt, ...ctx,
            reason: `limite de gas esgotado: ${receipt.gasUsed} de ${gas} (ou instrução INVALID, que consome todo o gas)`,
          });
        }
        throw new ChainError({ kind: 'revert', reason: replayed?.reason ?? `${REVERT_WITHOUT_REASON} (motivo indisponível)`, cause: receipt, ...ctx });
      }
      return receipt;
    } catch (e) {
      throw withContext(e, adapter, ctx);
    }
  }

  function invoke(netName: string, abi: readonly unknown[], index: ReturnType<typeof indexFunctions>, address: Hex, contract: string | undefined, name: string, args: unknown[]) {
    const net = network(netName);
    const ctx: Ctx = { network: netName, contract, fn: name };
    // Tipo da operação depende da sobrecarga resolvida; só calcula com telemetria ativa. Falha aqui reaparece na fase validate.
    let op: TelemetryEvent['op'] = 'read';
    if (onTelemetry) {
      try { if (!isRead(resolveFunction(index, name, args))) op = 'write'; } catch { /* idem */ }
    }
    return measured(net, op, ctx, async (rec) => {
      let fn: AbiFunction;
      let prepared: ReturnType<typeof prepareCall>;
      try {
        ({ fn, prepared } = rec.phase('validate', () => {
          const f = resolveFunction(index, name, args);
          ctx.fn = signature(f);
          return { fn: f, prepared: prepareCall(f, args, ctx.fn) };
        }));
      } catch (e) {
        throw withContext(e, net.adapter, ctx);
      }
      const one = [fn];
      const readReq = { abi: one, address, functionName: fn.name, args: prepared.args };
      if (isRead(fn)) {
        try {
          const raw = await rec.phase('call', () => net.adapter.read(readReq));
          return rec.phase('normalize', () => normalizeOutputs(raw, fn.outputs));
        } catch (e) {
          throw withContext(e, net.adapter, ctx);
        }
      }
      return send(net, ctx, 'write', readReq, prepared.options, rec, () => net.adapter.read({ ...readReq, from: net.adapter.account() }));
    });
  }

  function contract<const A extends readonly unknown[]>(abi: A, addresses: Record<string, string>, opts: { name?: string } = {}): ContractHandle<A> {
    const index = indexFunctions(abi);
    const addrs = new Map<string, Hex>();
    for (const [net, addr] of Object.entries(addresses)) {
      network(net);
      if (!isAddress(addr)) throw configError(`endereço inválido para a rede "${net}": ${addr}`);
      addrs.set(net, toChecksumAddress(addr));
    }
    const addressOn = (net: string) => {
      network(net);
      const a = addrs.get(net);
      if (!a) throw new ChainError({ kind: 'config', reason: `contrato${opts.name ? ` "${opts.name}"` : ''} não tem endereço na rede "${net}"`, network: net, contract: opts.name });
      return a;
    };
    // Proxy não pode parecer Promise: `then` precisa ser undefined para `await c.on(x)` funcionar.
    const methods = (call: (name: string, args: unknown[]) => Promise<unknown>) =>
      new Proxy({}, { get: (_, prop) => (typeof prop !== 'string' || prop === 'then' ? undefined : (...args: unknown[]) => call(prop, args)) });

    return {
      on: (net: string) => {
        const address = addressOn(net);
        return methods((name, args) => invoke(net, abi, index, address, opts.name, name, args)) as any;
      },
      all: () =>
        methods(async (name, args) => {
          const entries = await Promise.all(
            [...addrs].map(async ([net, address]) => [net, await settle(invoke(net, abi, index, address, opts.name, name, args))] as const),
          );
          return Object.fromEntries(entries);
        }) as any,
    };
  }

  async function deployOne(params: DeployParams, netName: string): Promise<Deployed> {
    const net = network(netName);
    const ctx: Ctx = { network: netName, contract: params.name, fn: 'constructor' };
    const { abi, bytecode, args = [], name: _n, ...opts } = params;
    return measured(net, 'deploy', ctx, async (rec) => {
      let prepared: ReturnType<typeof prepareCall>;
      try {
        prepared = rec.phase('validate', () => {
          if (typeof bytecode !== 'string' || !/^0x([0-9a-fA-F]{2})+$/.test(bytecode)) throw configError('bytecode inválido: exige hex 0x não vazio');
          const ctor: Pick<AbiConstructor, 'inputs' | 'stateMutability'> = findConstructor(abi) ?? { inputs: [], stateMutability: 'nonpayable' };
          const clean = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined));
          return prepareCall(ctor, [...args, clean], 'constructor');
        });
      } catch (e) {
        throw withContext(e, net.adapter, ctx);
      }
      const receipt = await send(net, ctx, 'deploy', { abi, bytecode, args: prepared.args }, prepared.options, rec);
      if (!receipt.contractAddress) throw new ChainError({ kind: 'unknown', reason: 'recibo de deploy sem contractAddress', cause: receipt, ...ctx });
      return { address: receipt.contractAddress, receipt };
    });
  }

  /** Deploy em uma rede (lança em erro) ou em várias (resultado por rede, sem lançar). */
  function deploy(params: DeployParams, network: string): Promise<Deployed>;
  function deploy(params: DeployParams, networks: readonly string[]): Promise<Record<string, Settled<Deployed>>>;
  function deploy(params: DeployParams, target: string | readonly string[]): Promise<unknown> {
    if (typeof target === 'string') return deployOne(params, target);
    return Promise.all(target.map(async (n) => [n, await settle(deployOne(params, n))] as const)).then(Object.fromEntries);
  }

  /** Cópia dos padrões de gas validados da rede (ex.: para checar se há teto de custo). */
  const networkGas = (name: string): Readonly<CallOptions> => ({ ...network(name).gas });

  return { contract, deploy, networks: () => [...networks.keys()], networkGas };
}

export type Chain = ReturnType<typeof createChain>;
