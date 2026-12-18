import { describe, expect, it } from 'vitest';
import { displayLeadSeconds } from '../audioClock';

describe('display lead', () => {
  it('draws one frame ahead of what is heard', () => {
    expect(displayLeadSeconds(16.7)).toBeCloseTo(0.0167);
  });
  it('caps a stalled frame and adds the user offset', () => {
    expect(displayLeadSeconds(250)).toBeCloseTo(0.034);
    expect(displayLeadSeconds(16, 100)).toBeCloseTo(0.116);
    expect(displayLeadSeconds(16, -40)).toBeCloseTo(-0.024);
    expect(displayLeadSeconds(16, 9999)).toBeCloseTo(0.516);
    expect(displayLeadSeconds(Number.NaN, Number.NaN)).toBe(0);
  });
});
