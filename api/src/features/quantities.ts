import type { QuantityRow, QuantityValidationResult } from '../../core/types';

export function validateQuantities(rows: QuantityRow[], min = 0, max = 0): QuantityValidationResult {
  let total = 0;
  const errors: string[] = [];

  for (const r of rows) {
    const q = Number(r.value) || 0;
    total += q;

    const available = (r.stock ?? 0) - (r.reserved ?? 0);
    if (q > 0 && available < q) {
      errors.push(
        available > 0
          ? `Insufficient free stock for ${r.productCode}. Some stock is reserved.`
          : `Insufficient stock for ${r.productCode}.`
      );
    }
  }

  if (total <= 0) errors.push('Please enter the required quantity before proceeding.');

  if (min > 0 && total < min) errors.push(`Minimum order quantity is ${min}.`);
  if (max > 0 && total > max) errors.push(`Maximum order quantity is ${max}.`);

  return { isValid: errors.length === 0, total, errors };
}

// Demo widget for the page
export function mountQuantitiesDemo(el: HTMLElement) {
  el.innerHTML = `
    <h2>Quantities (Demo)</h2>
    <div id="q-list"></div>
    <button id="addRow">Add row</button>
    <div id="q-status" style="margin-top:8px;"></div>
  `;

  const rows: QuantityRow[] = [
    { productCode: 'SKU-RED-S', color: 'RED', size: 'S', stock: 50, reserved: 5, value: 0 }
  ];

  const list = el.querySelector<HTMLDivElement>('#q-list')!;
  const status = el.querySelector<HTMLDivElement>('#q-status')!;

  const render = () => {
    list.innerHTML = rows.map((r, i) => `
      <div style="margin:6px 0; display:flex; gap:8px; align-items:center;">
        <code style="min-width:120px">${r.productCode}</code>
        <span>Avail: ${(r.stock ?? 0) - (r.reserved ?? 0)}</span>
        <input data-idx="${i}" type="number" min="0" value="${r.value}" style="width:80px"/>
      </div>
    `).join('');

    const { isValid, total, errors } = validateQuantities(rows, /*min*/ 1, /*max*/ 0);
    status.innerHTML = `
      <div>Total: <b>${total}</b></div>
      ${errors.length ? `<ul style="color:#b00020">${errors.map(e => `<li>${e}</li>`).join('')}</ul>` : '<div style="color:green">OK</div>'}
    `;

    list.querySelectorAll<HTMLInputElement>('input[type="number"]').forEach(inp => {
      inp.oninput = () => {
        const idx = Number(inp.dataset.idx);
        rows[idx].value = Number(inp.value) || 0;
        render();
      };
    });
  };

  el.querySelector('#addRow')!.addEventListener('click', () => {
    const i = rows.length + 1;
    rows.push({ productCode: `SKU-BLUE-${i}`, color: 'BLUE', size: 'M', stock: 20, reserved: 0, value: 0 });
    render();
  });

  render();
}
