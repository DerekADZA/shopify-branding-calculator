import { mountQuantitiesDemo } from './features/quantities';
import { mountCalculator } from './features/calculator';

document.getElementById('pingApi')!.addEventListener('click', async () => {
  const out = document.getElementById('out')!;
  out.textContent = 'Loading...';
  const res = await fetch('/health');
  out.textContent = `${res.status} ${res.statusText}\n` + await res.text();
});

mountQuantitiesDemo(document.getElementById('quantities')!);

// NEW: calculator
const calcRoot = document.createElement('section');
document.querySelector('main')!.appendChild(calcRoot);
mountCalculator(calcRoot);
