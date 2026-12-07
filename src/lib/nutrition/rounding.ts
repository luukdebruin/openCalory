const ONE_DECIMAL = 10;
const TWO_DECIMALS = 100;

export function round1(value: number): number {
  return Math.round(value * ONE_DECIMAL) / ONE_DECIMAL;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * TWO_DECIMALS) / TWO_DECIMALS;
}
