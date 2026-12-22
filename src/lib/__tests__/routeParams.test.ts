import { describe, expect, it } from 'vitest';
import { parseEscrowIdParam } from '../routeParams';

describe('parseEscrowIdParam', () => {
  it('parses a canonical positive safe integer', () => {
    expect(parseEscrowIdParam('1')).toBe(1);
    expect(parseEscrowIdParam('42')).toBe(42);
    expect(parseEscrowIdParam(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('rejects non-canonical numeric strings', () => {
    expect(parseEscrowIdParam('01')).toBeNull();
    expect(parseEscrowIdParam('1e3')).toBeNull();
    expect(parseEscrowIdParam('1.0')).toBeNull();
    expect(parseEscrowIdParam(' 1')).toBeNull();
    expect(parseEscrowIdParam('1 ')).toBeNull();
    expect(parseEscrowIdParam('+1')).toBeNull();
  });

  it('rejects non-positive values', () => {
    expect(parseEscrowIdParam('-1')).toBeNull();
    expect(parseEscrowIdParam('0')).toBeNull();
  });

  it('rejects non-numeric input', () => {
    expect(parseEscrowIdParam('abc')).toBeNull();
    expect(parseEscrowIdParam('')).toBeNull();
    expect(parseEscrowIdParam('1abc')).toBeNull();
  });

  it('rejects values above Number.MAX_SAFE_INTEGER', () => {
    expect(parseEscrowIdParam('9007199254740992')).toBeNull();
    expect(parseEscrowIdParam('9007199254740993')).toBeNull();
    expect(parseEscrowIdParam('99999999999999999999')).toBeNull();
  });
});