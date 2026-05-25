export const debounce = <F extends (...a: any[]) => void>(fn: F, ms = 300) => {
  let t: any;
  return (...args: Parameters<F>) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};
