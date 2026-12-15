import type {
  Abi, AbiFunction, AbiParameter, AbiParametersToPrimitiveTypes, ExtractAbiFunction, ExtractAbiFunctionNames,
} from 'abitype';
import type { ChainError } from './errors.js';
import type { Receipt } from './receipt.js';
import type { CallOptions } from './validate.js';

type Hex = `0x${string}`;

/** Tipo TypeScript da saída NORMALIZADA (inteiros sempre bigint, diferente do padrão do abitype). */
export type OutputOf<P> = P extends { type: `${infer T}[${string}]` }
  ? OutputOf<Omit<P, 'type'> & { type: T }>[]
  : P extends { type: 'tuple'; components: infer C extends readonly AbiParameter[] }
    ? TupleOf<C>
    : P extends { type: `uint${string}` | `int${string}` }
      ? bigint
      : P extends { type: 'address' | `bytes${string}` }
        ? Hex
        : P extends { type: 'bool' }
          ? boolean
          : P extends { type: 'string' }
            ? string
            : unknown;

type AllNamed<C extends readonly AbiParameter[]> = C[number] extends { name: `${infer N}` } ? (N extends '' ? false : true) : false;

type TupleOf<C extends readonly AbiParameter[]> = AllNamed<C> extends true
  ? { [K in C[number] as K['name'] & string]: OutputOf<K> }
  : { [I in keyof C]: OutputOf<C[I]> };

export type ReturnOf<F extends AbiFunction> = F['outputs'] extends readonly []
  ? undefined
  : F['outputs'] extends readonly [infer O]
    ? OutputOf<O>
    : TupleOf<F['outputs']>;

type Result<F extends AbiFunction> = F['stateMutability'] extends 'view' | 'pure' ? ReturnOf<F> : Receipt;
type Out<F extends AbiFunction, All> = All extends true ? Record<string, Settled<Result<F>>> : Result<F>;
type Inputs<F extends AbiFunction> = AbiParametersToPrimitiveTypes<F['inputs'], 'inputs'>;

// Duas assinaturas separadas (sem/com opções): união de tuplas no rest quebra a resolução de sobrecarga do TypeScript.
type MethodOf<F extends AbiFunction, All> = ((...args: Inputs<F>) => Promise<Out<F, All>>) &
  ((...args: [...Inputs<F>, CallOptions]) => Promise<Out<F, All>>);

type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;

/** Sobrecargas viram assinaturas sobrecarregadas do método. */
type Method<A extends Abi, N extends string, All> = UnionToIntersection<
  ExtractAbiFunction<A, N> extends infer F ? (F extends AbiFunction ? MethodOf<F, All> : never) : never
>;

type Untyped<All> = Record<string, (...args: any[]) => Promise<All extends true ? Record<string, Settled<any>> : any>>;

// shortcut: em ABI tipada, chamar pela assinatura completa (c['set(address)']) não é tipado; exige cast. Gerar as chaves de assinatura no nível de tipo se virar demanda.
export type ContractMethods<A extends readonly unknown[], All = false> = A extends Abi
  ? Abi extends A
    ? Untyped<All>
    : { [N in ExtractAbiFunctionNames<A>]: Method<A, N, All> }
  : Untyped<All>;

export type Settled<T> = { status: 'fulfilled'; value: T } | { status: 'rejected'; error: ChainError };

export type AllMethods<A extends readonly unknown[]> = ContractMethods<A, true>;

export interface ContractHandle<A extends readonly unknown[]> {
  on(network: string): ContractMethods<A>;
  all(): AllMethods<A>;
}

export interface Deployed {
  address: Hex;
  receipt: Receipt;
}
