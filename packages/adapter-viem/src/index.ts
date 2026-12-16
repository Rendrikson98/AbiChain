import type { ChainAdapter, ChainErrorParts, EstimateRequest, Fee, Hex } from '@abichain/core';
import { REVERT_WITHOUT_REASON, classifyMessage } from '@abichain/core';
import {
  BaseError, ContractFunctionRevertedError, TransactionReceiptNotFoundError, createPublicClient, createWalletClient, encodeDeployData, http, type Abi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export interface ViemAdapterOptions {
  rpc: string;
  /** Opcional: sem chave a rede fica somente leitura. */
  privateKey?: Hex;
}

const feeFields = (fee: Fee) =>
  'gasPrice' in fee ? { gasPrice: fee.gasPrice } : { maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas };

/** Adaptador viem v2: usa readContract/writeContract/deployContract/getTransactionReceipt e devolve dados brutos ao core. */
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
    name: 'viem',
    read: ({ abi, address, functionName, args, from }) =>
      pub.readContract({ abi: abi as Abi, address, functionName, args, account: from }),

    submitWrite: ({ abi, address, functionName, args, value, gas, fee, nonce }) =>
      needWallet().wallet.writeContract({
        abi: abi as Abi, address, functionName, args, value, gas, nonce, chain: null, ...feeFields(fee),
      } as any),

    submitDeploy: ({ abi, bytecode, args, value, gas, fee, nonce }) =>
      needWallet().wallet.deployContract({
        abi: abi as Abi, bytecode, args, value, gas, nonce, chain: null, ...feeFields(fee),
      } as any),

    async getReceipt(hash) {
      try {
        return await pub.getTransactionReceipt({ hash });
      } catch (e) {
        if (e instanceof TransactionReceiptNotFoundError) return null; // ainda pendente
        throw e;
      }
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
