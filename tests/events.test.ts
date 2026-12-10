import { describe, expect, it } from 'vitest';
import { activeEvent } from '../shared/events.ts';

describe('festival events', () => {
  it('finds dated and yearly events', () => {
    expect(activeEvent(new Date('2026-12-15T12:00:00Z'))?.id).toBe('launch');
    expect(activeEvent(new Date('2028-04-14T12:00:00Z'))?.id).toBe('thingyan');
    expect(activeEvent(new Date('2027-11-12T12:00:00Z'))?.id).toBe('tazaungdaing');
    expect(activeEvent(new Date('2027-06-01T12:00:00Z'))).toBeNull();
  });
});
