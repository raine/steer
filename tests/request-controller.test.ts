import { describe, expect, it } from 'vitest';
import { RequestClock } from '../src/session/controller';

describe('RequestClock', () => {
  it('invalidates older requests whenever the clock advances', () => {
    const clock = new RequestClock();
    const first = clock.next();
    expect(clock.isCurrent(first)).toBe(true);
    const second = clock.next();
    expect(clock.isCurrent(first)).toBe(false);
    expect(clock.isCurrent(second)).toBe(true);
  });
});
