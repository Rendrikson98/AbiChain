import type { ChainAdapter, ChainErrorParts, EstimateRequest, Fee, Hex } from '@abichain/core';
import { classifyMessage, toChecksumAddress } from '@abichain/core';
import { createRequire } from 'node:module';
type Web3Ctor = (typeof import('web3'))['default'];

// web3 v1 é CommonJS com tipos `export default`; o require evita a incompatibilidade de interop no ESM.
const Web3 = createRequire(import.meta.url)('web3') as Web3Ctor;

export interface Web3AdapterOptions {
  rpc: string;
  /** Opcional: sem chave a rede fica somente leitura. */
  privateKey?: Hex;
}

/** Padrão do próprio web3 v1 para EIP-1559 (web3-core-method): prioridade 2,5 gwei, maxFee = 2 × baseFee + prioridade. */
const DEFAULT_PRIORITY_FEE = 2_500_000_000n;

/** web3 v1 não aceita bigint: converte recursivamente para string decimal. */
function toWeb3(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(toWeb3);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toWeb3(v)]));
  return value;
}

const feeFields = (fee: Fee) =>
  'gasPrice' in fee
    ? { gasPrice: fee.gasPrice.toString() }
    : { maxFeePerGas: fee.maxFeePerGas.toString(), maxPriorityFeePerGas: fee.maxPriorityFeePerGas.toString() };

/** Adaptador web3.js v1: usa Contract/methods e a carteira local do web3, devolvendo dados brutos ao core. */
export function web3Adapter({ rpc, privateKey }: Web3AdapterOptions): ChainAdapter {
  const web3 = new Web3(rpc);
  const address = privateKey ? (web3.eth.accounts.wallet.add(privateKey).address as Hex) : undefined;
  const from = () => {
    if (!address) throw new Error('web3Adapter: rede sem chave privada');
    return address;
  };
  const contract = (abi: readonly unknown[], at?: string) => new web3.eth.Contract(abi as any, at);
  const callData = (abi: readonly unknown[], functionName: string, args: unknown[]) =>
    contract(abi).methods[functionName](...(toWeb3(args) as unknown[])).encodeABI() as Hex;
  const deployData = (abi: readonly unknown[], bytecode: Hex, args: unknown[]) =>
    contract(abi).deploy({ data: bytecode, arguments: toWeb3(args) as unknown[] }).encodeABI() as Hex;

  /** Envia pela carteira local. Revert minerado: web3 lança com `receipt`; aqui vira recibo (contrato do adaptador). */
  async function send(tx: Record<string, unknown>) {
    try {
      return await web3.eth.sendTransaction(tx as any);
    } catch (e: any) {
      if (e?.receipt && e.receipt.status === false) return e.receipt;
      throw e;
    }
  }

  return {
    read: ({ abi, address: to, functionName, args, from: caller }) =>
      contract(abi, to).methods[functionName](...(toWeb3(args) as unknown[])).call(caller ? { from: caller } : {}),

    write: ({ abi, address: to, functionName, args, value, gas, fee, nonce }) =>
      send({
        from: from(), to, data: callData(abi, functionName, args), gas: gas.toString(), nonce,
        value: value?.toString(), ...feeFields(fee),
      }),

    deploy: ({ abi, bytecode, args, value, gas, fee, nonce }) =>
      send({ from: from(), data: deployData(abi, bytecode, args), gas: gas.toString(), nonce, value: value?.toString(), ...feeFields(fee) }),

    async estimateGas(req: EstimateRequest) {
      const data = req.type === 'write' ? callData(req.abi, req.functionName, req.args) : deployData(req.abi, req.bytecode, req.args);
      const to = req.type === 'write' ? req.address : undefined;
      return BigInt(await web3.eth.estimateGas({ from: from(), to, data, value: req.value?.toString() } as any));
    },

    async suggestFee(): Promise<Fee> {
      const block: any = await web3.eth.getBlock('latest');
      if (block?.baseFeePerGas != null) {
        const maxPriorityFeePerGas = DEFAULT_PRIORITY_FEE;
        return { maxFeePerGas: BigInt(block.baseFeePerGas) * 2n + maxPriorityFeePerGas, maxPriorityFeePerGas };
      }
      return { gasPrice: BigInt(await web3.eth.getGasPrice()) };
    },

    getPendingNonce: () => web3.eth.getTransactionCount(from(), 'pending'),

    account: () => (address ? toChecksumAddress(address) : undefined),

    toChainError(raw: unknown): ChainErrorParts {
      const e = raw as { message?: string; data?: unknown };
      // Formato observado no spike: revert traz `data` com Error(string) ABI-encoded.
      const data = typeof e?.data === 'string' ? e.data : typeof (e?.data as any)?.data === 'string' ? (e.data as any).data : undefined;
      return { ...classifyMessage(String(e?.message ?? raw)), data };
    },
  };
}
