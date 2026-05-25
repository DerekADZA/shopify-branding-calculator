export const money = (n: number, currency = 'ZAR') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
