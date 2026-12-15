interface Slot { value?: number; init?: Promise<number> }

/**
 * Sequência de nonce por (rede, conta). A primeira reserva consulta o nó; as seguintes
 * incrementam em memória de forma síncrona, garantindo números únicos sob concorrência.
 * shortcut: em memória, não coordena vários processos com a mesma conta; usar um store compartilhado se isso for necessário.
 */
export class NonceManager {
  private slots = new Map<string, Slot>();

  async reserve(key: string, fetchPending: () => Promise<number>): Promise<number> {
    let slot = this.slots.get(key);
    if (!slot) this.slots.set(key, (slot = {}));
    if (slot.value === undefined) {
      const init = (slot.init ??= fetchPending());
      try {
        const pending = await init;
        if (slot.value === undefined) slot.value = pending;
      } catch (e) {
        if (slot.init === init) slot.init = undefined;
        throw e;
      }
    }
    return slot.value!++;
  }

  /** Descarta a sequência; a próxima reserva ressincroniza com o nonce pendente do nó. */
  reset(key: string): void {
    this.slots.delete(key);
  }
}
