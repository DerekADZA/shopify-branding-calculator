// routes/branding.js — Amrod integration + catalog + calculator + multi-position quote + sync status
import express from 'express';
import {
  getBrandingPrices,
  buildCatalog,
  calculatePrice,
  syncBrandingPrices,
  getSyncStatus
} from '../services/brandingPrices.js';

const router = express.Router();

/* ------------------------------------------
 * RAW VENDOR LIST (from cache/API)
 * GET /api/branding/vendor?force=1
 * ------------------------------------------ */
router.get('/vendor', async (req, res) => {
  try {
    const force = req.query.force === '1';
    const data = await getBrandingPrices(force);
    res.json({ ok: true, count: data.length, data });
  } catch (err) {
    console.error('Vendor list error:', err);
    res.status(502).json({ ok: false, message: 'Failed to load vendor branding prices' });
  }
});

/* ------------------------------------------
 * COMPACT CATALOG FOR UI
 * GET /api/branding/catalog
 * ------------------------------------------ */
router.get('/catalog', async (_req, res) => {
  try {
    const vendor = await getBrandingPrices();
    const methods = buildCatalog(vendor);
    res.json({ ok: true, methods });
  } catch (err) {
    console.error('Catalog error:', err);
    res.status(502).json({ ok: false, message: 'Failed to build catalog' });
  }
});

/* ------------------------------------------
 * BACKWARD-COMPAT LIST:
 * GET /api/branding/prices?codes=A,B
 *  - returns raw vendor list (or mock if vendor down)
 * ------------------------------------------ */
router.get('/prices', async (req, res) => {
  try {
    const { codes } = req.query;
    let data = [];
    let source = 'amrod';

    try {
      data = await getBrandingPrices();
    } catch (e) {
      console.log('⚠️ Amrod API/cache failed, using mock:', e.message);
      source = 'mock';
      data = [
        { brandingCode: 'EM-CLOTHING', brandingMethod: 'Embroidery',   quantity: '1-99',    setup: 250.0, unit: 12.5, ActionType: 0 },
        { brandingCode: 'STP-A',       brandingMethod: 'Screen Print', quantity: '1-99',    setup: 150.0, unit: 8.5,  ActionType: 0 },
        { brandingCode: 'STP-B',       brandingMethod: 'Screen Print', quantity: '100-499', setup: 100.0, unit: 6.0,  ActionType: 0 },
        { brandingCode: 'STP-C',       brandingMethod: 'Screen Print', quantity: '500+',    setup: 75.0,  unit: 4.5,  ActionType: 0 }
      ];
    }

    if (codes && source !== 'mock') {
      const codeList = codes.split(',').map(c => c.trim());
      data = data.filter(item => codeList.includes(item.brandingCode));
    }

    res.json({
      ok: true,
      count: data.length,
      data,
      source,
      message: source === 'amrod' ? 'Real Amrod data (cached) loaded' : 'Using mock data (Amrod unavailable)'
    });
  } catch (error) {
    console.error('❌ Prices error:', error);
    res.status(500).json({ ok: false, message: 'Failed to fetch branding prices' });
  }
});

/* ------------------------------------------
 * SINGLE-POSITION CALCULATOR
 * POST /api/branding/prices
 * body: { qty, methodCode, colours? }
 * ------------------------------------------ */
router.post('/prices', async (req, res) => {
  try {
    const qty = Number(req.body?.qty ?? 0);
    const methodCode = req.body?.methodCode;
    const colours = req.body?.colours;

    if (!methodCode) return res.status(400).json({ ok: false, message: 'methodCode is required' });
    if (!Number.isFinite(qty) || qty < 1) return res.status(400).json({ ok: false, message: 'qty must be >= 1' });

    const vendor = await getBrandingPrices();
    const result = calculatePrice({ vendor, methodCode, qty, colours });
    if (!result) return res.status(404).json({ ok: false, message: 'No price tier for the given qty/colours' });

    res.json(result);
  } catch (err) {
    console.error('Calculator error:', err);
    res.status(500).json({ ok: false, message: 'Calculation failed' });
  }
});

/* ------------------------------------------
 * REFRESH / SYNC
 * POST /api/branding/prices/refresh?full=1
 *  - full=1 forces a full resync (Get All)
 *  - otherwise applies daily deltas (GetUpdated) and falls back if needed
 * ------------------------------------------ */
router.post('/prices/refresh', async (req, res) => {
  try {
    const forceFull = req.query.full === '1';
    const info = await syncBrandingPrices({ forceFull });
    const status = await getSyncStatus();
    res.json({
      ok: true,
      message: 'Sync complete',
      info,
      status,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ Refresh error:', error);
    res.status(500).json({ ok: false, message: 'Failed to refresh branding prices' });
  }
});

/* ------------------------------------------
 * SYNC STATUS
 * GET /api/branding/sync/status
 * ------------------------------------------ */
router.get('/sync/status', async (_req, res) => {
  try {
    const status = await getSyncStatus();
    res.json({ ok: true, status });
  } catch (e) {
    res.status(500).json({ ok: false, message: 'Failed to read sync status' });
  }
});

/* ------------------------------------------
 * MULTI-POSITION QUOTE
 * POST /api/branding/quote
 * body:
 * {
 *   qty: 600,
 *   currency: "ZAR",
 *   positions: [
 *     { name: "Front", methodCode: "SA", colours: 3 },
 *     { name: "Back",  methodCode: "SA", colours: 1 },
 *     { name: "Clip",  methodCode: "LC" } // colours ignored for -1/-2
 *   ]
 * }
 * ------------------------------------------ */
router.post('/quote', async (req, res) => {
  try {
    const { qty = 1, positions = [], currency = 'ZAR' } = req.body || {};
    if (!Array.isArray(positions) || positions.length === 0) {
      return res.status(400).json({ ok: false, message: 'positions[] is required' });
    }

    const all = await getBrandingPrices(false);

    // Map of method -> brackets
    const byMethod = new Map(
      all.map(m => [m.brandingCode, {
        methodCode: m.brandingCode,
        methodName: m.brandingMethod,
        brackets: (m.data || []).map(d => ({
          min: d.minQuantity,
          max: d.maxQuantity,
          colours: d.numberOfColours, // -2 N/A, -1 any, >=0 exact
          printCode: d.printCode,
          setup: d.setup,
          unit: d.price
        }))
      }])
    );

    const pickTier = (methodCode, q, colours) => {
      const m = byMethod.get(methodCode);
      if (!m) return null;
      const inQty = b => q >= b.min && (b.max === -1 || q <= b.max);
      const colourOK = b => (b.colours < 0) || (typeof colours === 'number' && colours === b.colours);
      return m.brackets.find(b => inQty(b) && colourOK(b)) || null;
    };

    const lines = [];
    const setupSeen = new Set();

    for (const pos of positions) {
      const { name = '', methodCode, colours = null } = pos;
      const m = byMethod.get(methodCode);

      if (!m) {
        lines.push({ type: 'warning', label: `${name || 'Position'} (${methodCode})`, message: 'Unknown branding method' });
        continue;
      }

      const tier = pickTier(methodCode, qty, colours);
      if (!tier) {
        lines.push({ type: 'warning', label: `${name || 'Position'} – ${m.methodName} (${methodCode})`, message: 'No price tier for this qty/colour combination' });
        continue;
      }

      // Branding
      const brandingTotal = +(tier.unit * qty).toFixed(2);
      lines.push({
        type: 'branding',
        label: `${name || 'Position'} – ${m.methodName} (${methodCode})`,
        qty,
        unit: tier.unit,
        total: brandingTotal,
        printCode: tier.printCode,
        colours
      });

      // Setup once per unique printCode
      if (tier.setup > 0 && !setupSeen.has(tier.printCode)) {
        setupSeen.add(tier.printCode);
        lines.push({
          type: 'setup',
          label: `${name || 'Position'} – Setup`,
          total: +tier.setup.toFixed(2),
          printCode: tier.printCode
        });
      }
    }

    const total = lines
      .filter(l => l.type === 'branding' || l.type === 'setup')
      .reduce((sum, l) => sum + (l.total || 0), 0);

    res.json({
      ok: true,
      currency,
      qty,
      lines,
      total: +total.toFixed(2)
    });
  } catch (err) {
    console.error('Quote error:', err);
    res.status(500).json({ ok: false, message: 'Failed to build quote' });
  }
});

export default router;
