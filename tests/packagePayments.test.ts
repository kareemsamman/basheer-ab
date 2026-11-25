import { describe, expect, test } from 'bun:test';
import { allocateCollectedTotal, collectedTotal, collectionPrice, collectionTarget, visaTargetAddon } from '../src/lib/packagePayments';

const policies = [
  { id: 'compulsory', policy_type_parent: 'ELZAMI', insurance_price: 4401 },
  { id: 'third', policy_type_parent: 'THIRD_FULL', insurance_price: 3500 },
  { id: 'services', policy_type_parent: 'ROAD_SERVICE', insurance_price: 800 },
];

describe('package collection', () => {
  test('third 3500 and services 800 cost 4300, not 8701', () => {
    expect(collectionPrice(policies)).toBe(4300);
  });
  test('2136 received leaves 2164, without counting automatic compulsory cash', () => {
    const paid = collectedTotal([
      { amount: 4401, locked: true, source: 'system' },
      { amount: 2136, refused: false },
    ]);
    expect(collectionPrice(policies) - paid).toBe(2164);
  });
  test('opening compulsory routes new collection to third', () => {
    expect(collectionTarget(policies)).toBe('third');
  });
  test('a grouped 2136 payment covers services and third, not compulsory', () => {
    const allocation = allocateCollectedTotal(policies, 2136);
    expect(allocation.find(p => p.id === 'compulsory')?.price).toBe(0);
    expect(allocation.find(p => p.id === 'third')?.remaining).toBe(2164);
    expect(allocation.find(p => p.id === 'services')?.remaining).toBe(0);
  });
  test('returned and refused payments do not reduce collection debt', () => {
    expect(collectedTotal([{ amount: 2136, cheque_status: 'returned' }, { amount: 2164, refused: true }])).toBe(0);
  });
  test('office commission remains collectible for compulsory-only insurance', () => {
    expect(collectionPrice([{ ...policies[0], office_commission: 150 }])).toBe(150);
  });
  test('third main is reused for Visa even when compulsory is an addon', () => {
    expect(visaTargetAddon('THIRD_FULL', [{ type: 'elzami', enabled: true }, { type: 'road_service', enabled: true }])).toBeUndefined();
  });
  test('compulsory main uses third addon, not another compulsory policy', () => {
    const third = { type: 'third_full', enabled: true };
    expect(visaTargetAddon('ELZAMI', [{ type: 'elzami', enabled: true }, third])).toBe(third);
  });
});