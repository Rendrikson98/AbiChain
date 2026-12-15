import type { ChainAdapter, ChainErrorParts, EstimateRequest, Fee, Hex } from '@abichain/core';
import { REVERT_WITHOUT_REASON, classifyMessage } from '@abichain/core';
import {
  BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, encodeDeployData, http, type Abi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export interface ViemAdapterOptions {
  rpc: string;
  /** Opcional: sem chave a rede fica somente leitura. */
  privateKey?: Hex;
}

/** Maior atraso aceito pelos timers do Node (Infinity vira 1 ms). */
const MAX_TIMER = 2_147_483_647;

const feeFields = (fee: Fee) =>
  'gasPrice' in fee ? { gasPrice: fee.gasPrice } : { maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas };

/** Adaptador viem v2: usa readContract/writeContract/deployContract e devolve dados brutos ao core. */
export function viemAdapter({ rpc, privateKey }: ViemAdapterOptions): ChainAdapter {
  const transport = http(rpc);
  const pub = createPublicClient({ transport });
  const account = privateKey ? privateKeyToAccount(privateKey) : undefined;
  const wallet = account ? createWalletClient({ account, transport }) : undefined;
  const needWallet = () => {
    if (!wallet || !account) throw new Error('viemAdapter: rede sem chave privada');
    return { wallet, account };
  };

  return {
    read: ({ abi, address, functionName, args, from }) =>
      pub.readContract({ abi: abi as Abi, address, functionName, args, account: from }),

    async write({ abi, address, functionName, args, value, gas, fee, nonce }) {
      const { wallet } = needWallet();
      const hash = await wallet.writeContract({
        abi: abi as Abi, address, functionName, args, value, gas, nonce, chain: null, ...feeFields(fee),
      } as any);
      return pub.waitForTransactionReceipt({ hash, timeout: MAX_TIMER }); // o core controla o timeout
    },

    async deploy({ abi, bytecode, args, value, gas, fee, nonce }) {
      const { wallet } = needWallet();
      const hash = await wallet.deployContract({
        abi: abi as Abi, bytecode, args, value, gas, nonce, chain: null, ...feeFields(fee),
      } as any);
      return pub.waitForTransactionReceipt({ hash, timeout: MAX_TIMER });
    },

    estimateGas(req: EstimateRequest) {
      const { account } = needWallet();
      if (req.type === 'write') {
        return pub.estimateContractGas({
          abi: req.abi as Abi, address: req.address, functionName: req.functionName, args: req.args, value: req.value, account,
        } as any);
      }
      const data = encodeDeployData({ abi: req.abi as Abi, bytecode: req.bytecode, args: req.args } as any);
      return pub.estimateGas({ account, data, value: req.value });
    },

    async suggestFee(): Promise<Fee> {
      try {
        const { maxFeePerGas, maxPriorityFeePerGas } = await pub.estimateFeesPerGas();
        return { maxFeePerGas, maxPriorityFeePerGas };
      } catch {
        return { gasPrice: await pub.getGasPrice() }; // rede sem EIP-1559
      }
    },

    getPendingNonce: () => pub.getTransactionCount({ address: needWallet().account.address, blockTag: 'pending' }),

    account: () => account?.address,

    toChainError(raw: unknown): ChainErrorParts {
      if (raw instanceof BaseError) {
        const revert = raw.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
        if (revert) {
          // Formato observado no spike: sem motivo, viem informa "execution reverted".
          const reason = !revert.reason || revert.reason === 'execution reverted' ? REVERT_WITHOUT_REASON : revert.reason;
          return { kind: 'revert', reason, data: revert.raw };
        }
        return classifyMessage(`${raw.shortMessage}\n${raw.details ?? ''}`);
      }
      return classifyMessage(String((raw as Error)?.message ?? raw));
    },
  };
}
