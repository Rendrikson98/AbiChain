import {
  ChainError, indexFunctions, isRead, resolveFunction, signature,
  type AbiFunction, type Chain, type ChainErrorKind, type FunctionIndex,
} from '@abichain/core';
import { buildOpenApi } from './openapi.js';

export interface ContractRoute {
  abi: readonly unknown[];
  addresses: Record<string, string>;
  /** Funções de escrita expostas, por nome (todas as sobrecargas) ou assinatura. Sem lista, nenhuma escrita. */
  write?: readonly string[];
}

export interface RestCall {
  network: string;
  contract: string;
  fn: string;
  op: 'read' | 'write';
  args: unknown[];
}

export interface RestHandlerOptions {
  chain: Chain;
  contracts: Record<string, ContractRoute>;
  /** Obrigatório com escrita exposta; chamado antes de cada chamada (leitura também). */
  authorize?: (request: Request, call: RestCall) => boolean | Promise<boolean>;
  /** Prefixo removido do caminho antes do roteamento, ex.: '/api'. */
  basePath?: string;
  /** Tamanho máximo do corpo. Padrão: 64 KiB. */
  maxBodyBytes?: number;
}

export type RestHandler = (request: Request) => Promise<Response>;

type HttpKind = ChainErrorKind | 'not-found' | 'method-not-allowed' | 'forbidden';

const STATUS: Record<HttpKind, number> = {
  'invalid-argument': 400, 'forbidden': 403, 'not-found': 404, 'method-not-allowed': 405, 'nonce': 409,
  'revert': 422, 'out-of-gas': 422, 'funds': 422, 'config': 500, 'unknown': 500, 'rpc': 502, 'timeout': 504,
};

class HttpError extends Error {
  constructor(readonly kind: HttpKind, readonly reason: string, readonly status = STATUS[kind], readonly headers: Record<string, string> = {}) {
    super(reason);
  }
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

const configError = (reason: string) => new ChainError({ kind: 'config', reason });

interface Route {
  name: string;
  index: FunctionIndex;
  /** Métodos gerados pelo core sobre a ABI exposta. */
  on: (network: string) => Record<string, (...args: unknown[]) => Promise<unknown>>;
  networks: Set<string>;
}

/** ABI exposta (design R2): leituras + funções da allowlist. O que não está aqui não existe para o cliente. */
function exposedAbi(name: string, abi: readonly unknown[], write: readonly string[]): unknown[] {
  const index = indexFunctions(abi);
  const allowed = new Set<AbiFunction>();
  for (const entry of write) {
    const fns = index.bySignature.has(entry.replace(/\s+/g, '')) ? [index.bySignature.get(entry.replace(/\s+/g, ''))!] : index.byName.get(entry);
    if (!fns) throw configError(`contrato "${name}": função de escrita "${entry}" não existe na ABI`);
    for (const f of fns) {
      if (isRead(f)) throw configError(`contrato "${name}": "${signature(f)}" é de leitura e não pode estar na lista de escrita`);
      allowed.add(f);
    }
  }
  return (abi as { type?: string }[]).filter((x) => x?.type === 'function' && (isRead(x as AbiFunction) || allowed.has(x as AbiFunction)));
}

export function createRestHandler(options: RestHandlerOptions): RestHandler {
  const { chain, authorize, maxBodyBytes = 65_536 } = options;
  const basePath = (options.basePath ?? '').replace(/\/+$/, '');
  const routes = new Map<string, Route>();

  for (const [name, spec] of Object.entries(options.contracts)) {
    const abi = exposedAbi(name, spec.abi, spec.write ?? []);
    const hasWrite = abi.some((f) => !isRead(f as AbiFunction));
    if (hasWrite) {
      if (!authorize) throw configError(`contrato "${name}" expõe escrita: configure authorize`);
      for (const net of Object.keys(spec.addresses)) {
        if (chain.networkGas(net).maxCostWei === undefined) {
          throw configError(`rede "${net}" sem maxCostWei: escrita por HTTP exige teto de custo (contrato "${name}")`);
        }
      }
    }
    const handle = chain.contract(abi, spec.addresses, { name });
    routes.set(name, { name, index: indexFunctions(abi), on: (net) => handle.on(net) as any, networks: new Set(Object.keys(spec.addresses)) });
  }
  const openapi = buildOpenApi(options.contracts, routes, basePath);

  async function readArgs(request: Request, read: boolean): Promise<{ args: unknown[]; options?: Record<string, unknown> }> {
    if (read) {
      const raw = new URL(request.url).searchParams.get('args');
      if (raw === null) return { args: [] };
      const args = parseJson(raw, 'args');
      if (!Array.isArray(args)) throw new HttpError('invalid-argument', 'args deve ser um array JSON');
      return { args };
    }
    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > maxBodyBytes) throw new HttpError('invalid-argument', `corpo acima de ${maxBodyBytes} bytes`, 413);
    const text = await request.text();
    if (new TextEncoder().encode(text).length > maxBodyBytes) throw new HttpError('invalid-argument', `corpo acima de ${maxBodyBytes} bytes`, 413);
    const body = text.trim() === '' ? {} : parseJson(text, 'corpo');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError('invalid-argument', 'corpo deve ser um objeto JSON');
    const { args = [], options: opts, ...rest } = body as Record<string, unknown>;
    if (Object.keys(rest).length) throw new HttpError('invalid-argument', `campos não permitidos no corpo: ${Object.keys(rest).join(', ')}`);
    if (!Array.isArray(args)) throw new HttpError('invalid-argument', 'args deve ser um array JSON');
    if (opts !== undefined && (!opts || typeof opts !== 'object' || Array.isArray(opts))) throw new HttpError('invalid-argument', 'options deve ser um objeto');
    return { args, options: opts as Record<string, unknown> | undefined };
  }

  async function route(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (basePath && path !== basePath && !path.startsWith(`${basePath}/`)) throw new HttpError('not-found', 'rota inexistente');
    const parts = path.slice(basePath.length).split('/').filter(Boolean).map((p) => {
      try { return decodeURIComponent(p); } catch { throw new HttpError('invalid-argument', 'caminho com codificação inválida'); }
    });

    if (parts.length === 1 && parts[0] === 'openapi.json') {
      if (request.method !== 'GET') throw new HttpError('method-not-allowed', 'use GET', 405, { allow: 'GET' });
      return json(200, openapi);
    }
    if (parts.length !== 3) throw new HttpError('not-found', 'rota inexistente: use /{rede}/{contrato}/{função}');
    const [network, contract, fnName] = parts;
    const r = routes.get(contract);
    if (!r) throw new HttpError('not-found', `contrato "${contract}" não registrado`);
    if (!r.networks.has(network)) throw new HttpError('not-found', `contrato "${contract}" não tem endereço na rede "${network}"`);
    const candidates = r.index.bySignature.get(fnName.replace(/\s+/g, '')) ? [r.index.bySignature.get(fnName.replace(/\s+/g, ''))!] : r.index.byName.get(fnName);
    if (!candidates) throw new HttpError('not-found', `função "${fnName}" não existe ou não está exposta`);

    // O método HTTP decide o tipo da operação; sobrecargas com mutabilidade diferente são filtradas por ele.
    const wantsRead = request.method === 'GET';
    if (request.method !== 'GET' && request.method !== 'POST') {
      throw new HttpError('method-not-allowed', 'use GET para leitura ou POST para transação', 405, { allow: 'GET, POST' });
    }
    const matching = candidates.filter((f) => isRead(f) === wantsRead);
    if (!matching.length) {
      const allow = isRead(candidates[0]) ? 'GET' : 'POST';
      throw new HttpError('method-not-allowed', `"${fnName}" aceita só ${allow}`, 405, { allow });
    }

    const { args, options: opts } = await readArgs(request, wantsRead);
    const sub = indexFunctions(matching);
    let fn: AbiFunction;
    try {
      fn = resolveFunction(sub, matching.length === 1 ? signature(matching[0]) : fnName, args);
    } catch (e) {
      throw e instanceof ChainError ? new HttpError('invalid-argument', e.reason) : e;
    }

    const callArgs = [...args];
    if (opts !== undefined) {
      const extra = Object.keys(opts).filter((k) => k !== 'value');
      if (extra.length) throw new HttpError('invalid-argument', `opções não permitidas pelo cliente: ${extra.join(', ')}`);
      if ('value' in opts) {
        if (fn.stateMutability !== 'payable') throw new HttpError('invalid-argument', `"${signature(fn)}" não é payable: value não permitido`);
        if (typeof opts.value !== 'string' || !/^\d+$/.test(opts.value)) throw new HttpError('invalid-argument', 'value deve ser string decimal');
        callArgs.push({ value: BigInt(opts.value) });
      }
    }

    if (authorize) {
      let ok: boolean;
      try {
        ok = await authorize(request, { network, contract, fn: signature(fn), op: wantsRead ? 'read' : 'write', args });
      } catch {
        throw new HttpError('unknown', 'falha na autorização');
      }
      if (ok !== true) throw new HttpError('forbidden', 'chamada não autorizada');
    }

    const value = await r.on(network)[signature(fn)](...callArgs);
    return json(200, wantsRead ? { result: value ?? null } : { receipt: value });
  }

  return async (request) => {
    try {
      return await route(request);
    } catch (e) {
      if (e instanceof HttpError) return json(e.status, { error: { kind: e.kind, reason: e.reason } }, e.headers);
      if (e instanceof ChainError) return json(STATUS[e.kind] ?? 500, { error: { kind: e.kind, reason: e.reason } });
      return json(500, { error: { kind: 'unknown', reason: 'erro interno' } }); // nunca expõe a causa
    }
  };
}

function parseJson(text: string, what: string): unknown {
  try { return JSON.parse(text); } catch { throw new HttpError('invalid-argument', `${what}: JSON malformado`); }
}
