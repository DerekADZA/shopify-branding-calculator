import { money } from '../../core/format';

type PriceLine = {
  label: string;
  qty?: number;
  unit?: number;     // per-unit price for this line
  total: number;
};

type ApiCalcResponse = {
  ok: boolean;
  message?: string;
  currency: string;
  qty: number;
  baseUnit: number;      // base unit price (excl. branding)
  lines: PriceLine[];    // branding & setup lines
  subtotal: number;      // base*qty + branding lines
  total: number;         // same as subtotal initially; we’ll apply client-side markup
};

function calcWithMarkup(api: ApiCalcResponse, pct: number) {
  const extra = api.total * (pct / 100);
  const grand = api.total + extra;
  const perUnit = grand / api.qty;
  const grossMargin = grand === 0 ? 0 : (extra / grand) * 100;
  return { extra, grand, perUnit, grossMargin };
}

export function mountCalculator(el: HTMLElement) {
  el.innerHTML = `
    <h2>Branding Calculator (Demo)</h2>
    <form id="calcForm" style="display:grid; gap:8px; max-width:520px;">
      <label>Product code
        <input id="prod" type="text" value="JC-SL-132-A" />
      </label>
      <label>Quantity
        <input id="qty" type="number" min="1" value="50" />
      </label>
      <button id="go" type="submit">Get prices</button>
    </form>

    <section id="calcResult" style="margin-top:16px; display:none;">
      <div id="calcSummary"></div>

      <div style="margin-top:12px;">
        <label>Markup (%)
          <input id="markup" type="number" min="0" value="0" />
        </label>
      </div>

      <div id="totals" style="margin-top:12px;"></div>
      <div id="lines" style="margin-top:12px;"></div>
    </section>
  `;

  const form = el.querySelector<HTMLFormElement>('#calcForm')!;
  const prod = el.querySelector<HTMLInputElement>('#prod')!;
  const qty = el.querySelector<HTMLInputElement>('#qty')!;
  const result = el.querySelector<HTMLElement>('#calcResult')!;
  const linesEl = el.querySelector<HTMLElement>('#lines')!;
  const totalsEl = el.querySelector<HTMLElement>('#totals')!;
  const summaryEl = el.querySelector<HTMLElement>('#calcSummary')!;
  const markupEl = el.querySelector<HTMLInputElement>('#markup')!;

  let lastApi: ApiCalcResponse | null = null;

  const render = () => {
    if (!lastApi) return;
    const pct = Number(markupEl.value) || 0;
    const { extra, grand, perUnit, grossMargin } = calcWithMarkup(lastApi, pct);

    summaryEl.innerHTML = `
      <div>Qty: <b>${lastApi.qty}</b></div>
      <div>Base unit: <b>${money(lastApi.baseUnit, lastApi.currency)}</b></div>
      <div>Currency: <b>${lastApi.currency}</b></div>
    `;

    totalsEl.innerHTML = `
      <div>API subtotal: <b>${money(lastApi.subtotal, lastApi.currency)}</b></div>
      <div>API total: <b>${money(lastApi.total, lastApi.currency)}</b></div>
      <div>Markup value: <b>${money(extra, lastApi.currency)}</b></div>
      <div>Grand total: <b>${money(grand, lastApi.currency)}</b></div>
      <div>Total / unit: <b>${money(perUnit, lastApi.currency)}</b></div>
      <div>Gross profit margin: <b>${grossMargin.toFixed(2)}%</b></div>
    `;

    linesEl.innerHTML = `
      <h3 style="margin:8px 0;">Lines</h3>
      <table style="border-collapse:collapse; width:100%;">
        <thead>
          <tr>
            <th style="text-align:left; border-bottom:1px solid #ddd;">Label</th>
            <th style="text-align:right; border-bottom:1px solid #ddd;">Qty</th>
            <th style="text-align:right; border-bottom:1px solid #ddd;">Unit</th>
            <th style="text-align:right; border-bottom:1px solid #ddd;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${lastApi.lines.map(l => `
            <tr>
              <td>${l.label}</td>
              <td style="text-align:right;">${l.qty ?? ''}</td>
              <td style="text-align:right;">${l.unit != null ? money(l.unit, lastApi.currency) : ''}</td>
              <td style="text-align:right;">${money(l.total, lastApi.currency)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  };

  markupEl.addEventListener('input', render);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    result.style.display = 'block';
    totalsEl.textContent = 'Loading…';
    linesEl.textContent = '';
    summaryEl.textContent = '';

    // Minimal request; extend with positions/methods/colors later
    const body = {
      productCode: prod.value.trim(),
      qty: Number(qty.value) || 0,
      positions: [] as any[],
    };

    try {
      const r = await fetch('/api/branding/prices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = await r.json();

      // Be forgiving about shape; normalize to ApiCalcResponse
      const api: ApiCalcResponse = {
        ok: r.ok && (data.ok ?? true),
        message: data.message,
        currency: data.currency ?? 'ZAR',
        qty: data.qty ?? body.qty,
        baseUnit: data.baseUnit ?? 0,
        lines: data.lines ?? [],
        subtotal: data.subtotal ?? data.total ?? 0,
        total: data.total ?? data.subtotal ?? 0,
      };

      if (!api.ok) {
        totalsEl.innerHTML = `<span style="color:#b00020">Error: ${api.message || 'Calculation failed'}</span>`;
        return;
      }

      lastApi = api;
      render();
    } catch (err: any) {
      totalsEl.innerHTML = `<span style="color:#b00020">Network error: ${err.message}</span>`;
    }
  });
}
