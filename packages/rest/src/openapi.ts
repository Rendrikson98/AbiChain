import { isRead, signature, type AbiFunction, type AbiParameter, type FunctionIndex } from '@abichain/core';

type Schema = Record<string, unknown>;

const INT = /^u?int\d*$/;
const BYTES_N = /^bytes(\d+)$/;
const ARRAY = /^(.*)\[(\d*)\]$/;

/** Esquema JSON de um tipo da ABI, no formato que o handler aceita e devolve (design R4/R6). */
export function abiSchema(p: AbiParameter): Schema {
  const arr = ARRAY.exec(p.type);
  if (arr) {
    const items = abiSchema({ ...p, type: arr[1] } as AbiParameter);
    return arr[2] ? { type: 'array', items, minItems: Number(arr[2]), maxItems: Number(arr[2]) } : { type: 'array', items };
  }
  if (p.type === 'tuple') {
    const comps = (p as { components: readonly AbiParameter[] }).components;
    if (comps.every((c) => c.name)) {
      return { type: 'object', properties: Object.fromEntries(comps.map((c) => [c.name, abiSchema(c)])), required: comps.map((c) => c.name), additionalProperties: false };
    }
    return { type: 'array', prefixItems: comps.map(abiSchema), minItems: comps.length, maxItems: comps.length };
  }
  if (INT.test(p.type)) return { type: 'string', pattern: '^-?\\d+$', description: `${p.type} como string decimal` };
  if (p.type === 'address') return { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' };
  if (p.type === 'bool') return { type: 'boolean' };
  if (p.type === 'string') return { type: 'string' };
  const n = BYTES_N.exec(p.type);
  if (n) return { type: 'string', pattern: `^0x[0-9a-fA-F]{${Number(n[1]) * 2}}$` };
  if (p.type === 'bytes') return { type: 'string', pattern: '^0x([0-9a-fA-F]{2})*$' };
  return {};
}

/** Saída: vazia → null; uma → o valor; várias → objeto se todas nomeadas, senão array (como o core). */
function outputSchema(fn: AbiFunction): Schema {
  const outs = fn.outputs;
  if (outs.length === 0) return { type: 'null' };
  if (outs.length === 1) return abiSchema(outs[0]);
  return abiSchema({ type: 'tuple', components: outs } as unknown as AbiParameter);
}

const argsSchema = (fn: AbiFunction): Schema =>
  ({ type: 'array', prefixItems: fn.inputs.map(abiSchema), minItems: fn.inputs.length, maxItems: fn.inputs.length });

const RECEIPT: Schema = {
  type: 'object',
  properties: {
    network: { type: 'string' }, hash: { type: 'string' }, status: { enum: ['success', 'reverted'] },
    blockNumber: { type: 'string' }, gasUsed: { type: 'string' }, effectiveGasPrice: { type: 'string' },
    costWei: { type: 'string' }, contractAddress: { type: 'string' },
  },
};

const ERROR_RESPONSE = { description: 'Erro normalizado', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };

export function buildOpenApi(
  contracts: Record<string, { addresses: Record<string, string> }>,
  routes: Map<string, { index: FunctionIndex }>,
  basePath: string,
) {
  const paths: Record<string, Schema> = {};
  for (const [name, { index }] of routes) {
    const networks = Object.keys(contracts[name].addresses);
    for (const [fnName, fns] of index.byName) {
      for (const fn of fns) {
        // Sobrecarga usa a assinatura no caminho; função única usa o nome.
        const segment = fns.length > 1 ? signature(fn) : fnName;
        const path = `${basePath}/{network}/${name}/${segment}`;
        const network = { name: 'network', in: 'path', required: true, schema: { type: 'string', enum: networks } };
        const errors = { 400: ERROR_RESPONSE, 403: ERROR_RESPONSE, 404: ERROR_RESPONSE, 422: ERROR_RESPONSE, 502: ERROR_RESPONSE, 504: ERROR_RESPONSE };
        const op = isRead(fn)
          ? {
              get: {
                operationId: `${name}_${signature(fn)}`, summary: signature(fn),
                parameters: [network, { name: 'args', in: 'query', required: fn.inputs.length > 0, content: { 'application/json': { schema: argsSchema(fn) } } }],
                responses: { 200: { description: 'Resultado', content: { 'application/json': { schema: { type: 'object', properties: { result: outputSchema(fn) }, required: ['result'] } } } }, ...errors },
              },
            }
          : {
              post: {
                operationId: `${name}_${signature(fn)}`, summary: signature(fn), parameters: [network],
                requestBody: {
                  required: fn.inputs.length > 0,
                  content: { 'application/json': { schema: {
                    type: 'object', additionalProperties: false,
                    properties: {
                      args: argsSchema(fn),
                      ...(fn.stateMutability === 'payable' ? { options: { type: 'object', additionalProperties: false, properties: { value: { type: 'string', pattern: '^\\d+$' } } } } : {}),
                    },
                  } } },
                },
                responses: { 200: { description: 'Recibo', content: { 'application/json': { schema: { type: 'object', properties: { receipt: RECEIPT }, required: ['receipt'] } } } }, ...errors },
              },
            };
        paths[path] = { ...(paths[path] ?? {}), ...op };
      }
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'API gerada da ABI', version: '0.0.0' },
    paths,
    components: {
      schemas: {
        Error: {
          type: 'object', required: ['error'],
          properties: { error: { type: 'object', required: ['kind', 'reason'], properties: { kind: { type: 'string' }, reason: { type: 'string' } } } },
        },
      },
    },
  };
}
