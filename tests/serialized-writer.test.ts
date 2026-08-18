import { describe, expect, it } from 'vitest';
import { SerializedWriter } from '../src/persistence/serialized-writer';

describe('SerializedWriter', () => {
  it('persists concurrent writes in enqueue order', async () => {
    const releases: Array<() => void> = [];
    const started: number[] = [];
    const writer = new SerializedWriter<number>(
      (value) =>
        new Promise<void>((resolve) => {
          started.push(value);
          releases.push(resolve);
        }),
    );

    const first = writer.enqueue(1);
    const second = writer.enqueue(2);
    await Promise.resolve();
    expect(started).toEqual([1]);
    releases.shift()?.();
    await first;
    await Promise.resolve();
    expect(started).toEqual([1, 2]);
    releases.shift()?.();
    await second;
  });

  it('continues after a failed write', async () => {
    const values: number[] = [];
    const writer = new SerializedWriter<number>((value) => {
      values.push(value);
      return value === 1
        ? Promise.reject(new Error('failed'))
        : Promise.resolve();
    });

    await expect(writer.enqueue(1)).rejects.toThrow('failed');
    await expect(writer.enqueue(2)).resolves.toBeUndefined();
    expect(values).toEqual([1, 2]);
  });
});
