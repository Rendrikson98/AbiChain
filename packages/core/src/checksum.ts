import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** Endereço no formato de checksum EIP-55. Assume entrada já validada por isAddress. */
export function toChecksumAddress(address: string): `0x${string}` {
  const lower = address.slice(2).toLowerCase();
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  let out = '0x';
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out as `0x${string}`;
}

/** Aceita minúsculo, maiúsculo ou checksum correto; rejeita checksum misto incorreto. */
export function isAddress(value: unknown): value is string {
  if (typeof value !== 'string' || !ADDRESS.test(value)) return false;
  const body = value.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return toChecksumAddress(value) === value;
}

export function keccakHex(text: string): string {
  return bytesToHex(keccak_256(utf8ToBytes(text)));
}
