import type { AbiConstructor, AbiFunction } from './abi.js';
import { findConstructor, indexFunctions, isRead, resolveFunction, signature } from './abi.js';
import type { ChainAdapter, Fee, Hex } from './adapter.js';
import { isAddress, toChecksumAddress } from './checksum.js';
import { ChainError, REVERT_WITHOUT_REASON, configError, decodeRevertData } from './errors.js';
import { applyMargin, checkCostCap, resolveFee, resolveGas } from './gas.js';
import { NonceManager } from './nonce.js';
import { normalizeOutputs } from './normalize.js';
import { normalizeReceipt, type Receipt, type RawReceipt } from './receipt.js';
import type { ContractHandle, Deployed, Settled } from './types.js';
import { prepareCall, validateGasOptions, type CallOptions } from './validate.js';

export interface NetworkConfig {
  adapter: ChainAdapter;
  /** Padrões de gas da rede: gasMargin, maxFeePerGas, maxPriorityFeePerGas, gasPrice, maxCostWei. */
  gas?: Omit<CallOptions, 'value' | 'gas'>;
  /** Tempo máximo para a inclusão em bloco. Padrão: 120 s. */
  timeoutMs?: number;
}

export interface ChainConfig {
  networks: Record<string, NetworkConfig>;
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
}

interface Ctx { network: string; contract?: string; fn: string }

const NETWORK_GAS_KEYS = ['gasMargin', 'maxFeePerGas', 'maxPriorityFeePerGas', 'gasPrice', 'maxCostWei'];

function withContext(e: unknown, adapter: ChainAdapter, ctx: Ctx): ChainError {
  if (e instanceof ChainError) {
    return new ChainError({ kind: e.kind, reason: e.reason, cause: e.cause ?? e, network: e.network ?? ctx.network, contract: e.contract ?? ctx.contract, fn: e.fn ?? ctx.fn });
  }
  const parts = adapter.toChainError(e);
  const reason = (parts.kind === 'revert' || parts.data) ? decodeRevertData(parts.data) ?? parts.reason : parts.reason;
  return new ChainError({ kind: parts.kind, reason, cause: e, ...ctx });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ChainError({ kind: 'timeout', reason: `sem confirmação em ${ms} ms` })), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

const settle = async <T>(p: Promise<T>): Promise<Settled<T>> => {
  try { return { status: 'fulfilled', value: await p }; } catch (e) { return { status: 'rejected', error: e as ChainError }; }
};

export function createChain(config: ChainConfig) {
  const networks = new Map<string, Network>();
  for (const [name, n] of Object.entries(config.networks ?? {})) {
    if (!n?.adapter) throw configError(`rede "${name}" sem adaptador`);
    const gas = validateGasOptions((n.gas ?? {}) as Record<string, unknown>, NETWORK_GAS_KEYS, (r) => configError(`rede "${name}": ${r}`));
    networks.set(name, { name, adapter: n.adapter, gas, timeoutMs: n.timeoutMs ?? 120_000 });
  }
  const nonces = new NonceManager();

  const network = (name: string): Network => {
    const n = networks.get(name);
    if (!n) throw configError(`rede "${name}" não está configurada`);
    return n;
  };

  /** Pipeline de escrita (design D7): limite → preço → teto → nonce → adaptador → recibo. */
  async function send(
    net: Network,
    ctx: Ctx,
    kind: 'write' | 'deploy',
    base: { abi: readonly unknown[]; args: unknown[]; address?: Hex; functionName?: string; bytecode?: Hex },
    options: CallOptions,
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
      const gas = resolved.gas ?? applyMargin(await adapter.estimateGas(estimateReq), resolved.gasMargin);
      const fee: Fee = await resolveFee(resolved.price, adapter);
      checkCostCap(gas, fee, options.value, resolved.maxCostWei);

      const key = `${net.name}:${account.toLowerCase()}`;
      const nonce = await nonces.reserve(key, () => adapter.getPendingNonce());
      let raw: RawReceipt;
      try {
        const req = { abi: base.abi, args: base.args, value: options.value, gas, fee, nonce };
        raw = await withTimeout(
          kind === 'write'
            ? adapter.write({ ...req, address: base.address!, functionName: base.functionName! })
            : adapter.deploy({ ...req, bytecode: base.bytecode! }),
          net.timeoutMs,
        );
      } catch (e) {
        nonces.reset(key); // a transação pode não ter chegado ao nó: ressincroniza na próxima
        throw e;
      }

      const receipt = normalizeReceipt(raw, net.name);
      if (receipt.status === 'reverted') {
        let reason = `${REVERT_WITHOUT_REASON} (motivo indisponível)`;
        if (replay) {
          try { await replay(); } catch (e) { reason = withContext(e, adapter, ctx).reason; }
        }
        throw new ChainError({ kind: 'revert', reason, cause: receipt, ...ctx });
      }
      return receipt;
    } catch (e) {
      throw withContext(e, adapter, ctx);
    }
  }

  async function invoke(netName: string, abi: readonly unknown[], index: ReturnType<typeof indexFunctions>, address: Hex, contract: string | undefined, name: string, args: unknown[]) {
    const net = network(netName);
    let fn: AbiFunction;
    let prepared: ReturnType<typeof prepareCall>;
    const ctx: Ctx = { network: netName, contract, fn: name };
    try {
      fn = resolveFunction(index, name, args);
      ctx.fn = signature(fn);
      prepared = prepareCall(fn, args, ctx.fn);
    } catch (e) {
      throw withContext(e, net.adapter, ctx);
    }
    const one = [fn];
    const readReq = { abi: one, address, functionName: fn.name, args: prepared.args };
    if (isRead(fn)) {
      try {
        return normalizeOutputs(await net.adapter.read(readReq), fn.outputs);
      } catch (e) {
        throw withContext(e, net.adapter, ctx);
      }
    }
    return send(net, ctx, 'write', readReq, prepared.options, () => net.adapter.read({ ...readReq, from: net.adapter.account() }));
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
    let prepared: ReturnType<typeof prepareCall>;
    try {
      if (typeof bytecode !== 'string' || !/^0x([0-9a-fA-F]{2})+$/.test(bytecode)) throw configError('bytecode inválido: exige hex 0x não vazio');
      const ctor: Pick<AbiConstructor, 'inputs' | 'stateMutability'> = findConstructor(abi) ?? { inputs: [], stateMutability: 'nonpayable' };
      const clean = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined));
      prepared = prepareCall(ctor, [...args, clean], 'constructor');
    } catch (e) {
      throw withContext(e, net.adapter, ctx);
    }
    const receipt = await send(net, ctx, 'deploy', { abi, bytecode, args: prepared.args }, prepared.options);
    if (!receipt.contractAddress) throw new ChainError({ kind: 'unknown', reason: 'recibo de deploy sem contractAddress', cause: receipt, ...ctx });
    return { address: receipt.contractAddress, receipt };
  }

  /** Deploy em uma rede (lança em erro) ou em várias (resultado por rede, sem lançar). */
  function deploy(params: DeployParams, network: string): Promise<Deployed>;
  function deploy(params: DeployParams, networks: readonly string[]): Promise<Record<string, Settled<Deployed>>>;
  function deploy(params: DeployParams, target: string | readonly string[]): Promise<unknown> {
    if (typeof target === 'string') return deployOne(params, target);
    return Promise.all(target.map(async (n) => [n, await settle(deployOne(params, n))] as const)).then(Object.fromEntries);
  }

  return { contract, deploy, networks: () => [...networks.keys()] };
}

export type Chain = ReturnType<typeof createChain>;
