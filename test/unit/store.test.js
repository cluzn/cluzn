import { describe, expect, it, vi } from 'vitest';
import { createStore } from '../../src/lib/store.js';

/** @typedef {{ a: number, b: number }} State */

describe('createStore', () => {
  it('gets, sets and updates', () => {
    const store = createStore({ a: 1, b: 1 });
    store.set({ a: 2, b: 2 });
    store.update((state) => ({ ...state, a: 3 }));
    expect(store.get()).toEqual({ a: 3, b: 2 });
  });

  it('calls a subscriber only when its selected value changes', () => {
    const store = createStore({ a: 1, b: 1 });
    const fn = vi.fn();
    store.subscribe((state) => state.a, fn);
    expect(fn).not.toHaveBeenCalled();
    store.set({ a: 1, b: 2 });
    expect(fn).not.toHaveBeenCalled();
    store.set({ a: 5, b: 2 });
    expect(fn.mock.calls).toEqual([[5, 1]]);
  });

  it('treats NaN as equal to itself', () => {
    const store = createStore({ value: NaN });
    const fn = vi.fn();
    store.subscribe((state) => state.value, fn);
    store.set({ value: NaN });
    expect(fn).not.toHaveBeenCalled();
  });

  it('stops after unsubscribing, also in the middle of a round', () => {
    const store = createStore(0);
    const second = vi.fn();
    /** @type {() => void} */
    let leave = () => {};
    store.subscribe(
      (state) => state,
      () => leave(),
    );
    leave = store.subscribe((state) => state, second);
    store.set(1);
    store.set(2);
    expect(second).not.toHaveBeenCalled();
  });

  it('never reports an old value when a subscriber sets the store again', () => {
    const store = createStore(0);
    /** @type {number[]} */
    const seen = [];
    store.subscribe(
      (state) => state,
      (value) => {
        if (value === 1) store.set(2);
      },
    );
    store.subscribe(
      (state) => state,
      (value) => seen.push(value),
    );
    store.set(1);
    expect(seen).toEqual([2]);
  });
});
