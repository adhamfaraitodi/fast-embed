export interface CircuitBreakerOptions {
  threshold?: number;
  cooldownMs?: number;
  onTrip?: (key: string, consecutiveFailures: number, cooldownMs: number) => void;
}

interface CircuitState {
  failures: number;
  openUntil: number;
}

export class CircuitBreaker {
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly onTrip?: (key: string, consecutiveFailures: number, cooldownMs: number) => void;
  private readonly states = new Map<string, CircuitState>();

  constructor(options: CircuitBreakerOptions = {}) {
    this.threshold = options.threshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 15 * 60 * 1000;
    this.onTrip = options.onTrip;
  }

  isOpen(key: string): boolean {
    const state = this.states.get(key);
    if (!state || state.openUntil === 0) return false;
    if (Date.now() >= state.openUntil) {
      this.states.delete(key);
      return false;
    }
    return true;
  }

  recordSuccess(key: string): void {
    this.states.delete(key);
  }

  recordFailure(key: string): void {
    let state = this.states.get(key);
    if (state && state.openUntil > 0) {
      if (Date.now() < state.openUntil) return;
      state = { failures: 0, openUntil: 0 };
    }
    state ??= { failures: 0, openUntil: 0 };
    state.failures += 1;

    if (state.failures >= this.threshold) {
      state.openUntil = Date.now() + this.cooldownMs;
      this.onTrip?.(key, state.failures, this.cooldownMs);
    }

    this.states.set(key, state);
  }
}
