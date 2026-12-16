import type { ChainAdapter, ChainErrorParts, EstimateRequest, Fee, Hex } from '@abichain/core';
import { REVERT_WITHOUT_REASON, classifyMessage } from '@abichain/core';
import {
  BaseError, ContractFunctionRevertedError, TransactionReceiptNotFoundError, createPublicClient, encodeDeployData, encodeFunctionData,
  getContractError, http, numberToHex, type Abi,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export interface ViemAdapterOptions {
  rpc: string;
  /** Opcional: sem chave a rede fica somente leitura. */
  privateKey?: Hex;
}

const feeFields = (fee: Fee) =>
  'gasPrice' in fee ? { gasPrice: fee.gasPrice } : { maxFeePerGas: fee.maxFeePerGas, maxPriorityFeePerGas: fee.maxPriorityFeePerGas };

/**
 * Adaptador viem v2: lê com readContract, estima com eth_estimateGas, assina com a conta local e envia o bruto.
 * Gas, taxa e nonce vêm do core; o envio não refaz o preparo da transação (design R2 de reduce-adapter-rpc-calls).
 */
export function viemAdapter({ rpc, privateKey }: ViemAdapterOptions): ChainAdapter {
  const transport = http(rpc);
  const pub = createPublicClient({ transport });
  const account = privateKey ? privateKeyToAccount(privateKey) : undefined;
  const needAccount = () => {
    if (!account) throw new Error('viemAdapter: rede sem chave privada');
    return account;
  };

  /** chainId consultado uma vez por adaptador; uma falha limpa o cache para a próxima operação tentar de novo. */
  let chainIdP: Promise<number> | undefined;
  const chainId = () => (chainIdP ??= pub.getChainId().catch((e) => { chainIdP = undefined; throw e; }));

  async function send(tx: { to?: Hex; data: Hex; value?: bigint; gas: bigint; fee: Fee; nonce: number }): Promise<Hex> {
    const signer = needAccount();
    const { fee, ...rest } = tx;
    const serializedTransaction = await signer.signTransaction({
      ...rest, ...feeFields(fee), chainId: await chainId(), type: 'gasPrice' in fee ? 'legacy' : 'eip1559',
    } as any);
    return pub.sendRawTransaction({ serializedTransaction });
  }

  const callData = (abi: readonly unknown[], functionName: string, args: unknown[]) =>
    encodeFunctionData({ abi: abi as Abi, functionName, args } as any);
  const deployData = (abi: readonly unknown[], bytecode: Hex, args: unknown[]) =>
    encodeDeployData({ abi: abi as Abi, bytecode, args } as any);

  return {
    name: 'viem',
    read: ({ abi, address, functionName, args, from }) =>
      pub.readContract({ abi: abi as Abi, address, functionName, args, account: from }),

    submitWrite: ({ abi, address, functionName, args, value, gas, fee, nonce }) =>
      send({ to: address, data: callData(abi, functionName, args), value, gas, fee, nonce }),

    submitDeploy: ({ abi, bytecode, args, value, gas, fee, nonce }) =>
      send({ data: deployData(abi, bytecode, args), value, gas, fee, nonce }),

    async getReceipt(hash) {
      try {
        return await pub.getTransactionReceipt({ hash });
      } catch (e) {
        if (e instanceof TransactionReceiptNotFoundError) return null; // ainda pendente
        throw e;
      }
    },

    async estimateGas(req: EstimateRequest) {
      const from = needAccount().address;
      const write = req.type === 'write';
      const data = write ? callData(req.abi, req.functionName, req.args) : deployData(req.abi, req.bytecode, req.args);
      const value = req.value != null ? numberToHex(req.value) : undefined;
      try {
        // Chamada direta: estimateContractGas passa pelo preparo do viem (eth_fillTransaction ou chainId/nonce/bloco).
        return BigInt(await pub.request({ method: 'eth_estimateGas', params: [{ from, to: write ? req.address : undefined, data, value }] } as any));
      } catch (e) {
        // Recria a cadeia com ContractFunctionRevertedError para o motivo do revert ser decodificado pela ABI.
        if (write && e instanceof BaseError) throw getContractError(e, { abi: req.abi as Abi, address: req.address, functionName: req.functionName, args: req.args });
        throw e;
      }
    },

    async suggestFee(): Promise<Fee> {
      try {
        const { maxFeePerGas, maxPriorityFeePerGas } = await pub.estimateFeesPerGas();
        return { maxFeePerGas, maxPriorityFeePerGas };
      } catch {
        return { gasPrice: await pub.getGasPrice() }; // rede sem EIP-1559
      }
    },

    getPendingNonce: () => pub.getTransactionCount({ address: needAccount().address, blockTag: 'pending' }),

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
