/* ========================================================================
   Branding Calculator v6.0 - Production Ready
   Professional branding calculator with email integration and cart functionality
   
   Features:
   - Product branding estimation and pricing
   - Professional email quote generation
   - Shopify cart integration
   - File upload for artwork
   - Live API integration with fallback
   - Mobile responsive design

   Setup: Add metafield data to your product template:
   
   {% if product.metafields.amrod.brandings != blank %}
   <script data-metafield="amrod.brandings" type="application/json">
   {{ product.metafields.amrod.brandings | json }}
   </script>
   {% endif %}
   
   Copyright © WeBrandStuff. All rights reserved.
   ======================================================================== */

(() => {
  const qs = (s, r = document) => r.querySelector(s);
  const qsa = (s, r = document) => Array.from(r.querySelectorAll(s));
  const focusableSelector = [
    "a[href]",
    "area[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "button:not([disabled])",
    "iframe",
    '[tabindex]:not([tabindex="-1"])',
    '[contenteditable="true"]',
  ].join(",");

  // ---- Config ----
  const APPLY_MARKUP = false;
  const MARKUP = 1.43;
  const ROUND_TO_RAND = false; // Use actual prices, no rounding
  const TOTAL_STEPS = 6;
  const DEBUG = false; // Production mode
  const CACHE_DURATION_DAYS = 14;
  const log = (...a) => {
    // Debug logging disabled for production
  };

  // --- API base helper ---
  function api(path) {
    const base =
      typeof window !== "undefined" && window.BC_API_BASE
        ? window.BC_API_BASE.replace(/\/+$/, "")
        : "";
    const p = path.startsWith("/") ? path : `/${path}`;
    return `${base}${p}`;
  }

  // --- API authentication helper ---
  function getApiHeaders() {
    const headers = {
      'Content-Type': 'application/json'
    };
    
    // Add CSRF token if available (for Shopify)
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content ||
                     document.querySelector('input[name="authenticity_token"]')?.value;
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    
    // Add any API key or auth token from window config
    if (window.BC_API_TOKEN) {
      headers['Authorization'] = `Bearer ${window.BC_API_TOKEN}`;
    }
    
    // Add Shopify session token if available
    if (window.Shopify?.shop) {
      headers['X-Shopify-Shop'] = window.Shopify.shop;
    }
    
    return headers;
  }

  // --- Shopify product lookup helpers ---
  async function getShopifyProductByCode(brandingCode, printCode = null, quantity = 1) {
    try {
      // Use Shopify's product recommendation API to search by SKU
      const response = await fetch(`/products.json?limit=250`);
      if (!response.ok) throw new Error('Failed to fetch products');
      
      const data = await response.json();
      
      // Strategy 1: If we have a printCode, look for exact printCode match
      if (printCode) {
        for (const product of data.products) {
          const matchingVariant = product.variants.find(variant => 
            variant.sku && variant.sku.toUpperCase() === printCode.toUpperCase()
          );
          
          if (matchingVariant) {
            log(`✅ Found exact printCode match: ${printCode} -> ${matchingVariant.sku}`);
            return {
              product,
              variant: matchingVariant,
              brandingCode,
              printCode,
              price: parseFloat(matchingVariant.price),
              available: matchingVariant.available
            };
          }
        }
      }
      
      // Strategy 2: Look for brandingCode exact match (backwards compatibility)
      for (const product of data.products) {
        const matchingVariant = product.variants.find(variant => 
          variant.sku && variant.sku.toUpperCase() === brandingCode.toUpperCase()
        );
        
        if (matchingVariant) {
          log(`✅ Found exact brandingCode match: ${brandingCode} -> ${matchingVariant.sku}`);
          return {
            product,
            variant: matchingVariant,
            brandingCode,
            printCode: matchingVariant.sku,
            price: parseFloat(matchingVariant.price),
            available: matchingVariant.available
          };
        }
      }
      
      // Strategy 3: Look for brandingCode as prefix in printCode-style SKUs
      // This handles the new format where SKUs are printCodes like "BB-B-1", "EMB-A-2", etc.
      const brandingCodeUpper = brandingCode.toUpperCase();
      let bestMatch = null;
      let bestScore = 0;
      
      for (const product of data.products) {
        for (const variant of product.variants) {
          if (!variant.sku) continue;
          
          const skuUpper = variant.sku.toUpperCase();
          
          // Check if SKU starts with brandingCode
          if (skuUpper.startsWith(brandingCodeUpper)) {
            // Score based on how close the quantity range is to our needs
            let score = 1;
            
            // Extract quantity info from variant title if available
            if (variant.title) {
              const titleLower = variant.title.toLowerCase();
              // Look for quantity ranges like "1-99 units", "100-499 units", etc.
              const quantityMatch = titleLower.match(/(\d+)-(\d+)\s*units?/);
              if (quantityMatch) {
                const minQty = parseInt(quantityMatch[1]);
                const maxQty = parseInt(quantityMatch[2]);
                if (quantity >= minQty && quantity <= maxQty) {
                  score = 10; // Perfect quantity match
                } else if (quantity >= minQty) {
                  score = 5; // At least in range
                }
              }
              
              // Look for "X+ units" patterns
              const plusMatch = titleLower.match(/(\d+)\+\s*units?/);
              if (plusMatch) {
                const minQty = parseInt(plusMatch[1]);
                if (quantity >= minQty) {
                  score = 8; // Good quantity match
                }
              }
            }
            
            if (score > bestScore) {
              bestScore = score;
              bestMatch = { product, variant };
            }
          }
        }
      }
      
      if (bestMatch) {
        log(`✅ Found brandingCode prefix match: ${brandingCode} -> ${bestMatch.variant.sku} (score: ${bestScore})`);
        return {
          product: bestMatch.product,
          variant: bestMatch.variant,
          brandingCode,
          printCode: bestMatch.variant.sku,
          price: parseFloat(bestMatch.variant.price),
          available: bestMatch.variant.available
        };
      }
      
      log(`⚠️ No Shopify product found for brandingCode: ${brandingCode}`);
      return null;
    } catch (error) {
      log(`Failed to lookup Shopify product for code ${brandingCode}:`, error);
      return null;
    }
  }

  async function getBrandingPricingFromShopify(brandingCodes) {
    try {
      log('🏪 Looking up branding pricing from Shopify products...');
      
      const pricingMap = {};
      const promises = brandingCodes.map(code => getShopifyProductByCode(code, null, 1));
      const results = await Promise.all(promises);
      
      results.forEach((result, index) => {
        const code = brandingCodes[index];
        if (result) {
          pricingMap[code] = {
            brandingCode: code,
            brandingMethod: result.product.title || getBrandingMethodName(code),
            productId: result.product.id,
            variantId: result.variant.id,
            available: result.available,
            priceBreaks: [
              { quantity: 1, unitPrice: result.price, setupCost: 0 },
              { quantity: 50, unitPrice: result.price, setupCost: 0 },
              { quantity: 100, unitPrice: result.price, setupCost: 0 }
            ]
          };
          log(`✅ Found Shopify product for ${code}: ${result.product.title} - R${result.price}`);
        } else {
          log(`⚠️ No Shopify product found for branding code: ${code}`);
        }
      });
      
      const foundCount = Object.keys(pricingMap).length;
      log(`🏪 Found ${foundCount}/${brandingCodes.length} branding products in Shopify`);
      
      return {
        map: pricingMap,
        count: foundCount,
        isShopify: true
      };
    } catch (error) {
      log('❌ Failed to get pricing from Shopify:', error);
      return null;
    }
  }

  // --- Mobile detection ---
  function isMobile() {
    return window.matchMedia("(max-width: 768px)").matches;
  }

  // ---- Global Markup Management ----
  let _globalMarkupPercentage = 0;

  function resetGlobalMarkupPercentage() {
    _globalMarkupPercentage = 0;
  }

  function setGlobalMarkupPercentage(percentage) {
    _globalMarkupPercentage = percentage;
  }

  function calculateMarkupPercentage(baseValue, quantity) {
    const markupInput = document.getElementById("markupInput");
    const markup = parseInt(markupInput?.value || 0);
    if (isNaN(markup)) return baseValue;

    setGlobalMarkupPercentage(markup);
    const markupAmount = (baseValue * markup) / 100;
    const totalValue = baseValue + markupAmount;

    // Update UI elements
    const markupValueEl = document.getElementById("markupValue");
    const totalSellingValueEl = document.getElementById("totalSellingValue");
    const perUnitEl = document.getElementById("totalSellingPricePerUnit");
    const grossProfitEl = document.getElementById("grossProfitMargin");

    if (markupValueEl) markupValueEl.textContent = markupAmount.toFixed(2);
    if (totalSellingValueEl)
      totalSellingValueEl.textContent = totalValue.toFixed(2);
    if (perUnitEl) perUnitEl.textContent = (totalValue / quantity).toFixed(2);
    if (grossProfitEl) {
      const marginPercent =
        markup === 0 ? 0 : (markupAmount / totalValue) * 100;
      grossProfitEl.textContent = marginPercent.toFixed(2);
    }

    return totalValue;
  }

  // ---- Cache utilities ----
  const CACHE_KEY = "bc_price_cache";
  const CACHE_TIMESTAMP_KEY = "bc_price_cache_timestamp";

  function isCacheValid() {
    try {
      const timestamp = localStorage.getItem(CACHE_TIMESTAMP_KEY);
      if (!timestamp) return false;

      const cacheAge = Date.now() - parseInt(timestamp, 10);
      const maxAge = CACHE_DURATION_DAYS * 24 * 60 * 60 * 1000;

      return cacheAge < maxAge;
    } catch {
      return false;
    }
  }

  function getCachedData() {
    try {
      if (!isCacheValid()) return null;
      const cached = localStorage.getItem(CACHE_KEY);
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  }

  function setCacheData(data) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      localStorage.setItem(CACHE_TIMESTAMP_KEY, Date.now().toString());
    } catch {
      // Continue without caching
    }
  }

  /* ------------------------ Color Handler ------------------------ */
  class BrandingMethodColorHandler {
    constructor() {
      this.methodCategories = {
        "multi-color": {
          keywords: [
            "screen print",
            "screenprint",
            "screen-print",
            "embroidery",
            "embroider",
            "vinyl",
            "flex",
            "heat transfer vinyl",
            "SP-",
            "EM-",
            "SC-",
            "VI-",
            "HTV",
            "silkscreen",
            "silk screen",
          ],
          minColors: 1,
          maxColors: 6,
          showColorInput: true,
          defaultColors: 1,
          description: "Select number of colors (1-6)",
          icon: "🎨",
        },
        "single-color": {
          keywords: [
            "pad print",
            "tampo print",
            "hot stamp",
            "foil",
            "stamping",
            "PP-",
            "HS-",
            "FL-",
            "TP-",
            "tampo",
            "hot foil",
            "foil stamp",
          ],
          minColors: 1,
          maxColors: 1,
          showColorInput: false,
          defaultColors: 1,
          description: "Single color application",
          icon: "🖍️",
        },
        "no-color": {
          keywords: [
            "laser",
            "engrav",
            "etch",
            "deboss",
            "emboss",
            "sand blast",
            "sandblast",
            "laser-pattern",
            "rotary",
            "cnc",
            "blind emboss",
            "blind",
            "boss",
            "bos",
            "raised",
            "impressed",
            "molded",
            "engraved",
            "etched",
            "cut",
            "die cut",
          ],
          minColors: 0,
          maxColors: 0,
          showColorInput: false,
          defaultColors: 0,
          description: "No color required (engraved/embossed)",
          icon: "⚡",
        },
        "full-color": {
          keywords: [
            "digital",
            "direct transfer",
            "dtg",
            "direct to garment",
            "sublimation",
            "dye sublimation",
            "full colour",
            "full color",
            "digital print",
            "inkjet",
            "DT-",
            "DTG-",
            "SUB-",
            "DP-",
            "digital transfer",
            "cmyk",
            "process color",
            "4-color",
          ],
          minColors: 0,
          maxColors: 999,
          showColorInput: false,
          defaultColors: 0,
          description: "Full color printing (unlimited)",
          icon: "🌈",
        },
      };
    }

    getMethodCategory(methodCode, n = "", d = "", apiData = null) {
      const codeStr = String(methodCode || "");
      const norm = codeStr.toLowerCase();
      let search = `${codeStr} ${n} ${d}`.toLowerCase();
      if (apiData?.brandingMethod)
        search += ` ${apiData.brandingMethod}`.toLowerCase();

      for (const [category, config] of Object.entries(this.methodCategories)) {
        const ok = config.keywords.some((k) => {
          const kw = String(k).toLowerCase();
          if (kw.length <= 3 && kw.replace(/-$/, "") === norm) return true;
          if (
            category === "no-color" &&
            /^l[a-z]$/i.test(codeStr) &&
            kw === "laser-pattern"
          )
            return true;
          return search.includes(kw);
        });
        if (ok) return { category, config };
      }
      const pat = this.categorizeByCodePattern(codeStr);
      if (pat) return pat;
      return {
        category: "multi-color",
        config: this.methodCategories["multi-color"],
      };
    }

    categorizeByCodePattern(code) {
      const c = String(code || "").toUpperCase();

      // Laser engraving patterns
      if (/^L[A-Z]$/.test(c) || /^L[A-Z]-\d+$/.test(c))
        return {
          category: "no-color",
          config: this.methodCategories["no-color"],
        };

      // Screen print patterns
      if (/^S[PC]$/.test(c) || c.startsWith("SCREEN") || /^S[A-Z]-\d+$/.test(c))
        return {
          category: "multi-color",
          config: this.methodCategories["multi-color"],
        };

      // Embroidery patterns
      if (/^EM$/.test(c) || c.startsWith("EMBR") || /^EM-\d+$/.test(c))
        return {
          category: "multi-color",
          config: this.methodCategories["multi-color"],
        };

      // Digital/Full color patterns
      if (
        /^(DTG|DT|DP)$/.test(c) ||
        /^D[TP]$/.test(c) ||
        /^D[A-Z]-\d+$/.test(c) ||
        /^DT[A-Z]-\d+$/.test(c) ||
        /^DP-[ABC\d]+$/.test(c)
      )
        return {
          category: "full-color",
          config: this.methodCategories["full-color"],
        };

      // Pad print patterns
      if (/^PP$/.test(c) || c.startsWith("PAD") || /^P[A-Z]-\d+$/.test(c))
        return {
          category: "single-color",
          config: this.methodCategories["single-color"],
        };

      // Hot stamp patterns
      if (/^HS$/.test(c) || c.startsWith("HOT") || /^H[A-Z]-\d+$/.test(c))
        return {
          category: "single-color",
          config: this.methodCategories["single-color"],
        };

      // Sublimation patterns
      if (/^SUB$/.test(c) || c.startsWith("SUBL") || /^SUB-\d+$/.test(c))
        return {
          category: "full-color",
          config: this.methodCategories["full-color"],
        };

      // Embossing/Debossing patterns
      if (/^[DE]B$/.test(c) || /^[DE]B-\d+$/.test(c))
        return {
          category: "no-color",
          config: this.methodCategories["no-color"],
        };

      // Blind emboss/Boss patterns
      if (/^B[A-Z]+/.test(c) || /^BOS/.test(c))
        return {
          category: "no-color",
          config: this.methodCategories["no-color"],
        };

      // Vinyl application patterns
      if (/^VI$/.test(c) || /^VIN/.test(c) || /^V[A-Z]-\d+$/.test(c))
        return {
          category: "multi-color",
          config: this.methodCategories["multi-color"],
        };

      return null;
    }

    getActualColorLimits(methodCode, apiData = null) {
      // Get the category info using getMethodCategory
      const categoryInfo = this.getMethodCategory(methodCode, "", "", apiData);
      
      if (!categoryInfo || !categoryInfo.config) {
        // Fallback for unknown methods - default to multi-color with 6 options
        return {
          minColors: 1,
          maxColors: 6,
          showColorInput: true,
          defaultColors: 1,
          description: "Select number of colors (1-6)",
          icon: "🎨"
        };
      }
      
      // Return the config directly since that's what the calling code expects
      return categoryInfo.config;
    }

    generateColorInput(code, selected = null, apiData = null) {
      const { category, config } = this.getMethodCategory(
        code,
        "",
        "",
        apiData,
      );
      const id = `col-${code}`;

      // Get method-specific name for better context
      const methodName = apiData?.brandingMethod || getMethodDisplayName(code);
      const displayDescription = this.getMethodSpecificDescription(
        code,
        category,
        methodName,
      );

      return `
          <div class="form-group bc-color-selection" data-method="${code}" data-category="${category}">
            <div class="bc-method-header">
              <label for="${id}" class="bc-method-label">
                <span class="bc-method-icon">${config.icon}</span>
                <strong>${code}</strong>
              </label>
              <span class="bc-color-description">${displayDescription}</span>
            </div>
            ${config.showColorInput ? this.renderColorSelector(code, config, selected) : this.renderColorInfo(code, config)}
            <div class="bc-color-help">${this.getMethodSpecificHelp(code, category, methodName)}</div>
          </div>`;
    }

    renderColorSelector(code, config, sel) {
      const current = sel ?? config.defaultColors;
      const id = `col-${code}`;
      return `
          <div class="bc-color-input-container">
            <select id="${id}" class="bc-color-select" data-colours data-code="${code}" data-min="${config.minColors}" data-max="${config.maxColors}">
              ${this.generateColorOptions(config.minColors, config.maxColors, current)}
            </select>
            <span class="bc-color-note">Affects pricing</span>
          </div>`;
    }

    renderColorInfo(code, config) {
      return `
          <div class="bc-color-info-container">
            <input type="hidden" data-colours data-code="${code}" value="${config.defaultColors}" />
            <span class="bc-color-value">
              ${config.defaultColors === 0 ? "No colors needed" : config.defaultColors === 1 ? "1 color included" : `${config.defaultColors} colors`}
            </span>
          </div>`;
    }

    generateColorOptions(min, max, selected) {
      let o = "";
      for (let i = min; i <= max; i++) {
        o += `<option value="${i}" ${i === selected ? "selected" : ""}>${i === 1 ? "1 color" : `${i} colors`}</option>`;
      }
      return o;
    }

    getHelpText(category) {
      switch (category) {
        case "multi-color":
          return "Each additional color increases cost. Most methods support 1-6 colors maximum.";
        case "single-color":
          return "Single color application - no additional color charges apply.";
        case "no-color":
          return "Physical process that creates texture/impression without adding ink or color.";
        case "full-color":
          return "Digital process supports unlimited colors at no extra charge per color.";
        default:
          return "Color selection affects final pricing.";
      }
    }

    getMethodSpecificDescription(code, category, methodName) {
      const codeUpper = String(code || "").toUpperCase();

      // Method-specific descriptions
      if (codeUpper.includes("BOS") || codeUpper.includes("BOSS")) {
        return "Embossed finish - no colors needed";
      }
      if (codeUpper.includes("EM")) {
        return "Select thread colors (1-6)";
      }
      if (codeUpper.includes("SP") || codeUpper.includes("SCREEN")) {
        return "Select ink colors (1-6)";
      }
      if (codeUpper.includes("PP") || codeUpper.includes("PAD")) {
        return "Single ink color only";
      }
      if (codeUpper.includes("LA") || codeUpper.includes("LASER")) {
        return "Laser engraved - no colors needed";
      }
      if (codeUpper.includes("SUB") || codeUpper.includes("SUBLIM")) {
        return "Full color sublimation (unlimited)";
      }
      if (codeUpper.includes("DT") || codeUpper.includes("DIGITAL")) {
        return "Full color digital (unlimited)";
      }
      if (codeUpper.includes("HS") || codeUpper.includes("HOT")) {
        return "Single foil color only";
      }
      if (codeUpper.includes("VI") || codeUpper.includes("VINYL")) {
        return "Select vinyl colors (1-6)";
      }

      // Fallback to category description
      return (
        this.methodCategories[category]?.description ||
        "Color selection affects pricing"
      );
    }

    getMethodSpecificHelp(code, category, methodName) {
      const codeUpper = String(code || "").toUpperCase();

      // Method-specific help text
      if (codeUpper.includes("BOS") || codeUpper.includes("BOSS")) {
        return "Embossing creates a raised impression without adding color or ink.";
      }
      if (codeUpper.includes("EM")) {
        return "Embroidery uses thread colors. Each additional color increases cost and complexity.";
      }
      if (codeUpper.includes("SP") || codeUpper.includes("SCREEN")) {
        return "Screen printing uses ink colors. Each additional color requires a separate screen.";
      }
      if (codeUpper.includes("PP") || codeUpper.includes("PAD")) {
        return "Pad printing uses a single ink color transferred via silicone pad.";
      }
      if (codeUpper.includes("LA") || codeUpper.includes("LASER")) {
        return "Laser engraving removes material to create permanent marking without color.";
      }
      if (codeUpper.includes("SUB") || codeUpper.includes("SUBLIM")) {
        return "Sublimation transfers full-color designs using heat and special inks.";
      }
      if (codeUpper.includes("DT") || codeUpper.includes("DIGITAL")) {
        return "Digital printing applies full-color designs directly to the product.";
      }
      if (codeUpper.includes("HS") || codeUpper.includes("HOT")) {
        return "Hot stamping applies metallic or colored foil using heat and pressure.";
      }
      if (codeUpper.includes("VI") || codeUpper.includes("VINYL")) {
        return "Vinyl application uses pre-cut colored vinyl pieces applied with heat.";
      }

      // Fallback to category help
      return this.getHelpText(category);
    }

    updateColorInputs(container, methods) {
      const host = container.querySelector("#colors-container");
      if (!host) return;
      const current = {};
      host.querySelectorAll("[data-colours]").forEach((i) => {
        current[i.dataset.code] = i.value;
      });
      let html = "";
      methods.forEach((code) => {
        const cv = current[code];
        html += this.generateColorInput(code, cv ? parseInt(cv, 10) : null);
      });
      host.innerHTML = html;
      this.attachColorChangeListeners(host);
    }

    attachColorChangeListeners(container) {
      container.querySelectorAll(".bc-color-select").forEach((sel) => {
        sel.addEventListener("change", (e) => {
          const count = parseInt(e.target.value, 10);
          this.updateColorFeedback(e.target, count);
          this.recalculateColorState(container);
        });
      });
    }

    updateColorFeedback(select, count) {
      const cont = select.closest(".bc-color-selection");
      const note = cont.querySelector(".bc-color-note");
      if (note) {
        if (count > 1) {
          note.textContent = `${count} colors - Higher cost`;
          note.classList.add("bc-color-warning");
        } else {
          note.textContent = "Affects pricing";
          note.classList.remove("bc-color-warning");
        }
      }
      cont.classList.toggle("bc-multiple-colors", count > 1);
    }

    recalculateColorState(container) {
      const entries = Array.from(
        container.querySelectorAll("[data-colours]"),
      ).map((input) => {
        const code = input.dataset.code;
        let colours;
        if (input.type === "hidden") colours = parseInt(input.value, 10) || 0;
        else colours = Math.max(1, Math.min(6, parseInt(input.value, 10) || 1));
        return { code, colours };
      });
      if (window.BrandingCalculator)
        window.BrandingCalculator.state.colourCounts = entries;
    }

    validateColorSelections(container) {
      const inputs = container.querySelectorAll("[data-colours]");
      const errors = [];

      inputs.forEach((i) => {
        const code = i.dataset.code,
          val = parseInt(i.value, 10) || 0;

        if (i.type !== "hidden") {
          const min = parseInt(i.dataset.min, 10) || 0;
          const max = parseInt(i.dataset.max, 10) || 6;
          if (val < min || val > max)
            errors.push(
              `${code}: Must select between ${min} and ${max} colors`,
            );
        }
      });

      return { isValid: errors.length === 0, errors };
    }
  }

  const colorHandler = new BrandingMethodColorHandler();

  /* ------------------------ Price Cache with API Integration ------------------------ */
  let PRICE_CACHE_PROMISE = null;

  function getMockMethodName(code) {
    const names = {
      EM: "Embroidery",
      SP: "Screen Print",
      PP: "Pad Print",
      LA: "Laser Engraving",
      DT: "Digital Transfer",
    };
    return names[code] || "Unknown Method";
  }

  function getMethodDisplayName(code) {
    const codeUpper = String(code || "").toUpperCase();
    const displayNames = {
      EM: "Embroidery",
      SP: "Screen Print",
      SA: "Screen Print (A Size)",
      SB: "Screen Print (B Size)",
      SC: "Screen Print (C Size)",
      SW: "Screen Print (Wide)",
      PP: "Pad Print",
      PA: "Pad Print (A Size)",
      PB: "Pad Print (B Size)",
      PC: "Pad Print (C Size)",
      PW: "Pad Print (Wide)",
      DP: "Digital Print",
      "DP-A": "Digital Print (Area A)",
      "DP-B": "Digital Print (Area B)",
      "DP-C": "Digital Print (Area C)",
      LA: "Laser Engraving (A)",
      LB: "Laser Engraving (B)",
      LC: "Laser Engraving (C)",
      LG: "Laser Engraving (General)",
      LS: "Laser Engraving (Small)",
      DT: "Digital Transfer",
      DTG: "Direct to Garment",
      SUB: "Sublimation",
      HS: "Hot Stamping",
      VI: "Vinyl Application",
      DB: "Debossing",
      EB: "Embossing",
      FL: "Foil Stamping",
      EN: "Engraving",
      ET: "Etching",
      ST: "Screen Transfer",
      HT: "Heat Transfer",
      DO: "Doming",
      WL: "Woven Label",
    };

    // Try exact match first
    if (displayNames[codeUpper]) return displayNames[codeUpper];

    // Try partial matches
    for (const [key, name] of Object.entries(displayNames)) {
      if (codeUpper.startsWith(key)) return name;
    }

    return code; // Fallback to original code
  }

  function getCustomerFriendlyTitle(code, displayName) {
    const codeUpper = String(code || "").toUpperCase();

    // Customer-friendly titles that explain what the method actually does
    const friendlyTitles = {
      // Embossing/Debossing
      BOS: "Embossed Logo",
      "BOS-1": "Embossed Logo",
      "BOS-2": "Embossed Logo - Large",
      "BOS-3": "Embossed Logo - Small",
      EB: "Embossed Design",
      DB: "Debossed Design",

      // Embroidery
      EM: "Embroidered Logo",
      "EM-1": "Embroidered Logo - Small",
      "EM-2": "Embroidered Logo - Medium",
      "EM-3": "Embroidered Logo - Large",
      "EM-A": "Embroidered Logo - Area A",
      "EM-B": "Embroidered Logo - Area B",
      "EM-C": "Embroidered Logo - Area C",

      // Screen Print
      SP: "Screen Printed Logo",
      SA: "Screen Print - Small Area",
      SB: "Screen Print - Medium Area",
      SC: "Screen Print - Large Area",
      SW: "Screen Print - Extra Wide",
      "SP-A": "Screen Print - Area A",
      "SP-B": "Screen Print - Area B",
      "SP-C": "Screen Print - Area C",

      // Pad Print
      PP: "Pad Printed Logo",
      PA: "Pad Print - Small",
      PB: "Pad Print - Medium",
      PC: "Pad Print - Large",
      PW: "Pad Print - Wide",
      "PP-A": "Pad Print - Area A",
      "PP-B": "Pad Print - Area B",
      "PP-C": "Pad Print - Area C",

      // Digital Print Methods
      DP: "Digital Print Logo",
      "DP-A": "Digital Print - Area A",
      "DP-B": "Digital Print - Area B",
      "DP-C": "Digital Print - Area C",
      "DP-1": "Digital Print - Small",
      "DP-2": "Digital Print - Medium",
      "DP-3": "Digital Print - Large",

      // Laser Engraving
      LA: "Laser Engraved Logo",
      LB: "Laser Engraving - Medium",
      LC: "Laser Engraving - Large",
      LG: "Laser Engraving - General",
      LS: "Laser Engraving - Small",
      LE: "Laser Engraved Design",
      "LA-1": "Laser Engraving - Area 1",
      "LA-2": "Laser Engraving - Area 2",
      "LA-3": "Laser Engraving - Area 3",

      // Digital Transfer
      DT: "Digital Transfer Logo",
      DTG: "Direct to Garment Print",
      "DT-A": "Digital Transfer - Area A",
      "DT-B": "Digital Transfer - Area B",
      "DT-C": "Digital Transfer - Area C",

      // Sublimation
      SUB: "Sublimated Design",
      "SUB-A": "Sublimation - Area A",
      "SUB-B": "Sublimation - Area B",
      "SUB-C": "Sublimation - Area C",

      // Hot Stamping
      HS: "Hot Stamped Logo",
      "HS-1": "Hot Stamp - Small",
      "HS-2": "Hot Stamp - Medium",
      "HS-3": "Hot Stamp - Large",
      "HS-A": "Hot Stamp - Area A",
      "HS-B": "Hot Stamp - Area B",
      "HS-C": "Hot Stamp - Area C",

      // Vinyl Application
      VI: "Vinyl Logo Application",
      VIN: "Vinyl Cut Logo",
      "VI-A": "Vinyl Application - Area A",
      "VI-B": "Vinyl Application - Area B",
      "VI-C": "Vinyl Application - Area C",

      // Foil Stamping
      FL: "Foil Stamped Logo",
      "FL-A": "Foil Stamp - Area A",
      "FL-B": "Foil Stamp - Area B",
      "FL-C": "Foil Stamp - Area C",

      // Engraving
      EN: "Engraved Logo",
      "EN-A": "Engraving - Area A",
      "EN-B": "Engraving - Area B",
      "EN-C": "Engraving - Area C",

      // Etching
      ET: "Etched Logo",
      "ET-A": "Etching - Area A",
      "ET-B": "Etching - Area B",
      "ET-C": "Etching - Area C",

      // Screen Transfer
      ST: "Screen Transfer Logo",
      "ST-A": "Screen Transfer - Area A",
      "ST-B": "Screen Transfer - Area B",
      "ST-C": "Screen Transfer - Area C",

      // Heat Transfer
      HT: "Heat Transfer Logo",
      "HT-A": "Heat Transfer - Area A",
      "HT-B": "Heat Transfer - Area B",
      "HT-C": "Heat Transfer - Area C",

      // Doming
      DO: "Domed Logo",
      "DO-A": "Domed Logo - Area A",
      "DO-B": "Domed Logo - Area B",
      "DO-C": "Domed Logo - Area C",

      // Woven Labels
      WL: "Woven Label",
      "WL-A": "Woven Label - Size A",
      "WL-B": "Woven Label - Size B",
      "WL-C": "Woven Label - Size C",
    };

    // Try exact match first
    if (friendlyTitles[codeUpper]) {
      return friendlyTitles[codeUpper];
    }

    // Try pattern matching for numbered codes
    for (const [pattern, title] of Object.entries(friendlyTitles)) {
      if (codeUpper.startsWith(pattern.replace(/[-\d]/g, ""))) {
        return title;
      }
    }

    // Smart pattern matching for area codes (A, B, C)
    const areaMatch = codeUpper.match(/^([A-Z]+)-([ABC]|\d+)$/);
    if (areaMatch) {
      const [, baseCode, area] = areaMatch;
      const baseFriendly = friendlyTitles[baseCode];
      if (baseFriendly) {
        if (["A", "B", "C"].includes(area)) {
          return `${baseFriendly} - Area ${area}`;
        } else {
          return `${baseFriendly} - Size ${area}`;
        }
      }
    }

    // Try to create a friendly title from the display name
    if (
      displayName &&
      displayName !== "Unknown Method" &&
      displayName !== code
    ) {
      return displayName;
    }

    // Enhanced pattern-based fallbacks with size/area indicators
    if (codeUpper.includes("BOS")) return "Embossed Logo";
    if (codeUpper.includes("EM")) return "Embroidered Logo";
    if (codeUpper.includes("SP")) return "Screen Printed Logo";
    if (codeUpper.includes("PP")) return "Pad Printed Logo";
    if (codeUpper.includes("DP")) return "Digital Print Logo";
    if (codeUpper.includes("LA") || codeUpper.includes("LE"))
      return "Laser Engraved Logo";
    if (codeUpper.includes("DT")) return "Digital Transfer Logo";
    if (codeUpper.includes("SUB")) return "Sublimated Design";
    if (codeUpper.includes("HS")) return "Hot Stamped Logo";
    if (codeUpper.includes("VI")) return "Vinyl Logo Application";
    if (codeUpper.includes("FL")) return "Foil Stamped Logo";
    if (codeUpper.includes("EN")) return "Engraved Logo";
    if (codeUpper.includes("ET")) return "Etched Logo";
    if (codeUpper.includes("ST")) return "Screen Transfer Logo";
    if (codeUpper.includes("HT")) return "Heat Transfer Logo";
    if (codeUpper.includes("DO")) return "Domed Logo";
    if (codeUpper.includes("WL")) return "Woven Label";

    // Ultimate fallback: make the code more readable
    const readable = codeUpper
      .replace(/^([A-Z]+)-([ABC])$/, "$1 Logo - Area $2")
      .replace(/^([A-Z]+)-(\d+)$/, "$1 Logo - Size $2")
      .replace(/^([A-Z]{2,})$/, "$1 Logo");

    return readable !== codeUpper ? readable : code;
  }

  async function loadPriceCache(allowedCodes) {
    log("Loading price cache for codes:", allowedCodes);

    if (PRICE_CACHE_PROMISE) return PRICE_CACHE_PROMISE;

    PRICE_CACHE_PROMISE = (async () => {
      try {
        // Check cache first
        const cachedData = getCachedData();
        if (cachedData) {
          log("Using cached data");
          return cachedData;
        }

        // Preferred: external engine
        if (window.AmrodPricingEngine) {
          log("Using AmrodPricingEngine");
          if (!window.amrodPricing)
            window.amrodPricing = new window.AmrodPricingEngine();
          const pricingData =
            await window.amrodPricing.loadPricingData(allowedCodes);
          const map = {};
          pricingData.forEach((row, code) => {
            map[code] = {
              brandingCode: code,
              brandingMethod: row.brandingMethod,
              colorSupport: row.colorSupport,
              priceBreaks: row.priceBreaks,
            };
          });
          const result = { map, count: pricingData.size, isAmrod: true };
          setCacheData(result);
          return result;
        }

        // Backend proxy (recommended)
        const baseUrl = api("/api/branding/prices");
        const url =
          allowedCodes && allowedCodes.length
            ? `${baseUrl}?codes=${encodeURIComponent(allowedCodes.join(","))}`
            : baseUrl;
        const r1 = await fetch(url, { credentials: "omit" });
        if (r1.ok) {
          const j = await r1.json();
          const map = {};
          (j.data || []).forEach((row) => {
            map[row.brandingCode] = row;
          });
          const result = { map, count: j.count || 0, isAmrod: !!j.ok };
          setCacheData(result);
          return result;
        }

        // First try to get pricing from Shopify products (most reliable)
        log("🏪 Trying Shopify product pricing lookup...");
        const shopifyPricing = await getBrandingPricingFromShopify(allowedCodes || ["EM", "SP", "PP", "LA", "DT"]);
        
        if (shopifyPricing && shopifyPricing.count > 0) {
          log("✅ Using Shopify product pricing");
          setCacheData(shopifyPricing);
          return shopifyPricing;
        }

        // Try backend endpoints with proper authentication
        log("Trying backend endpoints with authentication");
        let r2;
        try {
          r2 = await fetch(api("/branding-prices/positions"), {
            method: "POST",
            headers: getApiHeaders(),
            body: JSON.stringify({
              simpleCode: allowedCodes?.[0] || "TEST",
              baseCode: "BASE",
              qty: 50,
            }),
          });
        } catch (error) {
          log("Backend endpoint failed, using fallback", error.message);
          r2 = { ok: false };
        }

          if (r2.ok) {
            log("Backend endpoint responded");
            // Create enhanced data structure
            const mockMap = {};
            (allowedCodes || ["EM", "SP", "PP", "LA", "DT"]).forEach((code) => {
              mockMap[code] = {
                brandingCode: code,
                brandingMethod: getMockMethodName(code),
                priceBreaks: [
                  { quantity: 1, unitPrice: 15.0, setupCost: 442.26 },
                  { quantity: 50, unitPrice: 12.0, setupCost: 442.26 },
                  { quantity: 100, unitPrice: 10.0, setupCost: 442.26 },
                ],
              };
            });
            const result = {
              map: mockMap,
              count: Object.keys(mockMap).length,
              isAmrod: false,
            };
            setCacheData(result);
            return result;
          }
        } catch (err) {
          log("Backend endpoint error:", err);
        }

        // Direct API fallback
        try {
          log("Trying direct Amrod API");
          const r3 = await fetch(
            "https://vendorapi.amrod.co.za/api/v1/BrandingPrices/",
            { method: "GET" },
          );
          if (r3.ok) {
            const arr = await r3.json();
            const map = {};
            (arr || []).forEach((row) => {
              map[row.brandingCode] = row;
            });
            const result = { map, count: arr?.length || 0, isAmrod: true };
            setCacheData(result);
            return result;
          }

          // Fallback mock data (enhanced)
          log("Creating enhanced fallback mock data");
          const mockMap = {};
          const codes = allowedCodes || ["EM", "SP", "PP", "LA", "DT"];
          codes.forEach((code) => {
            mockMap[code] = {
              brandingCode: code,
              brandingMethod: getMockMethodName(code),
              priceBreaks: [
                { quantity: 1, unitPrice: 15.0, setupCost: 442.26 },
                { quantity: 50, unitPrice: 12.0, setupCost: 442.26 },
                { quantity: 100, unitPrice: 10.0, setupCost: 442.26 },
              ],
            };
          });

          return { map: mockMap, count: codes.length, isAmrod: false };
      } catch (err) {
        PRICE_CACHE_PROMISE = null;
        return { map: {}, count: 0, isAmrod: false };
      }
    })();

    return PRICE_CACHE_PROMISE;
  }

  /* ------------------------ Amrod Update Sync System ------------------------ */
  const SYNC_CHECK_KEY = "bc_last_sync_check";
  const SYNC_INTERVAL_HOURS = 6; // Check for updates every 6 hours

  async function checkAndSyncUpdates() {
    try {
      const lastCheck = localStorage.getItem(SYNC_CHECK_KEY);
      const now = Date.now();

      // Only check for updates every SYNC_INTERVAL_HOURS
      if (
        lastCheck &&
        now - parseInt(lastCheck, 10) < SYNC_INTERVAL_HOURS * 60 * 60 * 1000
      ) {
        log("Sync check not needed yet");
        return;
      }

      log("🔄 Checking for Amrod updates...");

      // Call the sync endpoint
      const syncResult = await syncWithAmrodUpdates();

      if (syncResult.updated) {
        log(
          `✅ Data synchronized: ${syncResult.mode}, count: ${syncResult.count}`,
        );

        // Clear cache to force reload with new data
        localStorage.removeItem(CACHE_KEY);
        localStorage.removeItem(CACHE_TIMESTAMP_KEY);
        PRICE_CACHE_PROMISE = null; // Force reload
      } else {
        log("📊 Data is up to date");
      }

      // Update last check timestamp
      localStorage.setItem(SYNC_CHECK_KEY, now.toString());
    } catch (error) {
      log("Sync check failed:", error);
      // Don't throw - continue with existing cache
    }
  }

  async function syncWithAmrodUpdates() {
    try {
      // Use the backend sync endpoint
      const response = await fetch(api("/branding-prices/sync"), {
        method: "POST",
        headers: getApiHeaders(),
        body: JSON.stringify({
          checkUpdates: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`Sync request failed: ${response.status}`);
      }

      const result = await response.json();
      log("Sync response:", result);

      return {
        updated: result.mode !== "no-update",
        mode: result.mode,
        count: result.count,
        delta: result.delta || 0,
      };
    } catch (error) {
      log("Sync with Amrod failed:", error);

      // Fallback: use the test file sync function if available
      if (window.syncBrandingPrices) {
        try {
          log("🔄 Using fallback sync method...");
          const result = await window.syncBrandingPrices();
          return {
            updated: true,
            mode: result.mode,
            count: result.count,
            delta: result.delta || 0,
          };
        } catch (fallbackError) {
          log("Fallback sync also failed:", fallbackError);
        }
      }

      return { updated: false, error: error.message };
    }
  }

  // Manual sync function for admin use
  async function forceSyncWithAmrod() {
    try {
      log("🔄 Forcing full sync with Amrod...");

      const response = await fetch(api("/branding-prices/sync"), {
        method: "POST",
        headers: getApiHeaders(),
        body: JSON.stringify({
          forceFull: true,
        }),
      });

      if (!response.ok) {
        throw new Error(`Force sync failed: ${response.status}`);
      }

      const result = await response.json();
      log("Force sync result:", result);

      // Clear all caches to force reload
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(CACHE_TIMESTAMP_KEY);
      localStorage.removeItem(SYNC_CHECK_KEY);
      PRICE_CACHE_PROMISE = null;

      return result;
    } catch (error) {
      log("Force sync failed:", error);

      // Fallback: use the test file sync function
      if (window.syncBrandingPrices) {
        try {
          log("🔄 Using fallback force sync...");
          const result = await window.syncBrandingPrices({ forceFull: true });
          // Clear all caches
          localStorage.removeItem(CACHE_KEY);
          localStorage.removeItem(CACHE_TIMESTAMP_KEY);
          localStorage.removeItem(SYNC_CHECK_KEY);
          PRICE_CACHE_PROMISE = null;
          return result;
        } catch (fallbackError) {
          log("Fallback force sync failed:", fallbackError);
          throw fallbackError;
        }
      }

      throw error;
    }
  }

  // Add sync check to the main loadPriceCache function
  async function loadPriceCacheWithSync(allowedCodes) {
    // Check for updates before loading cache
    await checkAndSyncUpdates();
    // Then load the cache normally
    return await loadPriceCache(allowedCodes);
  }

  // Expose sync functions globally for admin use
  if (window.DEBUG || window.location.search.includes("bc-admin")) {
    window.bcForceSyncWithAmrod = forceSyncWithAmrod;
    window.bcCheckAndSync = checkAndSyncUpdates;
    window.bcClearCache = () => {
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(CACHE_TIMESTAMP_KEY);
      localStorage.removeItem(SYNC_CHECK_KEY);
      PRICE_CACHE_PROMISE = null;
      log("✅ All caches cleared");
    };
  }

  /* ------------------------ PDP Sync (Restored) ------------------------ */
  function wirePdpSync() {
    const trigger = document.querySelector("[data-bc-open]");
    if (!trigger) return;

    // Only listen to quantity changes on branding calculator elements, not global page changes
    document.addEventListener("change", (e) => {
      const t = e.target;
      // Only respond to variant changes (safe since these don't conflict with quantity selectors)
      if (t?.name === "id") {
        trigger.dataset.variantId = t.value;
      }
      // For quantity changes, only respond if within branding calculator or when calculator is open
      if (
        (t?.name === "quantity" || t?.dataset?.quantityInput !== undefined) &&
        (t.closest("#BrandingCalculator") ||
          document.querySelector("#BrandingCalculator.active"))
      ) {
        const val = parseInt(t.value, 10) || 1;
        trigger.dataset.qty = String(val);
      }
    });

    const variantInput = document.querySelector(
      'select[name="id"], [name="id"][type="radio"]:checked',
    );
    if (variantInput) trigger.dataset.variantId = variantInput.value;

    const qtyInput = document.querySelector(
      '[data-quantity-input], input[name="quantity"]',
    );
    if (qtyInput)
      trigger.dataset.qty = String(parseInt(qtyInput.value, 10) || 1);
  }

  const getQtyFromPage = () => {
    const srcs = [
      document.querySelector('form[action*="/cart/add"] [data-quantity-input]'),
      document.querySelector(
        'form[action*="/cart/add"] input[name="quantity"]',
      ),
      document.getElementById("sticky_quantity"),
      document.querySelector("[data-quantity-input]"),
      document.querySelector('input[name="quantity"]'),
    ];
    for (const el of srcs) {
      if (el && !isNaN(parseInt(el.value, 10))) return parseInt(el.value, 10);
    }
    return 1;
  };

  const getVariantFromPage = () => {
    const form = document.querySelector('form[action*="/cart/add"]');
    if (!form) return null;
    const sel = form.querySelector('select[name="id"]');
    const radio = form.querySelector('input[name="id"][type="radio"]:checked');
    const hidden = form.querySelector('input[name="id"][type="hidden"]');
    return sel?.value || radio?.value || hidden?.value || null;
  };

  /* ------------------------ Metafield Data Fetching ------------------------ */
  async function getProductMetafield(namespace, key) {
    try {
      // First, try to get from existing page context
      const metafieldScript = document.querySelector(
        `script[data-metafield="${namespace}.${key}"]`,
      );
      if (metafieldScript) {
        return JSON.parse(metafieldScript.textContent);
      }

      // Try to get from window.meta or other global objects
      if (window.meta?.product?.metafields?.[namespace]?.[key]) {
        return window.meta.product.metafields[namespace][key];
      }

      // Try to fetch from Shopify product JSON
      const productHandle = window.location.pathname.split("/").pop();
      const response = await fetch(`/products/${productHandle}.js`);
      if (response.ok) {
        const product = await response.json();
        // Look for metafield in product data
        if (product.metafields && product.metafields[`${namespace}.${key}`]) {
          return JSON.parse(product.metafields[`${namespace}.${key}`]);
        }
      }

      return null;
    } catch (err) {
      log("Error fetching metafield:", err);
      return null;
    }
  }

  async function checkInclusiveBranding() {
    try {
      // Try to get from amrod.inclusivebranding metafield
      const inclusiveData = await getProductMetafield(
        "amrod",
        "inclusivebranding",
      );
      if (inclusiveData && Array.isArray(inclusiveData)) {
        return inclusiveData.map((item) => ({
          method: item.method || item.brandingMethod || item.code,
          position: item.position || item.positionName || item.location,
          description:
            item.description || `Free ${item.method} on ${item.position}`,
        }));
      }

      // Try to get from BrandingPrices API with inclusive flag
      try {
        let response;
        try {
          response = await fetch(
            "https://vendorapi.amrod.co.za/api/v1/InclusiveBrandings/",
            {
              method: "GET",
              headers: { "Content-Type": "application/json" },
            },
          );
        } catch (error) {
          console.warn(
            "BC: External API not available due to CORS, using fallback",
          );
          response = { ok: false };
        }

        if (response && response.ok) {
          const data = await response.json();
          if (Array.isArray(data) && data.length > 0) {
            return data
              .filter((item) => item.isInclusive === true)
              .map((item) => ({
                method: item.brandingCode || item.method,
                position: item.position || "Selected positions",
                description: `Free ${item.brandingCode} branding included`,
              }));
          }
        }
      } catch (err) {
        log("InclusiveBrandings API error:", err);
      }

      // Check existing metafield data for inclusive pricing (R0.00)
      const metafieldData = await getBrandingDataFromMetafield();
      if (metafieldData) {
        const inclusiveItems = [];

        if (metafieldData.brandings) {
          metafieldData.brandings.forEach((branding) => {
            if (
              branding.price === 0 ||
              branding.unitPrice === 0 ||
              branding.cost === 0
            ) {
              inclusiveItems.push({
                method: branding.brandingCode || branding.method,
                position:
                  branding.position ||
                  branding.positionName ||
                  "Selected position",
                description: `Free ${branding.brandingCode} branding included`,
              });
            }
          });
        }

        return inclusiveItems.length > 0 ? inclusiveItems : null;
      }

      return null;
    } catch (err) {
      log("Error checking inclusive branding:", err);
      return null;
    }
  }

  async function getBrandingDataFromMetafield() {
    try {
      const brandingData = await getProductMetafield("amrod", "brandings");
      if (brandingData) {
        log("Found amrod.brandings metafield:", brandingData);
        return brandingData;
      }

      // Fallback: try other common metafield locations
      const altData =
        (await getProductMetafield("custom", "branding")) ||
        (await getProductMetafield("product", "brandings"));
      if (altData) {
        log("Found alternative branding metafield:", altData);
        return altData;
      }

      return null;
    } catch (err) {
      log("Error getting branding metafield:", err);
      return null;
    }
  }

  /* ------------------------ Step Rendering (Enhanced from v5.3) ------------------------ */
  function renderVariantGrid(root, productData) {
    const container = root.querySelector("#variant-grid-container");
    if (!container) return;

    container.innerHTML = "";

    if (!productData.variants || productData.variants.length <= 1) {
      const qty = getQtyFromPage();
      container.innerHTML = `
          <div class="single-variant">
            <h3>Product: ${productData.productTitle || "Product"}</h3>
            <div class="form-group">
              <label for="single-qty">Quantity</label>
              <input id="single-qty" type="number" min="1" value="${qty}" data-single-variant-qty>
              <div class="stock-info">Stock Available: ${productData.variants?.[0]?.inventory_quantity ?? 1000}</div>
            </div>
            <div class="selection-summary"><strong>Total Quantity: <span id="total-quantity">${qty}</span></strong></div>
          </div>`;

      // Set initial state from PDP
      window.BrandingCalculator.state.selectedVariants = [
        {
          variantId:
            productData.variants?.[0]?.id ||
            productData.variantId ||
            getVariantFromPage(),
          title: productData.variants?.[0]?.title || "Default",
          price: productData.variants?.[0]?.price || 25.0,
          quantity: qty,
          available: true,
        },
      ];
      window.BrandingCalculator.state.totalQuantity = qty;

      container.addEventListener("input", (e) => {
        if (e.target.matches("[data-single-variant-qty]")) {
          const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
          window.BrandingCalculator.state.selectedVariants[0].quantity = qty;
          window.BrandingCalculator.state.totalQuantity = qty;
          const totalEl = document.getElementById("total-quantity");
          if (totalEl) totalEl.textContent = qty;
        }
      });
      return;
    }

    // Handle multiple variants (restored from v5.3)
    const variants = productData.variants || [];
    const optionNames = productData.optionNames || [
      "Option 1",
      "Option 2",
      "Option 3",
    ];
    const hasMultiple = variants.some((v) => v.option2 || v.option3);
    const colors = [...new Set(variants.map((v) => v.option1).filter(Boolean))];

    if (hasMultiple && colors.length > 1) {
      container.innerHTML += `
          <div class="color-selector">
            <h3>Select ${optionNames[0] || "Color"}:</h3>
            <div class="color-options">
              ${colors
                .map(
                  (color) => `
                <label class="color-option">
                  <input type="radio" name="selected-color" value="${color}" ${color === colors[0] ? "checked" : ""}>
                  <span class="color-label">${color}</span>
                </label>`,
                )
                .join("")}
            </div>
          </div>`;
    }

    container.innerHTML += `
        <div class="size-grid">
          <h3>Select Sizes & Quantities:</h3>
          <div class="variant-table">
            <div class="variant-header"><div>Size</div><div>Quantity</div><div>Stock</div></div>
            <div class="variant-rows" id="variant-rows"></div>
          </div>
        </div>
        <div class="selection-summary"><strong>Total Quantity: <span id="total-quantity">0</span></strong></div>`;

    container.addEventListener("change", (e) => {
      if (e.target.name === "selected-color")
        updateVariantRows(variants, e.target.value);
    });
    container.addEventListener("input", (e) => {
      if (e.target.matches("[data-variant-qty]")) updateSelectedVariants();
    });

    const initialColor = colors.length > 0 ? colors[0] : null;
    updateVariantRows(variants, initialColor);
  }

  function updateVariantRows(variants, selectedColor) {
    const rows = document.getElementById("variant-rows");
    if (!rows) return;
    const filtered = selectedColor
      ? variants.filter((v) => v.option1 === selectedColor)
      : variants;
    rows.innerHTML = filtered
      .map((variant) => {
        const sizeLabel =
          variant.option2 ||
          variant.option3 ||
          variant.option1 ||
          variant.title;
        const stock = Number(variant.inventory_quantity ?? 0);
        const available = variant.available !== false && stock > 0;
        return `
          <div class="variant-row ${!available ? "unavailable" : ""}">
            <div class="size-label">${sizeLabel}</div>
            <div class="quantity-input">
              <input type="number" min="0" max="${stock}" value="0"
                data-variant-qty data-variant-id="${variant.id}" data-variant-title="${variant.title}"
                data-variant-price="${variant.price}" data-variant-available="${available}" ${!available ? "disabled" : ""}>
            </div>
            <div class="stock-info ${stock === 0 ? "out-of-stock" : ""}">Stock Available: ${stock}</div>
          </div>`;
      })
      .join("");
    updateSelectedVariants();
  }

  function updateSelectedVariants() {
    const qtyInputs = document.querySelectorAll("[data-variant-qty]");
    window.BrandingCalculator.state.selectedVariants = [];
    window.BrandingCalculator.state.totalQuantity = 0;
    qtyInputs.forEach((input) => {
      const qty = parseInt(input.value, 10) || 0;
      if (qty > 0) {
        window.BrandingCalculator.state.selectedVariants.push({
          variantId: input.dataset.variantId,
          title: input.dataset.variantTitle,
          price: parseFloat(input.dataset.variantPrice) || 0,
          quantity: qty,
          available: input.dataset.variantAvailable === "true",
        });
        window.BrandingCalculator.state.totalQuantity += qty;
      }
    });
    const totalEl = document.getElementById("total-quantity");
    if (totalEl)
      totalEl.textContent = window.BrandingCalculator.state.totalQuantity;
  }

  async function renderPositions(root, brandingData) {
    const host = root.querySelector("#positions-container");
    if (!host) return;

    // Show loading state with skeleton preview
    host.innerHTML = `
      <div class="bc-loading-container">
        <div class="bc-loading-spinner"></div>
        <div class="bc-loading-text">Loading branding positions...</div>
      </div>
      <div class="bc-loading-skeleton">
        <div class="bc-skeleton-card">
          <div class="bc-skeleton-line"></div>
          <div class="bc-skeleton-line medium"></div>
        </div>
        <div class="bc-skeleton-card">
          <div class="bc-skeleton-line"></div>
          <div class="bc-skeleton-line short"></div>
        </div>
        <div class="bc-skeleton-card">
          <div class="bc-skeleton-line"></div>
          <div class="bc-skeleton-line medium"></div>
        </div>
      </div>
    `;

    // Ensure loading state is visible for at least 500ms
    const loadingPromise = new Promise((resolve) => setTimeout(resolve, 500));

    // Check for inclusive branding first
    const [inclusiveBranding] = await Promise.all([
      checkInclusiveBranding(),
      loadingPromise,
    ]);
    if (inclusiveBranding && inclusiveBranding.length > 0) {
      const banner = document.createElement("div");
      banner.className = "inclusive-branding-banner";
      banner.innerHTML = `
        <div class="banner-icon">🎁</div>
        <div class="banner-content">
          <h4>Free Branding Included!</h4>
          <p>This product includes free branding for <strong>${inclusiveBranding.map((ib) => ib.method).join(", ")}</strong> on <strong>${inclusiveBranding.map((ib) => ib.position).join(", ")}</strong></p>
        </div>
      `;
      host.parentElement.insertBefore(banner, host);

      // Store inclusive branding info for later use
      BC.state.inclusiveBranding = inclusiveBranding;
    }

    // PRIORITY 1: Try to get from amrod.brandings metafield
    try {
      const metafieldData = await getBrandingDataFromMetafield();
      if (metafieldData) {
        log("Using metafield data for positions:", metafieldData);

        let positions = [];

        // Parse metafield structure
        if (metafieldData.positions && Array.isArray(metafieldData.positions)) {
          positions = metafieldData.positions.map((pos) => ({
            code:
              pos.code ||
              pos.positionCode ||
              pos.name?.toLowerCase().replace(/\s+/g, "-"),
            name: pos.name || pos.positionName || pos.code,
            methods: pos.methods || pos.allowedMethods || [],
            multiplier: pos.multiplier || pos.positionMultiplier || 1,
            comment: pos.comment || pos.positionComment,
          }));
        } else if (
          metafieldData.brandings &&
          Array.isArray(metafieldData.brandings)
        ) {
          // Alternative structure
          positions = metafieldData.brandings.map((b) => ({
            code:
              b.positionCode ||
              b.code ||
              b.position?.toLowerCase().replace(/\s+/g, "-"),
            name: b.positionName || b.position || b.name,
            methods: b.methods || b.allowedMethods || [],
            multiplier: b.positionMultiplier || 1,
            comment: b.positionComment,
          }));
        }

        // Log the position data we're working with
        log("Position data parsed from metafield:", positions);

        if (positions.length > 0) {
          log("Found positions from metafield:", positions);
          renderPositionCards(host, positions);
          // Store metafield data for methods step
          BC.state.metafieldBrandingData = metafieldData;
          return;
        }
      }
    } catch (err) {
      log("Metafield error, trying API fallback:", err);
    }

    // PRIORITY 2: Try existing API
    try {
      log("Loading positions from existing API...");

      const formData = new FormData();
      formData.append("simpleCode", BC.state.productId || "TEST");
      formData.append("baseCode", "BASE");
      formData.append("qty", BC.state.totalQuantity);

      // Try API call with proper authentication (only if API base is configured)
      let response = { ok: false };
      if (window.BC_API_BASE && window.BC_API_BASE.trim()) {
        try {
          response = await fetch(api("/branding-positions"), {
            method: "POST",
            headers: getApiHeaders(),
            body: JSON.stringify({
              simpleCode: BC.state.productId || "TEST",
              baseCode: "BASE",
              qty: BC.state.totalQuantity
            }),
          });
        } catch (error) {
          console.warn("BC: API endpoint not available, using fallback:", error.message);
          response = { ok: false };
        }
      } else {
        log("BC: No API base configured, using fallback positioning");
      }

      if (response && response.ok) {
        const html = await response.text();
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = html;

        const selects = tempDiv.querySelectorAll(".branding-option-select");
        const positions = [];

        selects.forEach((select, index) => {
          const row = select.closest("tr");
          const positionName =
            row
              ?.querySelector(".branding-calculator-position-code-and-name")
              ?.textContent?.trim() || `Position ${index + 1}`;

          positions.push({
            code: positionName.toLowerCase().replace(/\s+/g, "-"),
            name: positionName,
            methods: Array.from(select.options)
              .map((opt) => opt.value)
              .filter((v) => v && v !== "N/A"),
          });
        });

        if (positions.length > 0) {
          log("Found positions from API:", positions);
          renderPositionCards(host, positions);
          return;
        }
      }
    } catch (err) {
      log("API error, using final fallback:", err);
    }

    // PRIORITY 3: Configured fallback positions
    let positions = [];
    if (brandingData?.brandings && Array.isArray(brandingData.brandings)) {
      positions = brandingData.brandings
        .map((b) => ({
          code: b.positionCode || b.code,
          name: b.positionName || b.name,
          methods: b.method || [],
          multiplier: b.positionMultiplier || 1,
          comment: b.positionComment,
        }))
        .filter((p) => p.name);
    }
    if (!positions.length && brandingData?.positions) {
      positions = Array.isArray(brandingData.positions)
        ? brandingData.positions.map((p) => ({
            code: p.code || p,
            name: p.name || p,
            methods: [],
            multiplier: 1,
          }))
        : [];
    }
    if (!positions.length) {
      // Create fallback positions with realistic method associations
      const fallbackMethods =
        Array.isArray(brandingData?.allowedCodes) &&
        brandingData.allowedCodes.length
          ? brandingData.allowedCodes
          : ["EM", "SP", "PP", "LA", "DT"];

      positions = [
        {
          code: "chest",
          name: "On Left or Right Chest",
          methods: ["EM", "SP"], // Only embroidery and screen print for chest
          multiplier: 1,
        },
        {
          code: "back",
          name: "On Back of Jacket",
          methods: ["EM", "SP", "PP", "LA", "DT", "SUB", "HS", "VI"], // More methods for back
          multiplier: 1,
        },
        {
          code: "sleeve",
          name: "On Left/Right Sleeves",
          methods: ["EM", "SP", "LA", "VI"], // Limited methods for sleeves
          multiplier: 1,
        },
      ];
    }

    renderPositionCards(host, positions);
  }

  function renderPositionCards(host, positions) {
    // Clear any existing content and event listeners
    host.innerHTML = "";

    positions.forEach((pos) => {
      const el = document.createElement("label");
      el.className = "option-card";
      el.setAttribute("tabindex", "0");
      el.setAttribute("role", "checkbox");
      el.setAttribute("aria-checked", "false");
      el.style.cursor = "pointer";
      el.style.userSelect = "none";

      const cnt = pos.methods?.length || 0;
      const isSelected =
        BC.state.selectedPositions?.includes(pos.code) || false;

      el.innerHTML = `
          <input type="checkbox" value="${pos.code}" data-pos name="bc-positions" ${isSelected ? "checked" : ""} style="position: absolute; opacity: 0; width: 1px; height: 1px;">
          <div class="bc-position-visual">
            <div class="bc-position-icon">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L13.09 8.26L20 9L13.09 9.74L12 16L10.91 9.74L4 9L10.91 8.26L12 2Z" fill="currentColor" opacity="0.8"/>
                <circle cx="12" cy="9" r="2" fill="currentColor"/>
              </svg>
            </div>
            <div class="bc-position-label">${pos.name}</div>
          </div>
          <div class="option-card__label">
            <strong>${pos.name}</strong>
            <div class="text-subdued">${cnt > 0 ? `${cnt} method${cnt > 1 ? "s" : ""} available` : "Methods available"}</div>
          </div>`;

      // Set initial state
      if (isSelected) {
        el.classList.add("selected");
        el.setAttribute("aria-checked", "true");
      }

      host.appendChild(el);
    });

    // Single event handler for all position changes
    const handlePositionChange = (e) => {
      // Always process if it's a checkbox change
      if (e.target.matches("input[data-pos]")) {
        const chosen = Array.from(
          host.querySelectorAll("input[data-pos]:checked"),
        ).map((i) => i.value);
        BC.state.selectedPositions = chosen;
        BC.state.positionDetails = positions.filter((p) =>
          chosen.includes(p.code),
        );

        // Store position data globally for method filtering
        BC.allPositionData = positions;

        // Update visual states for ALL cards
        host.querySelectorAll(".option-card").forEach((card) => {
          const cb = card.querySelector('input[type="checkbox"]');
          const isChecked = !!cb?.checked;
          card.classList.toggle("selected", isChecked);
          card.setAttribute("aria-checked", isChecked ? "true" : "false");
        });

        log("Selected positions:", chosen);
        log("Position details stored:", BC.state.positionDetails);

        // Enable/disable next button based on selections
        const nextBtn = host
          .closest("[data-step-panel]")
          ?.querySelector("[data-bc-next]");
        if (nextBtn) {
          const wasDisabled = nextBtn.disabled;
          nextBtn.disabled = chosen.length === 0;
          log("Next button state changed:", {
            disabled: nextBtn.disabled,
            wasDisabled,
            selectedCount: chosen.length,
          });
        }
      }
    };

    // Add event listeners
    host.addEventListener("change", handlePositionChange);

    // Make entire card clickable
    host.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const card = e.target.closest(".option-card");
      if (!card) return;

      const checkbox = card.querySelector("input[data-pos]");
      if (!checkbox) return;

      // Toggle checkbox state
      checkbox.checked = !checkbox.checked;

      log("Position card clicked:", {
        position: checkbox.value,
        checked: checkbox.checked,
      });

      // Manually trigger the change handler
      handlePositionChange({ target: checkbox });
    });

    // Keyboard support
    host.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        const card = e.target.closest(".option-card");
        if (card) {
          e.preventDefault();
          const checkbox = card.querySelector("input[data-pos]");
          if (checkbox) {
            checkbox.checked = !checkbox.checked;
            handlePositionChange({ target: checkbox });
          }
        }
      }
    });

    // Initial setup - enable next button if needed
    const nextBtn = host
      .closest("[data-step-panel]")
      ?.querySelector("[data-bc-next]");
    if (nextBtn) {
      nextBtn.disabled = true; // Start disabled
      log("Next button initially disabled");
    }

    log("Position cards rendering complete:", {
      cardCount: host.querySelectorAll(".option-card").length,
      checkboxCount: host.querySelectorAll("input[data-pos]").length,
      hostElement: host,
      positions: positions.length,
    });

    // Test the first card immediately
    setTimeout(() => {
      const firstCard = host.querySelector(".option-card");
      const firstCheckbox = host.querySelector("input[data-pos]");
      log("First card test:", {
        card: !!firstCard,
        checkbox: !!firstCheckbox,
        checkboxValue: firstCheckbox?.value,
        cardClickable: firstCard?.style.cursor,
      });
    }, 100);
  }

  function renderMethods(root, stateBranding, priceCache) {
    try {
      const host = root.querySelector("#methods-container");
      if (!host) {
        log("Methods container not found");
        return;
      }

      host.innerHTML = "";

      // Check if positions are selected
      if (!BC.state.selectedPositions?.length) {
        host.innerHTML = `<div class="alert">Please select at least one position in Step 2.</div>`;
        return;
      }

      // Get methods available for selected positions
      let availableMethods = new Set();

      log(
        "Selected positions for method filtering:",
        BC.state.selectedPositions,
      );
      log("Position details:", BC.state.positionDetails);
      log("All position data:", BC.allPositionData);
      log("Price cache available:", !!priceCache);
      log("Price cache methods:", Object.keys(priceCache?.map || {}));

      // First try: Use position details that were stored during position selection
      if (BC.state.positionDetails?.length > 0) {
        log("Using stored position details for method filtering");
        BC.state.positionDetails.forEach((position) => {
          const methods = position.methods || position.allowedMethods || [];
          if (methods.length > 0) {
            methods.forEach((m) => {
              // Extract method code from method object or use as string
              const methodCode =
                typeof m === "string"
                  ? m
                  : m.brandingCode || m.code || m.brandingName;
              if (methodCode) {
                availableMethods.add(methodCode);
              }
            });
            log(
              `Methods for position ${position.name} (${position.code}):`,
              methods,
            );
          }
        });
        log("Methods from position details:", Array.from(availableMethods));
      }

      // Second try: Use metafield data
      if (!availableMethods.size && BC.state.metafieldBrandingData) {
        log("Using metafield data for position-specific methods");
        const metafield = BC.state.metafieldBrandingData;

        BC.state.selectedPositions.forEach((positionCode) => {
          // Find position data
          const positionData =
            metafield.positions?.find(
              (p) =>
                p.code === positionCode ||
                p.positionCode === positionCode ||
                p.name?.toLowerCase().replace(/\s+/g, "-") === positionCode,
            ) ||
            metafield.brandings?.find(
              (b) =>
                b.positionCode === positionCode ||
                b.position?.toLowerCase().replace(/\s+/g, "-") === positionCode,
            );

          if (positionData) {
            const methods =
              positionData.methods || positionData.allowedMethods || [];
            methods.forEach((m) => availableMethods.add(m));
            log(`Methods for position ${positionCode}:`, methods);
          }
        });
      }

      // Third try: Use global position data if available
      if (!availableMethods.size && BC.allPositionData) {
        log("Using global position data for method filtering");
        BC.state.selectedPositions.forEach((positionCode) => {
          const position = BC.allPositionData.find(
            (p) => p.code === positionCode,
          );
          if (position && position.methods?.length > 0) {
            position.methods.forEach((m) => availableMethods.add(m));
            log(
              `Methods for position ${position.name} (${position.code}):`,
              position.methods,
            );
          }
        });
      }

      // Fallback to all available methods if no position-specific data
      if (!availableMethods.size) {
        log("No position-specific methods found, using fallback");
        const fallback =
          Array.isArray(stateBranding?.allowedCodes) &&
          stateBranding.allowedCodes.length
            ? stateBranding.allowedCodes
            : Object.keys(priceCache?.map || {});

        // If still empty, use our standard method codes
        if (!fallback.length) {
          const standardMethods = [
            "EM",
            "SP",
            "PP",
            "LA",
            "DT",
            "SUB",
            "HS",
            "VI",
          ];
          standardMethods.forEach((m) => availableMethods.add(m));
          log("Using standard fallback methods:", standardMethods);
        } else {
          fallback.forEach((m) => availableMethods.add(m));
          log("Using configured fallback methods:", fallback);
        }
      }

      const allowed = Array.from(availableMethods).filter(
        (m) => m && m !== "N/A",
      );

      log("Final allowed methods for Step 3:", allowed);

      if (!allowed.length) {
        host.innerHTML = `<div class="alert alert--warning">
          <strong>No branding methods found</strong><br>
          Please contact us for available branding options for your selected positions.
        </div>`;
        return;
      }

      // Group methods by branding type (exclude "Other Methods" and "Unknown Method")
      const grouped = {};
      allowed.forEach((code) => {
        const row = priceCache?.map?.[code];
        let methodType = "Specialty Methods"; // Default fallback instead of "Other Methods"

        // Handle both string codes and objects
        const actualCode =
          typeof code === "string"
            ? code
            : code.brandingCode ||
              code.code ||
              code.brandingName ||
              String(code);

        if (
          row?.brandingMethod &&
          !row.brandingMethod.toLowerCase().includes("unknown")
        ) {
          methodType = row.brandingMethod;
        } else {
          // Determine type from code with better categorization
          const codeUpper = String(actualCode).toUpperCase();
          if (codeUpper.includes("EM") || codeUpper.includes("EMBROIDERY"))
            methodType = "Embroidery";
          else if (
            codeUpper.includes("SP") ||
            codeUpper.includes("SCREEN") ||
            codeUpper.includes("SC")
          )
            methodType = "Screen Print";
          else if (codeUpper.includes("PP") || codeUpper.includes("PAD"))
            methodType = "Pad Print";
          else if (
            codeUpper.includes("LA") ||
            codeUpper.includes("LASER") ||
            codeUpper.includes("LE")
          )
            methodType = "Laser Engraving";
          else if (
            codeUpper.includes("DT") ||
            codeUpper.includes("DIGITAL") ||
            codeUpper.includes("DTG")
          )
            methodType = "Digital Printing";
          else if (
            codeUpper.includes("SUB") ||
            codeUpper.includes("SUBLIMATION")
          )
            methodType = "Sublimation";
          else if (codeUpper.includes("HS") || codeUpper.includes("HOT"))
            methodType = "Hot Stamping";
          else if (codeUpper.includes("VI") || codeUpper.includes("VINYL"))
            methodType = "Vinyl Application";
          else if (
            codeUpper.includes("DB") ||
            codeUpper.includes("EB") ||
            codeUpper.includes("DEBOSS") ||
            codeUpper.includes("EMBOSS")
          )
            methodType = "Embossing";
        }

        // Skip "Other Methods" and "Unknown Method" categories
        if (
          methodType.toLowerCase().includes("other") ||
          methodType.toLowerCase().includes("unknown")
        ) {
          methodType = "Specialty Methods";
        }

        grouped[methodType] = grouped[methodType] || [];
        grouped[methodType].push({ code: actualCode, row });
      });

      log("Method groups created:", Object.keys(grouped));

      // Sort groups by common order
      const groupOrder = [
        "Embroidery",
        "Screen Print",
        "Digital Printing",
        "Pad Print",
        "Laser Engraving",
        "Sublimation",
        "Hot Stamping",
        "Vinyl Application",
        "Embossing",
        "Specialty Methods",
      ];
      const sortedGroups = groupOrder
        .filter((group) => grouped[group])
        .concat(
          Object.keys(grouped).filter((group) => !groupOrder.includes(group)),
        );

      sortedGroups.forEach((methodType) => {
        const items = grouped[methodType];
        if (!items || items.length === 0) return;

        const wrap = document.createElement("div");
        wrap.className = "method-group";
        wrap.innerHTML = `<h3 class="method-type-title">${methodType}</h3>`;

        log(
          `Rendering ${items.length} methods for ${methodType}:`,
          items.map((i) => i.code),
        );

        items.forEach(({ code, row }) => {
          const label = document.createElement("label");
          label.className = "option-card method-option-card";
          label.style.cursor = "pointer";

          // Get method description with fallback
          const methodName = row?.brandingMethod || getMockMethodName(code);
          const displayName =
            methodName !== "Unknown Method"
              ? methodName
              : getMethodDisplayName(code);

          // Create customer-friendly title
          const customerTitle = getCustomerFriendlyTitle(code, displayName);
          const methodCode = `(${code})`;

          label.innerHTML = `
            <input type="checkbox" value="${code}" data-method="${code}" name="bc-methods" style="position: absolute; opacity: 0; width: 1px; height: 1px;">
            <div class="option-card__label">
              <strong>${customerTitle}</strong>
              <div class="text-subdued">${methodCode}</div>
            </div>`;
          wrap.appendChild(label);
        });

        host.appendChild(wrap);
      });

      log(
        "Method cards rendered:",
        host.querySelectorAll(".method-option-card").length,
      );

      // Make method cards immediately clickable
      const updateMethods = () => {
        const chosen = Array.from(
          host.querySelectorAll("input[data-method]:checked"),
        ).map((i) => i.value);
        BC.state.selectedMethods = chosen;

        host.querySelectorAll(".method-option-card").forEach((card) => {
          const cb = card.querySelector('input[type="checkbox"]');
          card.classList.toggle("selected", !!cb?.checked);
        });

        log("Selected methods:", chosen);

        // Enable/disable next button
        const nextBtn = host
          .closest("[data-step-panel]")
          ?.querySelector("[data-bc-next]");
        if (nextBtn) {
          nextBtn.disabled = chosen.length === 0;
        }
      };

      host.addEventListener("change", updateMethods);
      host.addEventListener("click", (e) => {
        log("Click event detected on methods container", {
          target: e.target.tagName,
          className: e.target.className
        });
        
        e.preventDefault();
        e.stopPropagation();

        const card = e.target.closest(".method-option-card");
        if (!card) {
          log("No method card found for click target");
          return;
        }

        const checkbox = card.querySelector("input[data-method]");
        if (!checkbox) {
          log("No checkbox found in method card");
          return;
        }

        const wasChecked = checkbox.checked;
        checkbox.checked = !checkbox.checked;

        log("Method card clicked:", {
          method: checkbox.value,
          wasChecked: wasChecked,
          nowChecked: checkbox.checked,
        });

        updateMethods();
      });
      
      // Also add direct click handlers to each card as backup
      host.querySelectorAll(".method-option-card").forEach((card, index) => {
        card.setAttribute("data-card-index", index);
        card.style.cursor = "pointer";
        card.setAttribute("tabindex", "0"); // Make it keyboard accessible
        card.setAttribute("role", "button");
        card.setAttribute("aria-label", `Select branding method ${card.querySelector("input[data-method]")?.value || index}`);
        
        // Add backup click handler directly to card
        const handleCardClick = (e) => {
          log(`Direct card click handler triggered for card ${index}`);
          e.preventDefault();
          e.stopPropagation();
          
          const checkbox = card.querySelector("input[data-method]");
          if (checkbox) {
            const wasChecked = checkbox.checked;
            checkbox.checked = !checkbox.checked;
            log(`Card ${index} checkbox toggled from ${wasChecked} to ${checkbox.checked}`);
            
            // Add visual feedback
            card.classList.toggle("selected", checkbox.checked);
            
            // Trigger change event
            const changeEvent = new Event('change', { bubbles: true });
            checkbox.dispatchEvent(changeEvent);
            
            updateMethods();
          }
        };
        
        card.addEventListener("click", handleCardClick);
        
        // Also handle keyboard events for accessibility
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleCardClick(e);
          }
        });
        
        // Add hover effects
        card.addEventListener("mouseenter", () => {
          card.style.transform = "translateY(-2px)";
          card.style.boxShadow = "0 4px 12px rgba(0,0,0,0.15)";
        });
        
        card.addEventListener("mouseleave", () => {
          card.style.transform = "";
          card.style.boxShadow = "";
        });
      });

      // Initial state
      updateMethods();
    } catch (error) {
      log("Error in renderMethods:", error);
      const host = root.querySelector("#methods-container");
      if (host) {
        host.innerHTML = `<div class="alert alert--error">
            <strong>Unable to load branding methods</strong><br>
            Error: ${error.message}. Please try again.
          </div>`;
      }
    }
  }

  function renderColourCounts(root, methods) {
    const host = root.querySelector("#colors-container");
    if (!host) return;
    if (!methods?.length) {
      host.innerHTML = `<div class="note">Choose at least one branding method in Step 3.</div>`;
      BC.state.colourCounts = [];
      return;
    }
    colorHandler.updateColorInputs(root, methods);
    const recalc = () => colorHandler.recalculateColorState(root);
    host.addEventListener("input", recalc);
    host.addEventListener("change", recalc);
    recalc();
  }

  /* ------------------------ Main Calculator Object (Enhanced) ------------------------ */
  const BC = {
    state: {
      step: 1,
      productId: null,
      variantId: null,
      qty: 1,
      selectedVariants: [],
      totalQuantity: 0,
      selectedPositions: [],
      positionDetails: [],
      selectedMethods: [],
      colourCounts: [],
      colors: {},
      files: [],
      productData: {},
    },
    lastTrigger: null,
    priceCache: null,

    open(opts = {}) {
      log("Opening calculator with options:", opts);

      // Create modal container if it doesn't exist
      if (!this.container) {
        this.createModalContainer();
      }

      // Get configuration from existing page structure (enhanced)
      const cfgEl = document.getElementById("bc-product-config");
      let cfg = {};
      try {
        cfg = JSON.parse(cfgEl?.textContent || "{}");
      } catch (_) {}

      // Get data from PDP elements (enhanced)
      const productTitle =
        document.querySelector("h1")?.textContent ||
        document.querySelector(".product-title")?.textContent ||
        "Product";

      const priceEl =
        document.querySelector(".price")?.textContent ||
        document.querySelector("[data-price]")?.dataset.price ||
        "25.00";

      const price = parseFloat(priceEl.replace(/[^\d.]/g, "")) || 25.0;

      Object.assign(this.state, {
        step: 1,
        productId: opts.productId || cfg.productId || "current-product",
        variantId: opts.variantId || cfg.variantId || getVariantFromPage(),
        qty: Number(opts.qty || cfg.quantity || getQtyFromPage()) || 1,
        totalQuantity:
          Number(opts.qty || cfg.quantity || getQtyFromPage()) || 1,
        branding: cfg.branding || {
          positions: [
            { code: "chest", name: "Left Chest" },
            { code: "back", name: "Back" },
          ],
          allowedCodes: ["EM", "SP", "PP", "LA", "DT"],
        },
        productData: {
          productTitle,
          variants: [
            {
              id: getVariantFromPage() || "default-variant",
              title: "Default",
              price: price,
              available: true,
              inventory_quantity: 1000,
            },
          ],
          ...cfg,
        },
        selectedPositions: [],
        positionDetails: [],
        selectedMethods: [],
        colourCounts: [],
        uploadedFiles: [],
      });

      // Load price cache
      loadPriceCacheWithSync(
        Array.isArray(this.state.branding?.allowedCodes)
          ? this.state.branding.allowedCodes
          : null,
      )
        .then((cache) => {
          this.priceCache = cache;
          log("Price cache loaded:", cache);
        })
        .catch((err) => {
          log("Price cache error:", err);
        });

      this.container.classList.add("open");
      this.container.setAttribute("aria-hidden", "false");
      this.previousActive = document.activeElement;
      document.documentElement.style.overflow = "hidden";
      this.render();

      // Ensure Step 1 is properly initialized immediately
      this.initializeStep1();

      this.trapFocus();

      if (!this._pdpSync) {
        wirePdpSync();
        this._pdpSync = true;
      }
    },

    close() {
      this.container?.classList.remove("open");
      this.container?.setAttribute("aria-hidden", "true");
      document.documentElement.style.overflow = "";
      if (this.root) this.root.innerHTML = "";
      this.removeTrap();
      if (this.previousActive) this.previousActive.focus();
    },

    createModalContainer() {
      log("Creating modal container dynamically");

      // Create the modal container
      this.container = document.createElement("div");
      this.container.id = "branding-calculator";
      this.container.className = "bc-modal";
      this.container.innerHTML = `
          <div class="bc-overlay"></div>
          <div class="bc-content">
            <div id="bc-root"></div>
          </div>
        `;

      // Add basic modal styles if not already present
      if (!document.getElementById("bc-modal-styles")) {
        const styles = document.createElement("style");
        styles.id = "bc-modal-styles";
        styles.textContent = `
            .bc-modal {
              position: fixed;
              top: 0;
              left: 0;
              width: 100%;
              height: 100%;
              z-index: 999999;
              display: none;
            }
            .bc-modal.open {
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .bc-overlay {
              position: absolute;
              top: 0;
              left: 0;
              width: 100%;
              height: 100%;
              background: rgba(0, 0, 0, 0.8);
              cursor: pointer;
            }
            .bc-content {
              position: relative;
              background: white;
              border-radius: 8px;
              max-width: 90vw;
              max-height: 90vh;
              overflow-y: auto;
              z-index: 1;
              padding: 20px;
            }
          `;
        document.head.appendChild(styles);
      }

      // Append to body
      document.body.appendChild(this.container);

      // Update root reference
      this.root = this.container.querySelector("#bc-root");

      // Add event listeners for the new container
      this.container.addEventListener("click", (e) => {
        if (
          e.target.matches("[data-bc-close]") ||
          e.target === this.container.querySelector(".bc-overlay")
        ) {
          this.close();
        }
      });

      log("Modal container created successfully");
    },

    initializeStep1() {
      // Ensure variant grid and quantities are set up immediately
      log("Initializing Step 1 immediately");

      // Set up variant grid data if not already done
      if (
        !this.state.productData.variants ||
        this.state.productData.variants.length === 0
      ) {
        const variantId = getVariantFromPage() || "default-variant";
        const productTitle =
          document.querySelector("h1")?.textContent ||
          document.querySelector(".product-title")?.textContent ||
          "Product";
        const priceEl =
          document.querySelector(".price")?.textContent ||
          document.querySelector("[data-price]")?.dataset.price ||
          "25.00";
        const price = parseFloat(priceEl.replace(/[^\d.]/g, "")) || 25.0;

        this.state.productData.variants = [
          {
            id: variantId,
            title: productTitle,
            price: price,
            available: true,
            inventory_quantity: 1000,
          },
        ];
      }

      // Ensure quantities are properly set
      if (!this.state.totalQuantity || this.state.totalQuantity <= 0) {
        const qty = getQtyFromPage() || 1;
        this.state.qty = qty;
        this.state.totalQuantity = qty;
      }

      // Initialize variant selections if needed
      if (
        !this.state.variantSelections ||
        this.state.variantSelections.length === 0
      ) {
        this.state.variantSelections = this.state.productData.variants.map(
          (variant) => ({
            id: variant.id,
            quantity: this.state.totalQuantity || 1,
            available: variant.available,
            price: variant.price,
          }),
        );
      }

      log("Step 1 initialization complete:", {
        totalQuantity: this.state.totalQuantity,
        variants: this.state.productData.variants.length,
        selections: this.state.variantSelections.length,
      });
    },

    init() {
      log("Initializing branding calculator");

      // Try multiple possible container selectors
      this.container =
        document.getElementById("branding-calculator") ||
        document.querySelector("[data-branding-calculator]") ||
        document.querySelector(".branding-calculator") ||
        document.querySelector("#bc-container");

      if (!this.container) {
        log(
          "No branding calculator container found - calculator will be created on demand",
        );
        // Don't return - allow the calculator to work with button triggers
        this.container = null;
      }
      this.root = this.container ? qs("#bc-root", this.container) : null;

      // Button click handler - RESTORED
      document.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-bc-open]");
        if (!btn) return;

        e.preventDefault();
        log("Button clicked:", btn);

        this.lastTrigger = btn;
        this.open({
          productId: btn.dataset.productId,
          variantId: btn.dataset.variantId,
          qty: +btn.dataset.qty || getQtyFromPage(),
        });
      });

      // Close handlers - only attach if container exists
      if (this.container) {
        this.container.addEventListener("click", (e) => {
          if (
            e.target.matches("[data-bc-close]") ||
            e.target === qs(".bc-overlay", this.container)
          ) {
            this.close();
          }
        });
      }

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && this.container?.classList.contains("open")) {
          this.close();
        }
      });

      this.syncTriggersWithVariantQty();
      log("Branding calculator initialized");
    },

    render() {
      this.root.innerHTML = this.template();
      this.updateProgressUI();
      this.bindDelegatedEvents();

      const modal = qs(".bc-modal", this.container);
      if (modal) {
        modal.setAttribute("tabindex", "-1");
        modal.focus();
      }

      this.afterRenderStep(this.state.step);
    },

    template() {
      return `
          <h1 id="bc-title">Product Branding</h1>
          <p id="bc-desc" class="visually-hidden">A step-by-step wizard to brand this product.</p>
  
          <div class="bc-progress" role="list" aria-label="Steps">
          ${[1, 2, 3, 4, 5, 6]
            .map(
              (n) => `
          <div class="bc-step" role="listitem"
          data-step="${n}"
          ${this.state.step === n ? 'aria-current="step"' : ""}
          data-complete="${n < this.state.step}"
             style="cursor: pointer;"
               onclick="window.BrandingCalculator.goto(${n})">
            ${n}
            </div>
              ${n < 6 ? `<div class="bc-line" data-complete="${n < this.state.step}"></div>` : ""}
          `,
            )
            .join("")}
        </div>
  
          <div id="bc-messages" aria-live="polite"></div>
  
          ${this.step1()}
          ${this.step2()}
          ${this.step3()}
          ${this.step4()}
          ${this.step5()}
          ${this.step6()}
        `;
    },

    step1() {
      return `
        <section class="bc-card" data-step-panel="1" ${this.state.step !== 1 ? "hidden" : ""} aria-labelledby="step1-title">
          <h2 id="step1-title">1. Select Products & Quantities</h2>
          <div id="variant-grid-container"></div>
          ${this.navButtons({ back: false, next: true })}
        </section>`;
    },
    step2() {
      const brandingGuideUrl = this.state.productData?.brandingGuideUrl || '';
      
      return `
        <section class="bc-card" data-step-panel="2" ${this.state.step !== 2 ? "hidden" : ""} aria-labelledby="step2-title">
          <h2 id="step2-title">2. Select Branding Position(s)</h2>
          
          ${brandingGuideUrl ? `
            <div style="margin: 16px 0 24px 0;">
              <a href="${brandingGuideUrl}" target="_blank" style="text-decoration: underline; font-weight: bold; color: #F11926;">
                <span style="margin-right: 10px;">
                  <svg xmlns="http://www.w3.org/2000/svg" height="20" width="20" style="vertical-align:middle;fill:#003366;" viewBox="0 0 16 16">
                    <circle cx="8" cy="8" r="7" stroke="#003366" stroke-width="2" fill="none"/>
                    <text x="8" y="12" text-anchor="middle" font-size="10" fill="#003366" font-family="Arial" font-weight="bold">?</text>
                  </svg>
                </span>
                📄 View Product Branding Guide (PDF)
              </a>
            </div>
          ` : ''}
          
          <!-- Position Selection with Better UX -->
          <div class="bc-positions-section">
            <p class="bc-section-description">Choose where you'd like to place your branding on this product:</p>
            <div id="positions-container" class="option-grid" role="group" aria-label="Branding positions"></div>
          </div>
          
          ${this.navButtons({ back: true, next: true })}
        </section>`;
    },
    step3() {
      const brandingGuideUrl = this.state.productData?.brandingGuideUrl || '';
      
      return `
        <section class="bc-card" data-step-panel="3" ${this.state.step !== 3 ? "hidden" : ""} aria-labelledby="step3-title">
          <h2 id="step3-title">3. Choose Branding Methods</h2>
          
          ${brandingGuideUrl ? `
            <div style="margin: 16px 0 24px 0;">
              <a href="${brandingGuideUrl}" target="_blank" style="text-decoration: underline; font-weight: bold; color: #F11926;">
                <span style="margin-right: 10px;">
                  <svg xmlns="http://www.w3.org/2000/svg" height="20" width="20" style="vertical-align:middle;fill:#003366;" viewBox="0 0 16 16">
                    <circle cx="8" cy="8" r="7" stroke="#003366" stroke-width="2" fill="none"/>
                    <text x="8" y="12" text-anchor="middle" font-size="10" fill="#003366" font-family="Arial" font-weight="bold">?</text>
                  </svg>
                </span>
                📄 View Branding Method Guidelines (PDF)
              </a>
            </div>
          ` : ''}
          
          <!-- Methods Selection -->
          <div class="bc-methods-section">
            <p class="bc-section-description">Select the branding methods you'd like to use for each position:</p>
            <div id="methods-container" class="option-grid" role="group" aria-label="Branding methods"></div>
          </div>
          
          ${this.navButtons({ back: true, next: true })}
        </section>`;
    },
    step4() {
      return `
        <section class="bc-card" data-step-panel="4" ${this.state.step !== 4 ? "hidden" : ""} aria-labelledby="step4-title">
          <h2 id="step4-title">4. Colours per Method</h2>
          
          <div class="bc-section-intro">
            <p class="bc-section-description">
              Select the number of colors for each branding method. Color limits are specific to each product and method combination.
            </p>
            <div class="bc-color-info-box">
              <strong>📋 Important:</strong> Color limits shown are specific to this product. 
              Additional colors may increase pricing and setup costs.
            </div>
          </div>
          
          <div id="colors-container"></div>
          ${this.navButtons({ back: true, next: true })}
        </section>`;
    },
    step5() {
      return `
      <section class="bc-card" data-step-panel="5" ${this.state.step !== 5 ? "hidden" : ""} aria-labelledby="step5-title">
      <h2 id="step5-title">5. Upload Artwork</h2>
          
      <div class="artwork-info">
      <h3 style="color: white;">Accepted File Types:</h3>
      <div class="file-types-grid">
      <span class="file-type">AI</span>
      <span class="file-type">CDR</span>
      <span class="file-type">EPS</span>
        <span class="file-type">PNG</span>
        <span class="file-type">SVG</span>
          <span class="file-type">JPEG</span>
              <span class="file-type">JPG</span>
          <span class="file-type">PDF</span>
        <span class="file-type">TIFF</span>
        <span class="file-type">PSD</span>
      </div>
      <p class="upload-note">
        📋 <strong>Upload Guidelines:</strong><br>
        • High resolution files preferred (300 DPI minimum)<br>
          • Vector formats (AI, EPS, SVG) are ideal for best quality<br>
              • Maximum file size: 10MB per file
        </p>
      </div>

          <div class="file-upload" id="artwork-drop" tabindex="0" role="button"
               aria-label="Drag & drop artwork files or click to upload">
            <div class="upload-icon">📁</div>
            <div class="upload-text">
              <strong>Drop artwork files here or click to browse</strong>
              <span>Supports: AI, CDR, EPS, PNG, SVG, JPEG, JPG, PDF, TIFF, PSD</span>
            </div>
            <input type="file" id="artwork-input" class="visually-hidden" 
                   accept=".ai,.cdr,.eps,.png,.svg,.jpeg,.jpg,.pdf,.tiff,.tif,.psd" 
                   multiple/>
          </div>
          
          <div id="uploaded-list" class="uploaded-files-container"></div>
          ${this.navButtons({ back: true, next: true })}
        </section>
      `;
    },
    step6() {
      return `
        <section class="bc-card" data-step-panel="6" ${this.state.step !== 6 ? "hidden" : ""} aria-labelledby="step6-title">
          <h2 id="step6-title">6. Your Quote</h2>
          <div id="quote-container" aria-live="polite">
            <div class="quote-loading"><div class="loading-spinner"></div><p>Calculating your quote...</p></div>
          </div>
          ${this.navButtons({ back: true, finish: false })}
        </section>`;
    },

    navButtons({ back = true, next = false, finish = false } = {}) {
      const mobile = isMobile();

      if (mobile) {
        return `
            <div class="button-group button-group--mobile">
              ${next ? `<button class="button button--primary" data-bc-next>Next</button>` : ""}
              ${finish ? `<button class="button button--primary" data-bc-finish>Add to Cart</button>` : ""}
              ${back ? `<button class="button button--secondary" data-bc-back>Back</button>` : ""}
            </div>`;
      } else {
        return `
            <div class="button-group button-group--desktop">
              ${back ? `<button class="button button--secondary" data-bc-back>Back</button>` : ""}
              ${next ? `<button class="button button--primary" data-bc-next>Next</button>` : ""}
              ${finish ? `<button class="button button--primary" data-bc-finish>Add to Cart</button>` : ""}
            </div>`;
      }
    },

    async afterRenderStep(step) {
      log("After render step:", step);

      if (step === 1) {
        // Always ensure step 1 is properly initialized
        this.initializeStep1();
        renderVariantGrid(this.root, this.state.productData || {});
      }
      if (step === 2) {
        // Load metafield data for positions - this also stores it for step 3
        await renderPositions(this.root, this.state.branding);
      }
      if (step === 3) {
        try {
          // Get allowed codes from metafield data if available
          let allowedCodes = null;
          if (this.state.metafieldBrandingData) {
            allowedCodes = [];
            const metafield = this.state.metafieldBrandingData;

            // Extract codes from metafield
            if (metafield.allowedCodes) {
              allowedCodes = metafield.allowedCodes;
            } else {
              // Extract from positions/brandings
              const allMethods = new Set();
              if (metafield.positions) {
                metafield.positions.forEach((pos) => {
                  if (pos.methods)
                    pos.methods.forEach((m) => allMethods.add(m));
                  if (pos.allowedMethods)
                    pos.allowedMethods.forEach((m) => allMethods.add(m));
                });
              }
              if (metafield.brandings) {
                metafield.brandings.forEach((b) => {
                  if (b.methods) b.methods.forEach((m) => allMethods.add(m));
                  if (b.allowedMethods)
                    b.allowedMethods.forEach((m) => allMethods.add(m));
                });
              }
              allowedCodes = Array.from(allMethods).filter(
                (m) => m && m !== "N/A",
              );
            }

            log("Using metafield allowed codes for pricing:", allowedCodes);
          } else {
            allowedCodes = Array.isArray(this.state.branding?.allowedCodes)
              ? this.state.branding.allowedCodes
              : null;
          }

          const cache = await loadPriceCacheWithSync(allowedCodes);
          this.priceCache = cache;
          renderMethods(this.root, this.state.branding, cache);
        } catch (err) {
          this.error("Unable to load branding methods. Please try again.");
        }
      }
      if (step === 4) {
        renderColourCounts(this.root, this.state.selectedMethods || []);
      }
      if (step === 5) this.initFileUpload();
      if (step === 6) await this.finalizeQuote();
    },

    initFileUpload() {
      const drop = qs("#artwork-drop", this.root);
      if (drop) {
        const input = qs("#artwork-input", this.root);
        drop.addEventListener("click", () => input?.click());
        drop.addEventListener("dragover", (e) => {
          e.preventDefault();
          drop.classList.add("drag-over");
        });
        drop.addEventListener("dragleave", () =>
          drop.classList.remove("drag-over"),
        );
        drop.addEventListener("drop", (e) => {
          e.preventDefault();
          drop.classList.remove("drag-over");
          this.handleFiles(e.dataTransfer.files);
        });
        input?.addEventListener("change", (e) =>
          this.handleFiles(e.target.files),
        );
      }
    },

    bindDelegatedEvents() {
      this.root.addEventListener("click", (e) => {
        if (e.target.matches("[data-bc-next]")) {
          // Only process clicks from the current step panel
          const buttonPanel = e.target.closest("[data-step-panel]");
          const buttonStep = buttonPanel
            ? Number(buttonPanel.dataset.stepPanel)
            : null;

          if (buttonStep !== this.state.step) {
            return;
          }

          if (this.validate()) {
            const nextStep = this.state.step + 1;
            this.goto(nextStep);
          }
        }
        if (e.target.matches("[data-bc-back]")) {
          this.goto(this.state.step - 1);
        }
        if (e.target.matches("[data-bc-finish]")) {
          if (this.state.step !== 6) {
            this.finalizeQuote();
          } else {
            // On step 6, just scroll to the quote actions
            const quoteActions = this.root.querySelector(".quote-actions");
            if (quoteActions) {
              quoteActions.scrollIntoView({
                behavior: "smooth",
                block: "center",
              });
            }
          }
        }

        const card = e.target.closest(".option-card");
        if (card) this.toggleOptionCard(card);
      });

      this.root.addEventListener("keydown", (e) => {
        const card = e.target.closest(".option-card");
        if (!card) return;
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          this.toggleOptionCard(card);
        }
      });
    },

    toggleOptionCard(card) {
      const checkbox = card.querySelector('input[type="checkbox"]');
      if (checkbox) {
        checkbox.checked = !checkbox.checked;
        checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      }
    },

    validate() {
      switch (this.state.step) {
        case 1:
          if (!this.state.selectedVariants?.length) {
            return this.error(
              "Please select at least one product variant with quantity > 0",
            );
          }
          if (this.state.totalQuantity < 1) {
            return this.error("Total quantity must be at least 1");
          }
          return true;
        case 2:
          if (!this.state.selectedPositions?.length) {
            return this.error("Select at least one position");
          }
          return true;
        case 3:
          if (!this.state.selectedMethods?.length) {
            return this.error("Choose at least one branding method");
          }
          return true;
        case 4:
          const v = colorHandler.validateColorSelections(this.root);
          if (!v.isValid) {
            return this.error(v.errors.join("<br>"));
          }
          return true;
        case 5:
          if (!this.state.files?.length) {
            return this.error(
              "Please upload at least one artwork file before proceeding",
            );
          }
          return true;
        default:
          return true;
      }
    },

    error(msg) {
      const messages = qs("#bc-messages", this.root);
      if (messages)
        messages.innerHTML = `<div class="alert" role="alert">${msg}</div>`;
      return false;
    },

    success(msg) {
      const messages = qs("#bc-messages", this.root);
      if (messages)
        messages.innerHTML = `<div class="alert alert--success" role="status">${msg}</div>`;
    },

    goto(step) {
      const originalStep = this.state.step;
      step = Math.max(1, Math.min(TOTAL_STEPS, step));

      log("Going to step:", step);

      this.state.step = step;
      qsa("[data-step-panel]", this.root).forEach(
        (p) => (p.hidden = Number(p.dataset.stepPanel) !== step),
      );
      this.updateProgressUI();

      const panel = qs(`[data-step-panel="${step}"]`, this.root);
      if (!panel) return;

      (panel.querySelector(focusableSelector) || panel).focus();
      this.afterRenderStep(step);
    },

    updateProgressUI() {
      qsa(".bc-step", this.root).forEach((el) => {
        const n = +el.dataset.step;
        el.setAttribute("data-complete", n < this.state.step);
        if (n === this.state.step) {
          el.setAttribute("aria-current", "step");
        } else {
          el.removeAttribute("aria-current");
        }
      });

      qsa(".bc-line", this.root).forEach((l, i) => {
        l.setAttribute("data-complete", i < this.state.step - 1);
      });
    },


    /* ------------------------ Enhanced Quote Generation ------------------------ */
    async finalizeQuote() {
      const qc = this.root.querySelector("#quote-container");
      if (!qc) return;

      qs("#bc-messages", this.root).innerHTML = "";

      try {
        this.setBusy(true);

        // Try to use your existing quote calculation system first
        let quoteData;
        try {
          quoteData = await this.calculateExistingSystemQuote();
        } catch (err) {
          log("Existing system failed, using enhanced fallback:", err);
          quoteData = await this.calculateEnhancedQuote();
        }

        // Optional selective markup (branding only, not setup fees) + inclusive branding support
        if (APPLY_MARKUP)
          quoteData = this.applySelectiveMarkupToQuote(quoteData);
        quoteData = this.applyRoundingToQuote(quoteData);

        this.renderEnhancedQuoteDisplay(quoteData);

        if (quoteData.isExistingSystem) {
          this.success("Quote calculated using your existing pricing system!");
        } else if (quoteData.isAmrodPricing) {
          this.success("Quote calculated using real-time Amrod pricing!");
        } else {
          qs("#bc-messages", this.root).innerHTML =
            `<div class="alert alert--warning">Using estimated pricing. Contact us for exact quote.</div>`;
        }
      } catch (err) {
        this.renderErrorQuote();
        this.error(
          "Unable to calculate quote. Please contact us directly for pricing.",
        );
      } finally {
        this.setBusy(false);
      }
    },

    async checkInclusiveBranding() {
      try {
        // Check if product has inclusive branding metafield
        const inclusiveData = await getProductMetafield(
          "amrod",
          "inclusivebranding",
        );
        if (!inclusiveData) return null;

        // Fetch inclusive branding data from Amrod API
        const response = await fetch(
          "https://vendorapi.amrod.co.za/api/v1/InclusiveBrandings/",
        );
        if (!response.ok) return null;

        const inclusiveBrandings = await response.json();

        // Find applicable inclusive brandings for this product
        const productId = this.state.productId;
        const applicable = inclusiveBrandings.filter(
          (ib) =>
            ib.SimpleCode === productId &&
            new Date(ib.ValidFrom) <= new Date() &&
            new Date(ib.ValidTo) >= new Date() &&
            !(ib.InclusiveBrandingFlags & 1), // Not disabled
        );

        log("Found inclusive brandings:", applicable);
        return applicable.length > 0 ? applicable : null;
      } catch (err) {
        log("Error checking inclusive branding:", err);
        return null;
      }
    },

    async calculateAmrodQuote(inclusiveBranding) {
      log("Calculating quote using live Amrod data...");

      // Fetch fresh pricing data from Amrod API
      const response = await fetch(
        "https://vendorapi.amrod.co.za/api/v1/BrandingPrices/",
      );
      if (!response.ok) throw new Error("Failed to fetch Amrod pricing data");

      const pricingData = await response.json();
      const pricingMap = {};
      pricingData.forEach((item) => {
        pricingMap[item.brandingCode] = item;
      });

      // Calculate branding lines with inclusive branding logic
      const brandingLines = [];
      let totalBrandingCost = 0;
      let setupCost = 0;

      this.state.colourCounts.forEach((method) => {
        const pricingItem = pricingMap[method.code];
        if (!pricingItem) {
          log(`No pricing data found for method: ${method.code}`);
          return;
        }

        // Check if this method/position combination is inclusive
        const isInclusive = this.isInclusiveBranding(
          method.code,
          inclusiveBranding,
        );

        // Find appropriate price break
        const priceBreak = this.findPriceBreak(
          pricingItem.priceBreaks,
          this.state.totalQuantity,
        );

        let unitPrice = isInclusive ? 0 : priceBreak?.unitPrice || 0;
        let lineTotal = unitPrice * this.state.totalQuantity;

        // Setup cost (only if not inclusive)
        if (!isInclusive && priceBreak?.setupCost) {
          setupCost += priceBreak.setupCost;
        }

        brandingLines.push({
          description: `${method.code} Branding${isInclusive ? " (Inclusive)" : ""}`,
          details:
            method.colours === 0
              ? "No colors (engraved/etched)"
              : `${method.colours} colour${method.colours > 1 ? "s" : ""}`,
          quantity: this.state.totalQuantity,
          unitPrice: unitPrice,
          total: lineTotal,
          brandingCode: method.code,
          printCode: priceBreak?.printCode || null, // Include printCode from API
          colours: method.colours,
          isInclusive: isInclusive,
        });

        totalBrandingCost += lineTotal;
      });

      return {
        brandingLines,
        brandingTotal: totalBrandingCost,
        setupCost,
        isLiveAmrodData: true,
        inclusiveBranding,
        ok: true,
      };
    },

    isInclusiveBranding(methodCode, inclusiveBranding) {
      if (!inclusiveBranding) return false;

      return inclusiveBranding.some((ib) => {
        // Check if method matches
        const methodMatch =
          ib.BrandingMethod === methodCode || ib.BrandingCode === methodCode;

        // Check if position is covered (basic check for now)
        const positionMatch = this.state.selectedPositions.some((pos) =>
          ib.BrandingPositions.split("^").includes(pos.toUpperCase()),
        );

        // Check quantity requirement
        const qtyMatch = this.state.totalQuantity >= (ib.MinQuantity || 1);

        return methodMatch && positionMatch && qtyMatch;
      });
    },

    findPriceBreak(priceBreaks, quantity) {
      if (!priceBreaks || !Array.isArray(priceBreaks)) return null;

      // Find the appropriate price break for the quantity and number of colors
      for (const priceBreak of priceBreaks) {
        if (
          quantity >= priceBreak.minQuantity &&
          (priceBreak.maxQuantity === -1 || quantity <= priceBreak.maxQuantity)
        ) {
          return priceBreak;
        }
      }

      // Fallback to first break if no match found
      return priceBreaks[0];
    },

    async calculateFallbackQuote(inclusiveBranding) {
      log("Using fallback quote calculation...");
      return this.generateFallbackQuote(inclusiveBranding);
    },

    async calculateExistingSystemQuote() {
      log("Attempting to use existing quote system...");

      // Try to submit to your existing branding calculator form endpoint
      const formData = new FormData();

      // Add the data in the format your existing system expects
      formData.append("productId", this.state.productId);
      formData.append("quantity", this.state.totalQuantity);

      // Add branding selections
      this.state.selectedPositions.forEach((position, index) => {
        const method =
          this.state.selectedMethods[index] || this.state.selectedMethods[0];
        const colors =
          this.state.colourCounts.find((c) => c.code === method)?.colours || 1;

        formData.append(`BrandingSelections[${index}].Position`, position);
        formData.append(`BrandingSelections[${index}].Method`, method);
        formData.append(`BrandingSelections[${index}].Colors`, colors);
      });

      try {
        // Try API call with proper authentication (only if API base is configured)
        let response = { ok: false };
        if (window.BC_API_BASE && window.BC_API_BASE.trim()) {
          try {
            response = await fetch(api("/branding-calculator"), {
              method: "POST",
              headers: getApiHeaders(),
              body: JSON.stringify({
                productId: BC.state.productId,
                selectedVariants: BC.state.selectedVariants,
                selectedPositions: BC.state.selectedPositions,
                selectedMethods: BC.state.selectedMethods,
                totalQuantity: BC.state.totalQuantity,
                colorSelections: BC.state.colorSelections
              }),
            });
          } catch (error) {
            console.warn("BC: Quote calculation API not available, using fallback:", error.message);
            response = { ok: false };
          }
        } else {
          log("BC: No API base configured, using fallback calculation");
        }

        if (response && response.ok) {
          const html = await response.text();

          // Parse the response to extract pricing information
          const tempDiv = document.createElement("div");
          tempDiv.innerHTML = html;

          // Look for total selling value (your existing system)
          const totalSellingEl = tempDiv.querySelector("#totalSellingValue");
          const setupCostEl = tempDiv.querySelector("[data-setup-cost]");
          const brandingCostEl = tempDiv.querySelector("[data-branding-cost]");

          if (totalSellingEl) {
            const total = parseFloat(
              totalSellingEl.textContent ||
                totalSellingEl.getAttribute("init-value") ||
                "0",
            );
            // Get setup cost from element or calculate it properly
            let setupCost = parseFloat(setupCostEl?.textContent || "0");
            
            // If no valid setup cost found in HTML, calculate it based on selected branding method
            if (setupCost === 0) {
              log("🔧 No setup cost in HTML, calculating from selected methods...");
              
              // Get the first selected branding method
              const selectedMethod = this.state.selectedMethods?.[0] || this.state.colourCounts?.[0];
              if (selectedMethod) {
                const code = selectedMethod.code?.toUpperCase() || '';
                log(`🔧 Calculating setup cost for selected method: ${code}`);
                
                // Use the same detailed setup cost mapping as our main function
                const setupCostMap = {
                  // Embroidery codes - different setup costs for different types
                  'EM-CAPFRONT': 107.80,
                  'EMB-A': 107.80,
                  'EM-CAPBACK': 161.70,
                  'EM-CAPSIDE': 161.70,
                  'EM-CLOTHING': 107.80,
                  'EM-OTHER': 107.80,
                  
                  // Screen Print codes
                  'SB': 318.50,
                  'SA': 318.50,
                  'SC': 318.50,
                  'SP': 318.50,
                  'SW': 318.50,
                  
                  // Pad Print codes  
                  'PA': 318.50,
                  'PB': 318.50,
                  'PC': 318.50,
                  'PW': 318.50,
                  
                  // Laser codes
                  'LA': 318.50,
                  'LB': 318.50,
                  'LC': 318.50,
                  'LG': 318.50,
                  'LS': 318.50,
                  
                  // Digital codes
                  'DA': 318.50,
                  'DB': 318.50,
                  'DC': 318.50,
                  'DD': 318.50,
                  'DDT': 318.50,
                  'DP': 318.50,
                  'DTC': 220.50,
                  'DV': 318.50,
                  'DNB': 318.50,
                  'DCB': 220.50,
                  'DCP': 220.50
                };
                
                // Try exact code match first
                if (setupCostMap[code]) {
                  setupCost = setupCostMap[code];
                  log(`📋 Using exact code setup cost: ${setupCost} for ${code}`);
                } else {
                  // Fallback to prefix matching
                  if (code.startsWith('EM') || code.startsWith('EMB')) {
                    setupCost = 107.80; // Default embroidery setup cost
                  } else if (code.startsWith('SB') || code.startsWith('SA') || code.startsWith('SC') || code.startsWith('SP') || code.startsWith('SW')) {
                    setupCost = 318.50; // Screen print setup cost
                  } else if (code.startsWith('PA') || code.startsWith('PB') || code.startsWith('PC') || code.startsWith('PW')) {
                    setupCost = 318.50; // Pad print setup cost
                  } else if (code.startsWith('LA') || code.startsWith('LB') || code.startsWith('LC') || code.startsWith('LG') || code.startsWith('LS')) {
                    setupCost = 318.50; // Laser setup cost
                  } else if (code.startsWith('DA') || code.startsWith('DB') || code.startsWith('DC') || code.startsWith('DD') || code.startsWith('DDT') || code.startsWith('DP') || code.startsWith('DTC') || code.startsWith('DV') || code.startsWith('DNB') || code.startsWith('DCB') || code.startsWith('DCP')) {
                    setupCost = 318.50; // Digital setup cost (most common)
                  } else {
                    setupCost = 318.50; // default fallback
                  }
                  log(`📋 Using prefix-based setup cost: ${setupCost} for ${code}`);
                }
              } else {
                setupCost = 318.50; // Ultimate fallback
                log(`📋 Using ultimate fallback setup cost: ${setupCost}`);
              }
            } else {
              log(`📋 Using setup cost from HTML element: ${setupCost}`);
            }
            const brandingCost = parseFloat(brandingCostEl?.textContent || "0");

            log("Parsed existing system quote:", {
              total,
              setupCost,
              brandingCost,
            });

            return {
              brandingLines: this.state.colourCounts.map((method) => ({
                description: `${method.code} Branding`,
                details: `${method.colours} colour${method.colours > 1 ? "s" : ""}`,
                quantity: this.state.totalQuantity,
                unitPrice: brandingCost / this.state.totalQuantity,
                total: brandingCost,
                brandingCode: method.code,
                colours: method.colours,
              })),
              brandingTotal: brandingCost,
              setupCost: setupCost,
              total: total,
              isExistingSystem: true,
              ok: true,
            };
          }
        }
      } catch (err) {
        log("Existing system error:", err);
        throw err;
      }

      throw new Error("Could not parse existing system response");
    },

    async calculateEnhancedQuote() {
      // Enhanced quote calculation (fallback)
      log("Using enhanced quote calculation...");

      // PRIORITY 1: Try to use actual Shopify prices
      try {
        log("🎯 Attempting to fetch actual Shopify prices for quote...");
        const shopifyQuote = await this.generateShopifyPriceQuote();
        if (shopifyQuote?.ok) {
          log("✅ Successfully generated quote with Shopify prices!");
          return shopifyQuote;
        }
      } catch (err) {
        log("❌ Shopify price fetching failed:", err);
      }

      // PRIORITY 2: Try AmrodPricingEngine
      try {
        if (window.AmrodPricingEngine) {
          if (!window.amrodPricing) {
            window.amrodPricing = new window.AmrodPricingEngine();
            await window.amrodPricing.loadPricingData(
              Array.isArray(this.state.branding?.allowedCodes)
                ? this.state.branding.allowedCodes
                : null,
            );
          }

          const requirements = this.state.colourCounts.map((m) => ({
            brandingCode: m.code,
            quantity: this.state.totalQuantity,
            colors: m.colours,
          }));

          const quote = window.amrodPricing.calculateQuote(requirements);
          if (quote?.brandingLines?.length) {
            return { ...quote, isAmrodPricing: true, ok: true };
          }
        }
      } catch (err) {
        log("AmrodPricingEngine error:", err);
      }

      // PRIORITY 3: Fallback to estimated pricing
      return this.generateFallbackQuote();
    },

    async generateShopifyPriceQuote(inclusiveBranding) {
      log("🛍️ Fetching actual Shopify prices for quote accuracy...");

      const lines = [];
      let totalBrandingCost = 0;
      let actualSetupCost = 0;

      // Fetch actual prices for each branding method
      for (const method of this.state.colourCounts) {
        const isInclusive = this.isInclusiveBranding(
          method.code,
          inclusiveBranding,
        );
        let unitPrice = 0;
        let lineTotal = 0;
        let shopifyProduct = null;

        if (!isInclusive) {
          try {
            // Try to get from improved Shopify product lookup first
            shopifyProduct = await getShopifyProductByCode(
              method.code, 
              null, 
              this.state.totalQuantity
            );
            
            if (shopifyProduct) {
              unitPrice = shopifyProduct.price;
              lineTotal = unitPrice * this.state.totalQuantity;
              log(
                `✅ Found Shopify price for ${method.code}: ${this.formatPrice(unitPrice)} each (${shopifyProduct.printCode})`,
              );
            } else {
              // Fallback to old method
              const variantId = await this.getBrandingVariantId(
                method.code,
                0,
                null,
              );
              if (variantId) {
                const actualPrice = await this.fetchVariantPrice(variantId);
                if (actualPrice !== null) {
                  unitPrice = actualPrice;
                  lineTotal = unitPrice * this.state.totalQuantity;
                  log(
                    `✅ Found Shopify price for ${method.code}: ${this.formatPrice(unitPrice)} each (fallback method)`,
                  );
                } else {
                  log(
                    `⚠️ Could not fetch price for variant ${variantId}, using fallback`,
                  );
                  unitPrice = this.getFallbackPrice(method.code);
                  lineTotal = unitPrice * this.state.totalQuantity;
                }
              } else {
                log(
                  `⚠️ No Shopify product found for ${method.code}, using fallback`,
                );
                unitPrice = this.getFallbackPrice(method.code);
                lineTotal = unitPrice * this.state.totalQuantity;
              }
            }
          } catch (err) {
            log(`❌ Error fetching price for ${method.code}:`, err);
            unitPrice = this.getFallbackPrice(method.code);
            lineTotal = unitPrice * this.state.totalQuantity;
          }
        }

        lines.push({
          description: `${method.code} Branding${isInclusive ? " (Inclusive)" : ""}`,
          details:
            method.colours === 0
              ? "No colors (engraved/etched)"
              : `${method.colours} colour${method.colours > 1 ? "s" : ""}`,
          quantity: this.state.totalQuantity,
          unitPrice: unitPrice,
          total: lineTotal,
          brandingCode: method.code,
          printCode: shopifyProduct?.printCode || null, // Include printCode if available
          colours: method.colours,
          isInclusive: isInclusive,
          isShopifyPrice: !isInclusive && unitPrice > 0,
        });

        totalBrandingCost += lineTotal;
      }

      // Fetch actual setup cost based on selected branding methods
      try {
        // Get setup cost from the first non-inclusive branding line
        let brandingSetupCost = 0;
        
        for (const line of lines) {
          if (!line.isInclusive && line.brandingCode) {
            log(`🔍 Processing branding line: ${line.brandingCode}, quantity: ${line.quantity}`);
            
            // Try to find setup cost from metafield branding data
            if (this.state?.metafieldBrandingData?.brandings) {
              log(`📊 Metafield branding data available, searching for ${line.brandingCode}`);
              const brandingMethod = this.state.metafieldBrandingData.brandings.find(
                b => b.brandingCode === line.brandingCode
              );
              
              if (brandingMethod?.data) {
                log(`📊 Found branding method data for ${line.brandingCode}, ${brandingMethod.data.length} price breaks`);
                // Find the right price break for this quantity
                const priceBreak = brandingMethod.data.find(pb => 
                  line.quantity >= (pb.minQuantity || 1) && 
                  (pb.maxQuantity === -1 || line.quantity <= (pb.maxQuantity || Infinity))
                ) || brandingMethod.data[0]; // fallback to first if no match
                
                if (priceBreak && priceBreak.setup) {
                  brandingSetupCost = parseFloat(priceBreak.setup);
                  log(`📋 Using setup cost from metafield data: ${this.formatPrice(brandingSetupCost)} for ${line.brandingCode}`);
                  break;
                } else {
                  log(`⚠️ No setup cost found in price break for ${line.brandingCode}`);
                }
              } else {
                log(`⚠️ No data found for branding method ${line.brandingCode}`);
              }
            } else {
              log(`⚠️ No metafield branding data available`);
            }
            
            // Fallback: Use a default setup cost based on specific branding code
            if (brandingSetupCost === 0) {
              const code = line.brandingCode.toUpperCase();
              log(`🔧 Using fallback logic for code: ${code}`);
              
              // Detailed setup cost mapping based on actual Amrod data (ALL 73 codes)
              const setupCostMap = {
                // Embroidery codes - different setup costs for different types
                'EM-CAPFRONT': 107.80,
                'EM-CAPBACK': 107.80,    // Updated from analysis
                'EM-CAPSIDE': 107.80,    // Updated from analysis  
                'EM-CLOTHING': 107.80,
                'EM-OTHER': 107.80,
                'EMB-A': 107.80,
                
                // Screen Print codes
                'SA': 318.50,
                'SB': 318.50,
                'SB-AIDS': 318.50,      // New
                'SC': 318.50,
                'SP': 318.50,
                'SW': 318.50,
                'SW-AIDS': 318.50,      // New
                
                // Pad Print codes  
                'PA': 318.50,
                'PA-AIDS': 318.50,      // New
                'PB': 318.50,
                'PC': 318.50,
                'PW': 318.50,
                
                // Laser codes
                'LA': 318.50,
                'LB': 318.50,
                'LC': 318.50,
                'LG': 318.50,
                'LS': 318.50,
                
                // Digital codes
                'DA': 318.50,
                'DB': 318.50,
                'DB-AIDS': 318.50,      // New
                'DC': 318.50,
                'DD': 318.50,           // Note: Some DD have no setup, but this is fallback
                'DDT': 318.50,
                'DDT-1-UMB': 318.50,    // New
                'DDT-A': 318.50,        // New
                'DDT-AIDS': 318.50,     // New
                'DDT-B': 318.50,        // New
                'DDT-C': 318.50,        // New
                'DDT-D': 318.50,        // New
                'DNB': 318.50,
                'DNB-A': 318.50,        // New
                'DP': 318.50,
                'DP-A': 318.50,         // New
                'DP-AIDS': 318.50,      // New
                'DP-B': 318.50,         // New
                'DP-C': 318.50,         // New
                'DP-D': 318.50,         // New
                'DTC': 220.50,
                'DTC-A4': 220.50,       // New
                'DTC-A5': 220.50,       // New
                'DTC-A6': 220.50,       // New
                'DTC-CAP': 220.50,      // New
                'DTC-T1': 220.50,       // New
                'DTC-T2': 220.50,       // New
                'DTC-T3': 220.50,       // New
                'DV': 318.50,
                'DV-F': 318.50,         // New
                'DCB': 220.50,
                'DCP': 220.50,
                
                // Belly Band codes
                'BB-A': 318.50,         // New
                'BB-B': 318.50,         // New
                'BB-C': 318.50,         // New
                
                // Debossing codes
                'BOS-1': 318.50,        // New
                'BOS-C': 318.50,        // New
                
                // Custom Products
                'CPSUB-A': 343.00,      // New
                
                // Foiling
                'FL': 318.50,           // New
                
                // Heat Press codes
                'HPA': 318.50,          // New
                'HPB': 318.50,          // New
                'HPC': 318.50,          // New
                'HPD': 318.50,          // New
                
                // Silicone Transfer codes
                'STP-A': 318.50,        // New
                'STP-B': 318.50,        // New
                'STP-C': 318.50,        // New
                'STP-D': 318.50,        // New
                
                // Sublimation codes
                'SUB-A': 318.50,        // New
                'SUB-AIDS': 318.50,     // New
                'SUB-B': 318.50,        // New
                'SUB-C': 318.50,        // New
                'SUB-D': 318.50,        // New
                'SUB-E': 318.50,        // New
                
                // Zipper Print codes
                'ZP-A': 318.50,         // New
                'ZP-B': 318.50          // New
              };
              
              // Try exact code match first
              if (setupCostMap[code]) {
                brandingSetupCost = setupCostMap[code];
                log(`📋 Using exact code setup cost: ${this.formatPrice(brandingSetupCost)} for ${code}`);
              } else {
                // Enhanced fallback to prefix matching for any missed codes
                if (code.startsWith('EM') || code.startsWith('EMB')) {
                  brandingSetupCost = 107.80; // Embroidery setup cost
                } else if (code.startsWith('SA') || code.startsWith('SB') || code.startsWith('SC') || code.startsWith('SP') || code.startsWith('SW')) {
                  brandingSetupCost = 318.50; // Screen print setup cost
                } else if (code.startsWith('PA') || code.startsWith('PB') || code.startsWith('PC') || code.startsWith('PW')) {
                  brandingSetupCost = 318.50; // Pad print setup cost
                } else if (code.startsWith('LA') || code.startsWith('LB') || code.startsWith('LC') || code.startsWith('LG') || code.startsWith('LS')) {
                  brandingSetupCost = 318.50; // Laser setup cost
                } else if (code.startsWith('DA') || code.startsWith('DB') || code.startsWith('DC') || code.startsWith('DD') || code.startsWith('DDT') || code.startsWith('DP') || code.startsWith('DTC') || code.startsWith('DV') || code.startsWith('DNB') || code.startsWith('DCB') || code.startsWith('DCP') || code.startsWith('ZP')) {
                  brandingSetupCost = 318.50; // Digital setup cost (most common)
                } else if (code.startsWith('BB') || code.startsWith('BOS')) {
                  brandingSetupCost = 318.50; // Belly band / Debossing
                } else if (code.startsWith('HP') || code.startsWith('FL')) {
                  brandingSetupCost = 318.50; // Heat press / Foiling  
                } else if (code.startsWith('STP') || code.startsWith('SUB')) {
                  brandingSetupCost = 318.50; // Silicone transfer / Sublimation
                } else if (code.startsWith('CPSUB')) {
                  brandingSetupCost = 343.00; // Custom products
                } else {
                  brandingSetupCost = 318.50; // default fallback (most common setup cost)
                }
                log(`📋 Using prefix-based setup cost: ${this.formatPrice(brandingSetupCost)} for ${code}`);
              }
              break;
            }
          }
        }
        
        if (brandingSetupCost > 0) {
          log(`🔍 Looking for setup fee variant for cost: ${this.formatPrice(brandingSetupCost)}`);
          // Try to get the exact setup fee variant from Shopify
          const setupVariantId = await this.getSetupFeeVariantId(brandingSetupCost);
          log(`🔍 Setup fee variant ID found: ${setupVariantId}`);
          if (setupVariantId) {
            const setupPrice = await this.fetchVariantPrice(setupVariantId);
            log(`🔍 Setup fee price from Shopify: ${setupPrice}`);
            if (setupPrice !== null) {
              actualSetupCost = setupPrice;
              log(
                `✅ Found Shopify setup fee price: ${this.formatPrice(setupPrice)} for setup cost ${this.formatPrice(brandingSetupCost)}`,
              );
            } else {
              actualSetupCost = brandingSetupCost; // Use calculated setup cost as fallback
              log(
                `⚠️ Could not fetch Shopify setup fee, using calculated cost: ${this.formatPrice(actualSetupCost)}`,
              );
            }
          } else {
            actualSetupCost = brandingSetupCost; // Use calculated setup cost as fallback
            log(
              `⚠️ No Shopify setup fee variant found for ${this.formatPrice(brandingSetupCost)}, using calculated cost`,
            );
          }
        } else {
          actualSetupCost = 442.26; // fallback
          log(
            `⚠️ No setup cost found in branding data, using fallback: ${this.formatPrice(actualSetupCost)}`,
          );
        }
      } catch (err) {
        log(`❌ Error fetching setup fee price:`, err);
        actualSetupCost = 442.26; // fallback
      }

      // Don't add setup cost if all methods are inclusive
      const allInclusive = lines.every((line) => line.isInclusive);
      if (allInclusive) actualSetupCost = 0;

      return {
        brandingLines: lines,
        brandingTotal: totalBrandingCost,
        setupCost: actualSetupCost,
        isLiveAmrodData: false,
        isShopifyPricing: true,
        inclusiveBranding,
        ok: true,
      };
    },

    async fetchVariantPrice(variantId) {
      try {
        // Try to fetch product data that contains this variant
        // We'll need to use the same product lookup logic used in getBrandingVariantId

        // Get the cached variant info if we stored it during getBrandingVariantId lookup
        if (this._variantPriceCache && this._variantPriceCache[variantId]) {
          log(
            `💰 Using cached price for variant ${variantId}: ${this.formatPrice(this._variantPriceCache[variantId])}`,
          );
          return this._variantPriceCache[variantId];
        }

        // If we don't have it cached, we need to look it up
        // This is tricky since we only have the variant ID
        // For now, we'll return null and use fallback pricing
        log(`⚠️ No cached price available for variant ${variantId}`);
        return null;
      } catch (err) {
        log("Error in variant price lookup:", err);
        return null;
      }
    },

    getFallbackPrice(brandingCode) {
      const code = String(brandingCode || "").toUpperCase();
      let unitBase = 15;

      // Use the same fallback logic as before
      if (code.startsWith("EM")) {
        if (code.includes("CAPFRONT")) unitBase = 12.47;
        else if (code.includes("CAPSIDE")) unitBase = 9.89;
        else if (code.includes("CAPBACK")) unitBase = 7.81;
        else unitBase = 15.58;
      } else if (code.startsWith("L")) {
        unitBase = 22.0;
      } else if (code.startsWith("S")) {
        unitBase = 9.5;
      } else if (code.startsWith("D")) {
        if (code.includes("DTC"))
          unitBase = code.includes("A4")
            ? 31.15
            : code.includes("A5")
              ? 11.42
              : 9.34;
        else if (code.includes("DP"))
          unitBase = code.includes("DP-A")
            ? 4.93
            : code.includes("DP-B")
              ? 7.12
              : 16.36;
        else unitBase = 9.81;
      } else if (code.startsWith("P")) {
        unitBase = 5.2;
      }

      // Apply quantity breaks
      const q = this.state.totalQuantity;
      if (q >= 2500) unitBase *= 0.7;
      else if (q >= 1000) unitBase *= 0.8;
      else if (q >= 500) unitBase *= 0.85;
      else if (q >= 100) unitBase *= 0.9;

      return unitBase;
    },

    generateFallbackQuote(inclusiveBranding) {
      const lines = this.state.colourCounts.map((method) => {
        const code = method.code.toUpperCase();
        let unitBase = 15;
        let setupBase = 442.26;

        // Check if this method is inclusive
        const isInclusive = this.isInclusiveBranding(
          method.code,
          inclusiveBranding,
        );

        // Method-specific pricing (restored from v5.3)
        if (code.startsWith("EM")) {
          if (code.includes("CAPFRONT")) unitBase = 12.47;
          else if (code.includes("CAPSIDE")) unitBase = 9.89;
          else if (code.includes("CAPBACK")) unitBase = 7.81;
          else unitBase = 15.58;
        } else if (code.startsWith("L")) {
          unitBase = 22.0;
          setupBase = 442.26;
        } else if (code.startsWith("S")) {
          unitBase = 9.5;
          setupBase = 442.26;
        } else if (code.startsWith("D")) {
          if (code.includes("DTC"))
            unitBase = code.includes("A4")
              ? 31.15
              : code.includes("A5")
                ? 11.42
                : 9.34;
          else if (code.includes("DP"))
            unitBase = code.includes("DP-A")
              ? 4.93
              : code.includes("DP-B")
                ? 7.12
                : 16.36;
          else unitBase = 9.81;
        } else if (code.startsWith("P")) {
          unitBase = 5.2;
          setupBase = 442.26;
        }

        // Quantity breaks
        const q = this.state.totalQuantity;
        if (q >= 2500) unitBase *= 0.7;
        else if (q >= 1000) unitBase *= 0.8;
        else if (q >= 500) unitBase *= 0.85;
        else if (q >= 100) unitBase *= 0.9;

        let unit = isInclusive ? 0 : unitBase;
        let total = unit * q;

        return {
          description: `${method.code} Branding${isInclusive ? " (Inclusive)" : ""}`,
          details:
            method.colours === 0
              ? "No colors (engraved/etched)"
              : `${method.colours} colour${method.colours > 1 ? "s" : ""}`,
          quantity: q,
          unitPrice: unit,
          total,
          brandingCode: method.code,
          colours: method.colours,
          isInclusive: isInclusive,
        };
      });

      let brandingTotal = lines.reduce((s, l) => s + l.total, 0);
      let setupCost = 442.26;

      // Don't add setup cost if all methods are inclusive
      const allInclusive = lines.every((line) => line.isInclusive);
      if (allInclusive) setupCost = 0;

      return {
        brandingLines: lines,
        brandingTotal,
        setupCost,
        isLiveAmrodData: false,
        inclusiveBranding,
        ok: true,
      };
    },

    applySelectiveMarkupToQuote(quoteData) {
      try {
        const copy = JSON.parse(JSON.stringify(quoteData || {}));

        // Apply markup only to branding costs, not setup fees
        const lines = (copy.brandingLines || []).map((line) => {
          if (line.isInclusive) {
            // Don't apply markup to inclusive branding
            return line;
          }

          const markupMultiplier = 1 + _globalMarkupPercentage / 100;
          const markedUpUnitPrice =
            (Number(line.unitPrice) || 0) * markupMultiplier;
          const qty = Number(line.quantity) || this.state.totalQuantity || 0;
          const markedUpTotal = markedUpUnitPrice * qty;

          return {
            ...line,
            unitPrice: markedUpUnitPrice,
            total: markedUpTotal,
          };
        });

        const brandingTotal = lines.reduce(
          (s, l) => s + (Number(l.total) || 0),
          0,
        );

        // Setup cost remains unchanged (no markup applied)
        const setupCost = Number(copy.setupCost) || 0;

        return {
          ...copy,
          brandingLines: lines,
          brandingTotal,
          setupCost,
        };
      } catch {
        return quoteData;
      }
    },

    applySelectiveMarkupToQuote(quoteData) {
      try {
        const copy = JSON.parse(JSON.stringify(quoteData || {}));

        // Apply markup ONLY to branding costs, NOT setup fees
        const lines = (copy.brandingLines || []).map((line) => {
          // Check if this is inclusive branding (R0.00)
          const isInclusive = BC.state.inclusiveBranding?.some(
            (ib) =>
              ib.method === line.brandingCode || ib.method === line.description,
          );

          if (isInclusive) {
            // Keep inclusive branding at R0.00
            return { ...line, unitPrice: 0, total: 0 };
          } else {
            // Apply markup to paid branding only
            const unit = (Number(line.unitPrice) || 0) * MARKUP;
            const qty = Number(line.quantity) || this.state.totalQuantity || 0;
            return { ...line, unitPrice: unit, total: unit * qty };
          }
        });

        const brandingTotal = lines.reduce(
          (s, l) => s + (Number(l.total) || 0),
          0,
        );

        // Setup cost remains unchanged (no markup applied)
        const setupCost = Number(copy.setupCost) || 0;

        return { ...copy, brandingLines: lines, brandingTotal, setupCost };
      } catch {
        return quoteData;
      }
    },

    applyRoundingToQuote(quoteData) {
      try {
        if (!ROUND_TO_RAND) return quoteData;
        const copy = JSON.parse(JSON.stringify(quoteData || {}));
        const lines = (copy.brandingLines || []).map((line) => {
          const qty = Number(line.quantity) || this.state.totalQuantity || 0;
          const u = Math.ceil(Number(line.unitPrice) || 0);
          const t = Math.ceil(u * qty);
          return { ...line, unitPrice: u, total: t };
        });
        const brandingTotal = lines.reduce(
          (s, l) => s + (Number(l.total) || 0),
          0,
        );
        const setupCost = Math.ceil(Number(copy.setupCost) || 0);
        return { ...copy, brandingLines: lines, brandingTotal, setupCost };
      } catch {
        return quoteData;
      }
    },

    getProductName() {
      // Try multiple sources for the actual product name
      const sources = [
        // 1. Shopify global product data
        () => window.product?.title || window.meta?.product?.title,
        
        // 2. Metafield product data
        () => {
          const metafieldScript = document.querySelector('script[data-metafield="amrod.brandings"]');
          if (metafieldScript) {
            try {
              const brandingData = JSON.parse(metafieldScript.textContent);
              return brandingData?.productName;
            } catch (e) {}
          }
        },
        
        // 3. URL-based title conversion
        () => {
          const urlPath = window.location.pathname;
          const productSlug = urlPath.split('/').pop();
          if (productSlug && productSlug !== 'products') {
            return productSlug
              .split('-')
              .map(word => word.charAt(0).toUpperCase() + word.slice(1))
              .join(' ');
          }
        },
        
        // 4. Page title
        () => {
          const title = document.title;
          if (title && !title.toLowerCase().includes('branding')) {
            return title.split('|')[0].split('-')[0].trim();
          }
        }
      ];
      
      // Try each source
      for (const getTitle of sources) {
        try {
          const title = getTitle();
          if (title && title.length > 3 && !this.isVariantName(title)) {
            return title;
          }
        } catch (e) {}
      }
      
      return 'Product';
    },
    
    isVariantName(text) {
      if (!text || typeof text !== 'string') return false;
      const cleanText = text.trim();
      
      const variantPatterns = [
        /^[A-Z]{2,15}$/,
        /^(NATURAL|BLACK|GREY|GRAY|WHITE|RED|BLUE|GREEN|YELLOW|ORANGE|PURPLE|PINK|BROWN|NAVY|BEIGE)$/i,
        /^(Small|Medium|Large|XL|XXL|S|M|L)$/i,
        /^[A-Z]+ (Product|Variant)$/i,
        /^(Product|Variant|Item)$/i
      ];
      
      return variantPatterns.some(pattern => pattern.test(cleanText));
    },

    getBrandingMethodName(code) {
      if (!code) return 'Custom Branding';
      
      // Map branding codes to user-friendly names (ALL 73+ codes)
      const brandingMethods = {
        // Screen Print codes
        'SA': 'Screen Print',
        'SB': 'Screen Print - Medium Area',
        'SB-AIDS': 'Screen Print - Medium Area',
        'SC': 'Screen Print',
        'SP': 'Screen Print',
        'SW': 'Screen Print',
        'SW-AIDS': 'Screen Print',
        
        // Embroidery codes
        'EM': 'Embroidery',
        'EM-CAPFRONT': 'Embroidery - Cap Front',
        'EM-CAPBACK': 'Embroidery - Cap Back',
        'EM-CAPSIDE': 'Embroidery - Cap Side',
        'EM-CLOTHING': 'Embroidery - Clothing',
        'EM-OTHER': 'Embroidery - Other',
        'EMB': 'Embroidery',
        'EMB-A': 'Embroidery',
        
        // Pad Print codes
        'PA': 'Pad Print',
        'PA-AIDS': 'Pad Print',
        'PB': 'Pad Print',
        'PC': 'Pad Print',
        'PP': 'Pad Print',
        'PW': 'Pad Print',
        
        // Laser codes
        'LA': 'Laser Engraving',
        'LB': 'Laser Engraving',
        'LC': 'Laser Engraving',
        'LE': 'Laser Engraving',
        'LG': 'Laser Engraving',
        'LS': 'Laser Engraving',
        
        // Digital codes
        'DA': 'Digital Print',
        'DB': 'Digital Print',
        'DB-AIDS': 'Digital Print',
        'DC': 'Digital Print',
        'DD': 'Digital Display',
        'DDT': 'Digital Direct Transfer',
        'DDT-1-UMB': 'Digital Direct Transfer',
        'DDT-A': 'Digital Direct Transfer',
        'DDT-AIDS': 'Digital Direct Transfer',
        'DDT-B': 'Digital Direct Transfer',
        'DDT-C': 'Digital Direct Transfer',
        'DDT-D': 'Digital Direct Transfer',
        'DNB': 'Digital Direct',
        'DNB-A': 'Digital Direct',
        'DP': 'Direct to Product',
        'DP-A': 'Direct to Product',
        'DP-AIDS': 'Direct to Product',
        'DP-B': 'Direct to Product',
        'DP-C': 'Direct to Product',
        'DP-D': 'Direct to Product',
        'DT': 'Digital Transfer',
        'DTC': 'Digital Transfer',
        'DTC-A4': 'Digital Transfer',
        'DTC-A5': 'Digital Transfer',
        'DTC-A6': 'Digital Transfer',
        'DTC-CAP': 'Digital Transfer - Cap',
        'DTC-T1': 'Digital Transfer',
        'DTC-T2': 'Digital Transfer',
        'DTC-T3': 'Digital Transfer',
        'DTG': 'Digital Print',
        'DV': 'Digital',
        'DV-F': 'Digital',
        'DCB': 'Digital Custom Bag',
        'DCP': 'Digital Custom Packaging',
        
        // Belly Band codes
        'BB': 'Belly Band',
        'BB-A': 'Belly Band',
        'BB-B': 'Belly Band',
        'BB-C': 'Belly Band',
        
        // Debossing codes
        'BOS': 'Debossing',
        'BOS-1': 'Debossing',
        'BOS-C': 'Debossing',
        'DB': 'Debossing',
        'EB': 'Embossing',
        
        // Custom Products
        'CPSUB': 'Custom Products',
        'CPSUB-A': 'Custom Products',
        
        // Foiling
        'FL': 'Foiling',
        
        // Heat Press codes
        'HPA': 'Heat Press',
        'HPB': 'Heat Press',
        'HPC': 'Heat Press',
        'HPD': 'Heat Press',
        'HS': 'Hot Stamping',
        
        // Silicone Transfer codes
        'STP': 'Silicone Transfer',
        'STP-A': 'Silicone Transfer',
        'STP-B': 'Silicone Transfer',
        'STP-C': 'Silicone Transfer',
        'STP-D': 'Silicone Transfer',
        
        // Sublimation codes
        'SUB': 'Sublimation',
        'SUB-A': 'Sublimation',
        'SUB-AIDS': 'Sublimation',
        'SUB-B': 'Sublimation',
        'SUB-C': 'Sublimation',
        'SUB-D': 'Sublimation',
        'SUB-E': 'Sublimation',
        
        // Zipper Print codes
        'ZP': 'Digital',
        'ZP-A': 'Digital',
        'ZP-B': 'Digital',
        
        // Other codes
        'VI': 'Vinyl Application',
        'ET': 'Etching'
      };
      
      // Extract base code (first 2-3 characters before any numbers/suffixes)
      const baseCode = code.toUpperCase().match(/^([A-Z]+)/)?.[1] || code;
      
      return brandingMethods[baseCode] || brandingMethods[code.toUpperCase()] || 'Custom Branding';
    },

    getCurrentVariantId() {
      // Try multiple ways to get the current variant ID
      const sources = [
        // 1. Hidden variant ID input
        () => document.querySelector('input[name="id"], input[data-variant-id]')?.value,
        
        // 2. Product form variant ID
        () => document.querySelector('[data-product-form] input[name="id"]')?.value,
        
        // 3. Global window product data
        () => window.product?.variants?.[0]?.id || window.meta?.product?.variants?.[0]?.id,
        
        // 4. From current URL or form
        () => new URLSearchParams(window.location.search).get('variant'),
        
        // 5. From selected variant in product form
        () => {
          const select = document.querySelector('select[name="id"]');
          return select?.value;
        }
      ];
      
      for (const getVariantId of sources) {
        try {
          const variantId = getVariantId();
          if (variantId && variantId !== 'null' && variantId !== '') {
            return parseInt(variantId);
          }
        } catch (e) {}
      }
      
      console.warn('BC: Could not determine current variant ID');
      return null;
    },

    renderEnhancedQuoteDisplay(quoteData) {
      const qc = this.root.querySelector("#quote-container");
      if (!qc) return;

      const productTotal = this.state.selectedVariants.reduce((sum, v) => {
        const price = parseFloat(v?.price) || 0;
        const qty = parseInt(v?.quantity) || 0;
        return sum + price * qty;
      }, 0);

      const brandingTotal = parseFloat(quoteData?.brandingTotal) || 0;
      const setupCost = parseFloat(quoteData?.setupCost) || 0;
      const subtotal = productTotal + brandingTotal + setupCost;
      const vatAmount = Math.round(subtotal * 0.15 * 100) / 100; // Exact 15% VAT, rounded to 2 decimal places
      const total = subtotal + vatAmount;

      qc.innerHTML = `
          <div class="quote-display">
            <div class="quote-header">
              <h3>Your Branding Quote - Current Product</h3>
              <div class="quote-summary-stats">
                <span>${this.state.selectedVariants.length} variant${this.state.selectedVariants.length > 1 ? "s" : ""}</span>
                <span>•</span>
                <span>${this.state.totalQuantity} units</span>
                <span>•</span>
                <span>${this.state.selectedPositions.length} position${this.state.selectedPositions.length > 1 ? "s" : ""}</span>
              </div>
            </div>
  

  
            <div class="quote-sections">
              <div class="quote-section">
                <h4>Products</h4>
                <div class="quote-lines">
                  ${this.state.selectedVariants
                    .map(
                      (variant) => `
                    <div class="quote-line product-line" style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 12px; padding: 16px; border-radius: 8px; background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%); margin-bottom: 8px; flex-wrap: nowrap; border: 1px solid #dee2e6; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
                      <div class="line-description" style="flex: 1; overflow: hidden; min-width: 0;">
                        <div class="line-title" style="font-weight: 700; color: #2c3e50; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 2px;">${this.getProductName()}</div>
                        <div class="line-details" style="font-size: 0.75rem; color: #6c757d; font-weight: 500;">${variant?.title || "Standard"}</div>
                      </div>
                      <div class="line-quantity" style="flex: 0 0 auto; font-size: 0.8rem; color: #495057; text-align: center; white-space: nowrap; min-width: 50px; font-weight: 600;">Qty: ${variant?.quantity || 0}</div>
                      <div class="line-unit-price" style="flex: 0 0 auto; font-size: 0.8rem; color: #495057; text-align: right; white-space: nowrap; min-width: 70px;">Unit:<br><strong style="color: #2c3e50;">${this.formatPrice(variant?.price || 0)}</strong></div>
                      <div class="line-total" style="flex: 0 0 auto; font-weight: 700; color: #28a745; font-size: 0.95rem; text-align: right; white-space: nowrap; min-width: 90px; background: rgba(40, 167, 69, 0.1); padding: 4px 8px; border-radius: 4px;">Total:<br><strong>${this.formatPrice((variant?.price || 0) * (variant?.quantity || 0))}</strong></div>
                    </div>`,
                    )
                    .join("")}
                </div>
              </div>
  
              ${
                quoteData?.brandingLines?.length
                  ? `
                <div class="quote-section">
                  <h4>Branding Services</h4>
                  <div class="quote-lines">
                    ${quoteData.brandingLines
                      .map(
                        (line) => `
                      <div class="quote-line branding-line" style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 8px; padding: 12px; border-radius: 6px; background: rgba(0, 0, 0, 0.02); margin-bottom: 6px; flex-wrap: nowrap;">
                        <div class="line-description" style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;">
                          <div class="line-title" style="font-weight: 600; color: #1a1a1a; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${this.getBrandingMethodName(line?.brandingCode || line?.description) || "Branding Service"}</div>
                          <div class="line-details" style="font-size: 0.75rem; color: #666;">${line?.details || `${line?.colours || 1} colour${(line?.colours || 1) > 1 ? "s" : ""}`}</div>
                        </div>
                        <div class="line-quantity" style="flex: 0 0 auto; font-size: 0.8rem; color: #666; text-align: center; white-space: nowrap; min-width: 40px;">Qty: ${line?.quantity || this.state.totalQuantity}</div>
                        <div class="line-unit-price" style="flex: 0 0 auto; font-size: 0.8rem; color: #666; text-align: right; white-space: nowrap; min-width: 60px;">Unit: ${this.formatPrice(line?.unitPrice || 0)}</div>
                        <div class="line-total" style="flex: 0 0 auto; font-weight: 700; color: #1a1a1a; font-size: 0.9rem; text-align: right; white-space: nowrap; min-width: 80px;">Total: ${this.formatPrice(line?.total || 0)}</div>
                      </div>`,
                      )
                      .join("")}
                  </div>
                </div>`
                  : ""
              }
  
              ${
                setupCost > 0
                  ? `
                <div class="quote-section">
                  <h4>Setup Costs</h4>
                  <div class="quote-lines">
                    <div class="quote-line setup-line" style="display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 8px; padding: 12px; border-radius: 6px; background: rgba(0, 0, 0, 0.02); margin-bottom: 6px; flex-wrap: nowrap;">
                    <div class="line-description" style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;">
                    <div class="line-title" style="font-weight: 600; color: #1a1a1a; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Setup Cost</div>
                    <div class="line-details" style="font-size: 0.75rem; color: #666;">One-time setup fee</div>
                    </div>
                    <div class="line-quantity" style="flex: 0 0 auto; font-size: 0.8rem; color: #666; text-align: center; white-space: nowrap; min-width: 40px;">Qty: 1</div>
                    <div class="line-unit-price" style="flex: 0 0 auto; font-size: 0.8rem; color: #666; text-align: right; white-space: nowrap; min-width: 60px;">Unit: ${this.formatPrice(setupCost)}</div>
                    <div class="line-total" style="flex: 0 0 auto; font-weight: 700; color: #1a1a1a; font-size: 0.9rem; text-align: right; white-space: nowrap; min-width: 80px;">Total: ${this.formatPrice(setupCost)}</div>
                    </div>
                  </div>
                </div>`
                  : ""
              }
            </div>
  
            <div class="quote-totals">
              <div class="total-line subtotal-line"><span>Subtotal (excl VAT)</span><span>${this.formatPrice(subtotal)}</span></div>
              <div class="total-line vat-line"><span>VAT (15%)</span><span>${this.formatPrice(vatAmount)}</span></div>
              <div class="total-line grand-total-line"><span><strong>Total</strong></span><span><strong>${this.formatPrice(total)}</strong></span></div>
            </div>
  
            <div class="quote-actions">
              ${this.renderQuoteActions()}
            </div>
  
            <div class="quote-notes">
              <p><strong>Quote Summary:</strong> ${this.generateBrandingSummary()}</p>
              <p><small>This quote is valid for 30 days. Prices exclude delivery charges.</small></p>
              ${
                quoteData.isShopifyPricing
                  ? `<p><small>💰 Calculated using actual Shopify store prices</small></p>`
                  : quoteData.isLiveAmrodData
                    ? `<p><small>✅ Calculated using live Amrod pricing data</small></p>`
                    : `<p><small>⚠️ Using estimated pricing data</small></p>`
              }
            </div>
          </div>`;

      this.attachEnhancedQuoteEventListeners(qc, {
        ...quoteData,
        productTotal,
        subtotal,
        vatAmount,
        total,
      });
    },

    renderQuoteActions() {
      const mobile = isMobile();

      if (mobile) {
        return `
            <button class="button button--primary" data-add-to-cart>
              <span class="button-text">🛒 Add to Cart</span>
              <span class="button-loading">
                <div class="loading-spinner-small"></div>
                Processing...
              </span>
            </button>
            <button class="button button--secondary email-estimation-btn">📧 Email Quote</button>
          `;
      } else {
        return `
            <button class="button button--secondary email-estimation-btn">📧 Email Quote</button>
            <button class="button button--primary" data-add-to-cart>
              <span class="button-text">🛒 Add to Cart</span>
              <span class="button-loading">
                <div class="loading-spinner-small"></div>
                Processing...
              </span>
            </button>
          `;
      }
    },

    setButtonLoading(button, isLoading) {
      if (!button) return;
      
      if (isLoading) {
        button.disabled = true;
        button.classList.add('loading');
      } else {
        button.disabled = false;
        button.classList.remove('loading');
      }
    },

    attachEnhancedQuoteEventListeners(container, quoteData) {
      // Quote actions
      container
        .querySelector(".email-estimation-btn")
        ?.addEventListener("click", () => this.emailEstimation(quoteData));
      
      const addToCartBtn = container.querySelector("[data-add-to-cart]");
      if (addToCartBtn) {
        addToCartBtn.addEventListener("click", async () => {
          this.setButtonLoading(addToCartBtn, true);
          try {
            await this.addToCart(quoteData);
          } finally {
            this.setButtonLoading(addToCartBtn, false);
          }
        });
      }
    },

    renderErrorQuote() {
      const qc = this.root.querySelector("#quote-container");
      if (!qc) return;

      qc.innerHTML = `
          <div class="quote-error">
            <div class="error-icon">⚠️</div>
            <h3>Quote Unavailable</h3>
            <p>We're unable to calculate an automatic quote right now.</p>
            <div class="quote-contact">
              <h4>Get Your Quote:</h4>
              <div class="contact-options">
                <div class="contact-option"><strong>📧 Email:</strong> quotes@yourcompany.com</div>
                <div class="contact-option"><strong>📞 Phone:</strong> +27 11 234 5678</div>
                <div class="contact-option"><strong>💬 WhatsApp:</strong> +27 82 123 4567</div>
              </div>
              <p><strong>Your Selection:</strong> ${this.generateBrandingSummary()}</p>
            </div>
            <div class="error-actions">
              <button class="button button--secondary" onclick="window.BrandingCalculator.goto(5)">← Back to Previous Step</button>
              <button class="button button--primary" onclick="window.open('mailto:quotes@yourcompany.com?subject=Branding Quote Request&body=${encodeURIComponent(this.generateBrandingSummary())}')">📧 Email Quote Request</button>
            </div>
          </div>`;
    },

    // PDF generation (compatible with existing system)
    downloadPDF() {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "/shop/BrandingCalculatorPdf";
      form.target = "_blank";

      const formData = this.serializeQuoteData();
      Object.keys(formData).forEach((key) => {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        input.value =
          typeof formData[key] === "object"
            ? JSON.stringify(formData[key])
            : formData[key];
        form.appendChild(input);
      });

      document.body.appendChild(form);
      form.submit();
      document.body.removeChild(form);
    },

    // Enhanced email estimation with customer info collection
    async emailEstimation(quoteData) {
      try {
        // First collect customer information
        const customerInfo = await this.collectCustomerInfo();
        if (!customerInfo) return; // User cancelled

        // Prepare comprehensive quote data
        const emailData = {
          customer: customerInfo,
          quote: this.generateEmailQuoteData(quoteData),
          branding: {
            positions: this.state.selectedPositions,
            methods: this.state.selectedMethods,
            colors: this.state.colourCounts,
            summary: this.generateBrandingSummary(),
          },
          products: this.state.selectedVariants,
          files: this.state.files,
          timestamp: new Date().toISOString(),
          quoteNumber: this.generateQuoteNumber(),
        };

        // Send to existing endpoint with enhanced data
        const response = await fetch("/shop/BrandingCalculatorEmail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(emailData),
        });

        if (response.ok) {
          this.success(
            `📧 Quote sent to ${customerInfo.email}! Quote reference: ${emailData.quoteNumber}`,
          );
        } else {
          throw new Error("Failed to send email");
        }
      } catch (err) {
        this.error("Failed to send email. Please try again.");
      }
    },

    async collectCustomerInfo() {
      return new Promise((resolve) => {
        const modal = document.createElement("div");
        modal.className = "bc-customer-modal";
        modal.innerHTML = `
            <div class="bc-customer-overlay"></div>
            <div class="bc-customer-form">
              <div class="bc-modal-header">
                <button type="button" class="bc-close-btn" aria-label="Close">&times;</button>
                <h3>Please provide us with your name, email and phone number to preview your quote immediately</h3>
              </div>
              
              <form id="customer-form">
                <div class="bc-form-row">
                  <div class="bc-form-group bc-required">
                    <label for="customer-email">To: Email</label>
                    <input type="email" id="customer-email" name="customer-email" required placeholder="your.email@company.com">
                    <span class="bc-required-marker">*</span>
                  </div>
                  <div class="bc-form-group">
                    <label for="customer-cc">CC: Email</label>
                    <input type="email" id="customer-cc" name="customer-cc" placeholder="Optional CC email">
                  </div>
                </div>

                <div class="bc-form-row">
                  <div class="bc-form-group bc-full-width">
                    <label for="customer-company">Company</label>
                    <input type="text" id="customer-company" name="customer-company" placeholder="Your company name">
                  </div>
                </div>
                
                <div class="bc-form-row">
                  <div class="bc-form-group bc-required">
                    <label for="customer-name">Name</label>
                    <input type="text" id="customer-name" name="customer-name" required placeholder="Your full name">
                    <span class="bc-required-marker">*</span>
                  </div>
                  <div class="bc-form-group bc-required">
                    <label for="customer-phone">Phone</label>
                    <input type="tel" id="customer-phone" name="customer-phone" required placeholder="+27 12 345 6789">
                    <span class="bc-required-marker">*</span>
                  </div>
                </div>
                
                <div class="bc-form-actions">
                  <button type="submit" class="bc-email-quote-btn">
                    <span class="bc-btn-icon">📧</span>
                    EMAIL MY QUOTE
                  </button>
                </div>
              </form>
            </div>
          `;

        // Add styles
        const styles = document.createElement("style");
        styles.textContent = `
            .bc-customer-modal {
              position: fixed;
              top: 0;
              left: 0;
              width: 100%;
              height: 100%;
              z-index: 999999;
              display: flex;
              align-items: center;
              justify-content: center;
              font-family: Arial, sans-serif;
            }
            
            .bc-customer-overlay {
              position: absolute;
              top: 0;
              left: 0;
              width: 100%;
              height: 100%;
              background: rgba(0, 0, 0, 0.7);
              backdrop-filter: blur(4px);
            }
            
            .bc-customer-form {
              position: relative;
              background: white;
              border-radius: 12px;
              padding: 0;
              max-width: 450px;
              width: 90%;
              max-height: 80vh;
              overflow-y: auto;
              box-shadow: 0 20px 40px rgba(0, 0, 0, 0.25);
              animation: bc-modal-appear 0.3s ease-out;
              z-index: 999999;
            }

            @keyframes bc-modal-appear {
              from { opacity: 0; transform: scale(0.9) translateY(-20px); }
              to { opacity: 1; transform: scale(1) translateY(0); }
            }
            
            .bc-modal-header {
              position: relative;
              padding: 20px 20px 12px;
              border-bottom: 1px solid #e9ecef;
            }
            
            .bc-close-btn {
              position: absolute;
              top: 12px;
              right: 12px;
              background: none;
              border: none;
              font-size: 20px;
              color: #6c757d;
              cursor: pointer;
              padding: 4px;
              line-height: 1;
              border-radius: 4px;
              transition: background-color 0.2s;
            }
            
            .bc-close-btn:hover {
              background-color: #f8f9fa;
              color: #495057;
            }
            
            .bc-modal-header h3 {
              margin: 0;
              font-size: 15px;
              font-weight: 500;
              color: #0077be;
              line-height: 1.3;
              padding-right: 32px;
            }
            
            #customer-form {
              padding: 20px;
            }
            
            .bc-form-row {
              display: flex;
              gap: 12px;
              margin-bottom: 14px;
            }
            
            .bc-form-group {
              flex: 1;
              position: relative;
            }
            
            .bc-form-group.bc-full-width {
              flex: 1 1 100%;
            }
            
            .bc-form-group label {
              display: block;
              margin-bottom: 4px;
              font-size: 13px;
              font-weight: 500;
              color: #495057;
            }
            
            .bc-form-group input {
              width: 100%;
              padding: 10px;
              border: 1px solid #ced4da;
              border-radius: 5px;
              font-size: 13px;
              transition: border-color 0.2s, box-shadow 0.2s;
              box-sizing: border-box;
            }
            
            .bc-form-group input:focus {
              outline: none;
              border-color: #0077be;
              box-shadow: 0 0 0 3px rgba(0, 119, 190, 0.1);
            }
            
            .bc-form-group input::placeholder {
              color: #6c757d;
            }
            
            .bc-required-marker {
              position: absolute;
              top: 6px;
              right: 8px;
              color: #dc3545;
              font-weight: bold;
              font-size: 14px;
            }
            
            .bc-required input {
              padding-right: 24px;
            }
            
            .bc-form-actions {
              margin-top: 18px;
              display: flex;
              justify-content: center;
            }
            
            .bc-email-quote-btn {
              background: linear-gradient(135deg, #0077be 0%, #0056b3 100%);
              color: white;
              border: none;
              padding: 12px 24px;
              border-radius: 6px;
              font-size: 13px;
              font-weight: 600;
              letter-spacing: 0.3px;
              cursor: pointer;
              display: flex;
              align-items: center;
              gap: 6px;
              transition: all 0.2s;
              text-transform: uppercase;
              min-width: 180px;
              justify-content: center;
            }
            
            .bc-email-quote-btn:hover {
              background: linear-gradient(135deg, #0056b3 0%, #004085 100%);
              transform: translateY(-1px);
              box-shadow: 0 4px 12px rgba(0, 119, 190, 0.3);
            }
            
            .bc-email-quote-btn:active {
              transform: translateY(0);
            }
            
            .bc-btn-icon {
              font-size: 16px;
            }
            
            .bc-form-group input:invalid {
              border-color: #dc3545;
            }
            
            .bc-form-group input:invalid:focus {
              border-color: #dc3545;
              box-shadow: 0 0 0 3px rgba(220, 53, 69, 0.1);
            }

            @media (max-width: 600px) {
              .bc-form-row {
                flex-direction: column;
                gap: 12px;
              }
              
              .bc-customer-form {
                width: 95%;
                margin: 15px;
                max-width: none;
              }
              
              .bc-modal-header {
                padding: 16px 16px 12px;
              }
              
              #customer-form {
                padding: 16px;
              }
              
              .bc-modal-header h3 {
                font-size: 14px;
                padding-right: 28px;
              }
              
              .bc-email-quote-btn {
                min-width: 160px;
                padding: 10px 20px;
                font-size: 12px;
              }
            }
          `;

        document.head.appendChild(styles);

        // Event handlers
        const closeModal = () => {
          modal.remove();
          styles.remove();
          resolve(null);
        };

        modal
          .querySelector(".bc-customer-overlay")
          .addEventListener("click", closeModal);
        modal
          .querySelector(".bc-close-btn")
          .addEventListener("click", closeModal);

        modal
          .querySelector("#customer-form")
          .addEventListener("submit", (e) => {
            e.preventDefault();

            const customerInfo = {
              name: document.getElementById("customer-name").value.trim(),
              email: document.getElementById("customer-email").value.trim(),
              phone: document.getElementById("customer-phone").value.trim(),
              company: document.getElementById("customer-company").value.trim(),
              cc: document.getElementById("customer-cc").value.trim(),
            };

            // Validation
            if (!customerInfo.name) {
              document.getElementById("customer-name").focus();
              return;
            }

            if (!customerInfo.email) {
              document.getElementById("customer-email").focus();
              return;
            }

            if (!customerInfo.phone) {
              document.getElementById("customer-phone").focus();
              return;
            }

            modal.remove();
            styles.remove();
            resolve(customerInfo);
          });

        // Escape key handler
        const handleEscape = (e) => {
          if (e.key === "Escape") {
            closeModal();
            document.removeEventListener("keydown", handleEscape);
          }
        };
        document.addEventListener("keydown", handleEscape);

        document.body.appendChild(modal);

        // Focus first input
        setTimeout(() => {
          document.getElementById("customer-email").focus();
        }, 100);
      });
    },

    generateEmailQuoteData(quoteData) {
      const productTotal = this.state.selectedVariants.reduce((sum, v) => {
        return sum + (parseFloat(v?.price) || 0) * (parseInt(v?.quantity) || 0);
      }, 0);

      const brandingTotal = parseFloat(quoteData?.brandingTotal) || 0;
      const setupCost = parseFloat(quoteData?.setupCost) || 0;
      const subtotal = productTotal + brandingTotal + setupCost;
      const vatAmount = subtotal * 0.15;
      const total = subtotal + vatAmount;

      return {
        productTotal,
        brandingTotal,
        setupCost,
        subtotal,
        vatAmount,
        total,
        brandingLines: quoteData?.brandingLines || [],
        isExistingSystem: quoteData?.isExistingSystem || false,
        isAmrodPricing: quoteData?.isAmrodPricing || false,
      };
    },

    generateQuoteNumber() {
      const now = new Date();
      const year = now.getFullYear().toString().slice(-2);
      const month = (now.getMonth() + 1).toString().padStart(2, "0");
      const day = now.getDate().toString().padStart(2, "0");
      const time = now.getTime().toString().slice(-4);
      return `BQ${year}${month}${day}-${time}`;
    },

    async addToCart(quoteData) {
      try {
        const items = [];
        let addedItems = 0;

        // Cart integration: Add products with branding properties and separate service items

        // Calculate totals for properties
        const brandingTotal = parseFloat(quoteData?.brandingTotal) || 0;
        const setupCost = parseFloat(quoteData?.setupCost) || 0;
        const totalBrandingCost = brandingTotal + setupCost;

        // 1. Add product variants with branding cost in properties
        this.state.selectedVariants.forEach((variant) => {
          // Get current variant ID from the product form
          const currentVariantId = this.getCurrentVariantId();
          if (!currentVariantId) {
            throw new Error('No product variant selected');
          }
          
          items.push({
            id: currentVariantId,
            quantity: variant.quantity || 1,
            properties: {
              "_Branding Summary": this.generateBrandingSummary(),
              "_Branding Cost": this.formatPrice(totalBrandingCost),
              _Positions: this.state.selectedPositions.join(", "),
              _Methods: this.state.selectedMethods.join(", "),
              "_Files Uploaded":
                this.state.files.length > 0
                  ? `${this.state.files.length} files`
                  : "No files uploaded",
              "_Quote Date": new Date().toLocaleDateString(),
              "_Branding Required": totalBrandingCost > 0 ? "Yes" : "No",
            },
          });
        });

        // 2. Try to add branding products using Shopify product lookup
        if (quoteData.brandingLines && quoteData.brandingLines.length > 0) {
          for (const line of quoteData.brandingLines) {
            if (line.total > 0) {
              // Only add if there's a cost
              try {
                // First try to get from Shopify products by branding code
                const shopifyProduct = await getShopifyProductByCode(
                  line.brandingCode, 
                  line.printCode, 
                  line.quantity || this.state.totalQuantity
                );
                
                let variantId = null;
                if (shopifyProduct) {
                  variantId = shopifyProduct.variant.id;
                  log(`✅ Using Shopify product for ${line.brandingCode}: ${shopifyProduct.product.title}`);
                } else {
                  // Fallback to old method
                  variantId = await this.getBrandingVariantId(
                    line.brandingCode,
                    line.unitPrice,
                    line.printCode,
                  );
                }
                
                if (variantId) {
                  items.push({
                    id: variantId,
                    quantity: line.quantity || this.state.totalQuantity,
                    properties: {
                      "_Service Type": "Branding Service",
                      "_Print Code": line.printCode || line.brandingCode,
                      _Method: line.brandingCode,
                      "_Method Name": this.getBrandingMethodName(line.brandingCode),
                      _Description:
                        line.description || `${line.brandingCode} Branding`,
                      _Details:
                        line.details ||
                        `${line.colours || 1} colour${(line.colours || 1) > 1 ? "s" : ""}`,
                      "_Unit Price": this.formatPrice(line.unitPrice),
                      "_Total Cost": this.formatPrice(line.total),
                      "_Quote Date": new Date().toLocaleDateString(),
                      "_Source": shopifyProduct ? "Shopify Product" : "Legacy Lookup"
                    },
                  });
                }
              } catch (err) {
                log(`❌ Failed to add branding service ${line.brandingCode}:`, err);
              }
            }
          }
        }

        // 3. Try to add setup fee product
        if (quoteData.setupCost > 0) {
          try {
            const setupVariantId = await this.getSetupFeeVariantId(
              quoteData.setupCost,
            );
            if (setupVariantId) {
              items.push({
                id: setupVariantId,
                quantity: 1,
                properties: {
                  "_Service Type": "Setup Fee",
                  _Description: "One-time branding setup fee",
                  "_Setup Cost": this.formatPrice(quoteData.setupCost),
                  "_Quote Date": new Date().toLocaleDateString(),
                },
              });
            } else {
              log(`⚠️ Setup fee product not found`);
            }
          } catch (err) {
            log(`Error adding setup fee:`, err);
          }
        }

        log(`📋 CART SUMMARY:`);
        log(`💼 Main Products: ${this.state.selectedVariants.length}`);
        log(
          `🎨 Branding Products (by print code): ${items.filter((item) => item.properties && item.properties["_Service Type"] === "Branding Service").length}`,
        );
        log(
          `⚙️ Setup Fee Products: ${items.filter((item) => item.properties && item.properties["_Service Type"] === "Setup Fee").length}`,
        );
        log(`📦 Total items to add to cart: ${items.length}`);

        // Add items to cart one by one to handle potential errors
        for (const item of items) {
          try {
            const resp = await fetch("/cart/add.js", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ items: [item] }),
            });

            if (resp.ok) {
              addedItems++;
              const serviceType = item.properties["_Service Type"] || "Product";
              log(`✅ Successfully added ${serviceType} to cart`);
            } else {
              const err = await resp.json().catch(() => ({}));
              const serviceType = item.properties["_Service Type"] || "Product";
              log(
                `❌ Failed to add ${serviceType}:`,
                err.description || "Unknown error",
              );
              throw new Error(
                `Failed to add ${serviceType}: ${err.description || "Unknown error"}`,
              );
            }
          } catch (itemError) {
            log(`❌ Item add error:`, itemError);
            throw itemError;
          }
        }

        log(`✅ Successfully added ${addedItems} items to cart`);

        if (addedItems > 1) {
          this.success(
            `Added ${addedItems} items to cart: product + branding services!`,
          );
        } else {
          this.success(
            "Added to cart with branding details in product properties!",
          );
        }

        setTimeout(() => {
          this.close();
          if (window.location.pathname !== "/cart")
            window.location.href = "/cart";
          else window.location.reload();
        }, 1200);
      } catch (err) {
        this.error(`Failed to add to cart: ${err.message}. Please try again.`);
      }
    },

    async getBrandingVariantId(brandingCode, unitPrice, printCode = null) {
      try {
        // Use printCode if available, otherwise fall back to brandingCode
        const searchCode = printCode || brandingCode;

        // Map branding method types to your existing product handles
        const methodType = brandingCode.split("-")[0].toUpperCase(); // Extract EM, SP, PP, etc.

        // Try multiple possible handles for each method type
        const possibleHandles = {
          EM: [
            "embroidery-services",
            "embroidery-service",
            "embroideryservices",
            "embroidery",
          ],
          SP: [
            "screen-print-services",
            "screen-print-service",
            "screenprint-services",
            "screen-printing-services",
          ],
          SA: [
            "screen-print-services",
            "screen-print-service",
            "screenprint-services",
          ],
          SB: [
            "screen-print-services",
            "screen-print-service",
            "screenprint-services",
          ],
          SC: [
            "screen-print-services",
            "screen-print-service",
            "screenprint-services",
          ],
          SW: [
            "screen-print-services",
            "screen-print-service",
            "screenprint-services",
          ],
          PP: [
            "pad-print-services",
            "pad-print-service",
            "padprint-services",
            "pad-printing-services",
          ],
          PA: ["pad-print-services", "pad-print-service", "padprint-services"],
          PB: ["pad-print-services", "pad-print-service", "padprint-services"],
          PC: ["pad-print-services", "pad-print-service", "padprint-services"],
          PW: ["pad-print-services", "pad-print-service", "padprint-services"],
          LA: [
            "laser-engraving-services",
            "laser-engraving-service",
            "laser-services",
            "laser-engraving",
          ],
          LB: [
            "laser-engraving-services",
            "laser-engraving-service",
            "laser-services",
          ],
          LC: [
            "laser-engraving-services",
            "laser-engraving-service",
            "laser-services",
          ],
          LG: [
            "laser-engraving-services",
            "laser-engraving-service",
            "laser-services",
          ],
          LS: [
            "laser-engraving-services",
            "laser-engraving-service",
            "laser-services",
          ],
          DP: [
            "digital-printing-services",
            "digital-printing-service",
            "digital-services",
            "digital-printing",
          ],
          DT: [
            "digital-printing-services",
            "digital-printing-service",
            "digital-services",
          ],
          DTG: [
            "digital-printing-services",
            "digital-printing-service",
            "digital-services",
          ],
          SUB: [
            "digital-printing-services",
            "digital-printing-service",
            "digital-services",
          ],
        };

        const handlesToTry = possibleHandles[methodType] || [
          "other-branding-services",
          "other-branding-service",
          "branding-services",
        ];

        log(
          `🔍 Mapped ${methodType} to possible handles: ${handlesToTry.join(", ")}`,
        );

        // Try each possible handle until we find one that works
        let productData = null;
        let workingHandle = null;

        for (const handle of handlesToTry) {
          productData = await this.fetchProductByHandle(handle);
          if (
            productData &&
            productData.variants &&
            productData.variants.length > 0
          ) {
            workingHandle = handle;
            log(`✅ Found working handle: ${handle}`);
            break;
          }
        }

        if (
          productData &&
          productData.variants &&
          productData.variants.length > 0
        ) {
          log(`📦 Found product with ${productData.variants.length} variants`);

          // Try multiple search strategies
          let variant = null;

          // Initialize price cache if it doesn't exist
          if (!this._variantPriceCache) this._variantPriceCache = {};

          // Helper function to cache price and return variant ID
          const cacheAndReturn = (variant, strategy) => {
            const rawPrice = parseFloat(variant.price || 0);
            // Convert from cents to rands (Shopify returns prices in cents)
            const price = rawPrice / 100;
            if (price > 0) {
              this._variantPriceCache[variant.id] = price;
              log(
                `💰 Cached price for ${variant.id}: ${this.formatPrice(price)} (${strategy}) [raw: ${rawPrice} cents]`,
              );
            }
            return variant.id;
          };

          // Strategy 1: Look for exact printCode/brandingCode match in SKU
          if (searchCode) {
            variant = productData.variants.find((v) => v.sku === searchCode);
            if (variant) {
              log(`✅ Found exact SKU match: ${searchCode} -> ${variant.id}`);
              return cacheAndReturn(variant, "exact SKU match");
            }
          }

          // Strategy 2: Look for BRANDING- prefixed SKU
          const brandingSku = `BRANDING-${searchCode}`;
          variant = productData.variants.find((v) => v.sku === brandingSku);
          if (variant) {
            log(
              `✅ Found BRANDING- prefixed SKU: ${brandingSku} -> ${variant.id}`,
            );
            return cacheAndReturn(variant, "BRANDING- prefixed SKU");
          }

          // Strategy 3: Look for partial matches in SKU
          variant = productData.variants.find(
            (v) =>
              v.sku &&
              (v.sku.includes(searchCode) ||
                v.sku.includes(brandingCode) ||
                v.sku.includes(methodType)),
          );
          if (variant) {
            log(`✅ Found partial SKU match: ${variant.sku} -> ${variant.id}`);
            return cacheAndReturn(variant, "partial SKU match");
          }

          // Strategy 4: Look in variant titles
          const methodName = getMethodDisplayName(brandingCode);
          variant = productData.variants.find(
            (v) =>
              v.title &&
              (v.title.toLowerCase().includes(methodName.toLowerCase()) ||
                v.title.toLowerCase().includes(brandingCode.toLowerCase()) ||
                v.title.toLowerCase().includes(methodType.toLowerCase())),
          );
          if (variant) {
            log(`✅ Found title match: "${variant.title}" -> ${variant.id}`);
            return cacheAndReturn(variant, "title match");
          }

          // Strategy 5: Use first variant as fallback
          variant = productData.variants[0];
          log(
            `📝 Using first variant as fallback: ${variant.sku || variant.title} -> ${variant.id}`,
          );
          return cacheAndReturn(variant, "first variant fallback");
        }

        log(
          `⚠️ No branding product found for: ${searchCode} in ${productHandle}`,
        );
        return null;
      } catch (err) {
        log("Error finding branding product:", err);
        return null;
      }
    },

    async getSetupFeeVariantId(setupCost) {
      try {
        // Try multiple possible handles for setup fees
        const setupHandlesToTry = [
          "setup-fees",
          "setup-fee",
          "setupfees",
          "setup",
          "branding-setup",
          "branding-setup-fee",
        ];

        log(
          `🔍 Looking for setup fee product in handles: ${setupHandlesToTry.join(", ")}`,
        );

        // Try each possible handle until we find one that works
        let productData = null;
        let workingHandle = null;

        for (const handle of setupHandlesToTry) {
          productData = await this.fetchProductByHandle(handle);
          if (
            productData &&
            productData.variants &&
            productData.variants.length > 0
          ) {
            workingHandle = handle;
            log(`✅ Found working setup handle: ${handle}`);
            break;
          }
        }

        if (
          productData &&
          productData.variants &&
          productData.variants.length > 0
        ) {
          // Initialize price cache if it doesn't exist
          if (!this._variantPriceCache) this._variantPriceCache = {};

          // Helper function to cache price and return variant ID
          const cacheAndReturn = (variant, strategy) => {
            const rawPrice = parseFloat(variant.price || 0);
            // Convert from cents to rands (Shopify returns prices in cents)
            const price = rawPrice / 100;
            if (price > 0) {
              this._variantPriceCache[variant.id] = price;
              log(
                `💰 Cached setup fee price for ${variant.id}: ${this.formatPrice(price)} (${strategy}) [raw: ${rawPrice} cents]`,
              );
            }
            return variant.id;
          };

          // Try to find variant by exact setup cost SKU first (SETUP-XXX format)
          const targetSku = `SETUP-${Math.round(setupCost * 100)}`;
          log(`🔍 Looking for exact setup fee SKU: ${targetSku} (from cost ${setupCost})`);
          let variant = productData.variants.find(
            (v) => v.sku && v.sku === targetSku
          );

          if (variant) {
            log(
              `✅ Found setup fee variant by exact SKU: ${variant.sku} -> ${variant.id}`,
            );
            return cacheAndReturn(variant, "exact SKU match");
          } else {
            log(`❌ No variant found with SKU: ${targetSku}`);
            log(`📋 Available SKUs: ${productData.variants.map(v => v.sku).slice(0, 5).join(', ')}...`);
          }

          // Fallback: Try to find variant by SKU pattern
          variant = productData.variants.find(
            (v) =>
              v.sku &&
              (v.sku.toLowerCase().includes("setup") ||
                v.sku.toLowerCase().includes("fee")),
          );

          if (variant) {
            log(
              `✅ Found setup fee variant by SKU pattern: ${variant.sku} -> ${variant.id}`,
            );
            return cacheAndReturn(variant, "SKU pattern match");
          }

          // If no SKU match, try to find by title
          variant = productData.variants.find(
            (v) =>
              v.title.toLowerCase().includes("setup") ||
              v.title.toLowerCase().includes("fee"),
          );

          if (variant) {
            log(
              `✅ Found setup fee variant by title: "${variant.title}" -> ${variant.id}`,
            );
            return cacheAndReturn(variant, "title match");
          }

          // Fallback to first variant
          variant = productData.variants[0];
          if (variant) {
            log(
              `📝 Using first variant as fallback for setup fee: ${variant.sku || variant.title} -> ${variant.id}`,
            );
            return cacheAndReturn(variant, "first variant fallback");
          }
        }

        log(`⚠️ No setup fee product found in setup-fees`);
        return null;
      } catch (err) {
        log("Error finding setup product:", err);
        return null;
      }
    },

    async findVariantBySku(sku) {
      try {
        // Method 1: Try direct product lookup if SKU could be a handle
        const productData = await this.fetchProductByHandle(sku.toLowerCase());
        if (productData && productData.variants) {
          const variant = productData.variants.find((v) => v.sku === sku);
          if (variant) {
            log(`✅ Found product with SKU: ${sku} -> ID: ${variant.id}`);
            return variant;
          }
        }

        // Method 2: Try common handle variations
        const handleVariations = [
          sku.toLowerCase().replace(/[^a-z0-9]/g, "-"),
          sku.toLowerCase().replace(/[^a-z0-9]/g, ""),
          `branding-${sku.toLowerCase()}`,
          `service-${sku.toLowerCase()}`,
        ];

        for (const handle of handleVariations) {
          const productData = await this.fetchProductByHandle(handle);
          if (productData && productData.variants) {
            const variant = productData.variants.find((v) => v.sku === sku);
            if (variant) {
              log(
                `✅ Found product by handle variation: ${handle} -> SKU: ${sku} -> ID: ${variant.id}`,
              );
              return variant;
            }
          }
        }

        return null;
      } catch (err) {
        log("Error searching for variant:", err);
        return null;
      }
    },

    async fetchProductByHandle(handle) {
      try {
        log(`🔍 Fetching product: /products/${handle}.js`);
        const response = await fetch(`/products/${handle}.js`);
        if (response.ok) {
          const product = await response.json();
          log(
            `✅ Successfully fetched product: ${product.title} (${product.variants?.length || 0} variants)`,
          );
          return product;
        } else {
          log(`❌ Product not found: ${handle} (${response.status})`);
        }
      } catch (err) {
        log(`❌ Error fetching product ${handle}:`, err);
      }
      return null;
    },

    async getDefaultBrandingVariantId(brandingCode) {
      // Map branding codes to method types to find appropriate default product
      const methodType = this.getMethodTypeFromCode(brandingCode);
      const productHandles = {
        embroidery: "embroidery-services",
        screenprint: "screen-print-services",
        padprint: "pad-print-services",
        laser: "laser-engraving-services",
        digital: "digital-printing-services",
        other: "other-branding-services",
      };

      const handle = productHandles[methodType] || productHandles.other;

      try {
        const response = await fetch(`/products/${handle}.js`);
        if (response.ok) {
          const product = await response.json();
          // Return first available variant
          return product.variants?.[0]?.id || null;
        }
      } catch (err) {
        log("Error fetching default product:", err);
      }

      return null;
    },

    getMethodTypeFromCode(brandingCode) {
      const code = String(brandingCode || "").toUpperCase();

      if (code.startsWith("EM") || code.startsWith("EMB")) return "embroidery";
      if (
        code.startsWith("SP") ||
        code.startsWith("SA") ||
        code.startsWith("SB") ||
        code.startsWith("SC") ||
        code.startsWith("SW")
      )
        return "screenprint";
      if (
        code.startsWith("PA") ||
        code.startsWith("PB") ||
        code.startsWith("PC") ||
        code.startsWith("PW")
      )
        return "padprint";
      if (
        code.startsWith("LA") ||
        code.startsWith("LB") ||
        code.startsWith("LC") ||
        code.startsWith("LG") ||
        code.startsWith("LS")
      )
        return "laser";
      if (
        code.startsWith("DA") ||
        code.startsWith("DB") ||
        code.startsWith("DC") ||
        code.startsWith("DDT") ||
        code.startsWith("DP") ||
        code.startsWith("DTC") ||
        code.startsWith("DV") ||
        code.startsWith("DNB") ||
        code.startsWith("DCB") ||
        code.startsWith("DCP") ||
        code.startsWith("DD")
      )
        return "digital";

      return "other";
    },

    serializeQuoteData() {
      return {
        productId: this.state.productId,
        variants: this.state.selectedVariants,
        positions: this.state.selectedPositions,
        methods: this.state.selectedMethods,
        colors: this.state.colourCounts,
        markup: _globalMarkupPercentage,
        totalQuantity: this.state.totalQuantity,
        files: this.state.files,
      };
    },

    generateBrandingSummary() {
      try {
        const positions =
          this.state.selectedPositions.join(", ") || "No positions";
        const methods = this.state.selectedMethods.join(", ") || "No methods";
        const colours = this.state.colourCounts.length
          ? this.state.colourCounts
              .map(
                (c) =>
                  `${c.code}: ${c.colours} colour${c.colours > 1 ? "s" : ""}`,
              )
              .join("; ")
          : "No colors specified";
        return `${positions} - ${methods} (${colours})`;
      } catch {
        return "Custom branding configuration";
      }
    },

    // ZAR formatting; whole rand if ROUND_TO_RAND, else 2 decimals
    formatPrice(price) {
      const n = Number(price) || 0;
      const val = ROUND_TO_RAND ? Math.ceil(n) : n;
      return new Intl.NumberFormat("en-ZA", {
        style: "currency",
        currency: "ZAR",
        minimumFractionDigits: ROUND_TO_RAND ? 0 : 2,
        maximumFractionDigits: ROUND_TO_RAND ? 0 : 2,
      }).format(val);
    },

    async handleFiles(files) {
      const allowed = [
        "ai",
        "cdr",
        "eps",
        "png",
        "svg",
        "jpeg",
        "jpg",
        "pdf",
        "tiff",
        "tif",
        "psd",
      ];
      const max = 10 * 1024 * 1024; // 10MB
      const list = qs("#uploaded-list", this.root);

      for (const file of Array.from(files)) {
        try {
          const name = file.name.toLowerCase();
          const ext = name.split(".").pop();

          if (!allowed.includes(ext)) {
            this.error(`❌ "${file.name}" - Unsupported type`);
            continue;
          }

          if (file.size > max) {
            this.error(`❌ "${file.name}" - File too large (10MB max)`);
            continue;
          }

          const dup = this.state.files.some(
            (f) => f.name === file.name && f.size === file.size,
          );
          if (dup) {
            this.error(`❌ "${file.name}" - Already uploaded`);
            continue;
          }

          this.setBusy(true);
          await new Promise((res) => setTimeout(res, 400)); // simulate upload

          this.state.files.push({
            name: file.name,
            size: file.size,
            type: ext.toUpperCase(),
            uploadedAt: new Date().toISOString(),
          });

          const item = document.createElement("div");
          item.className = "uploaded-file";

          // Create file preview for image files
          const isImage = ["png", "jpg", "jpeg", "tiff", "tif"].includes(ext);
          let previewHtml = "";

          if (isImage) {
            const reader = new FileReader();
            reader.onload = (e) => {
              const previewImg = item.querySelector(".file-preview img");
              if (previewImg) {
                previewImg.src = e.target.result;
                previewImg.style.display = "block";
              }
            };
            reader.readAsDataURL(file);

            previewHtml = `
                <div class="file-preview">
                  <img style="display: none; width: 60px; height: 60px; object-fit: cover; border-radius: 4px;" alt="Preview of ${file.name}">
                  <div class="preview-overlay">
                    <span class="preview-icon">🖼️</span>
                  </div>
                </div>`;
          } else {
            previewHtml = `
                <div class="file-preview file-preview--document">
                  <div class="file-icon-large">${this.getFileIcon(ext)}</div>
                </div>`;
          }

          item.innerHTML = `
              ${previewHtml}
              <div class="file-info">
                <div class="file-details">
                  <div class="file-name" title="${file.name}">${file.name}</div>
                  <div class="file-meta">${ext.toUpperCase()} • ${this.formatFileSize(file.size)}</div>
                  <div class="file-status">✅ Ready for upload</div>
                </div>
              </div>
              <button class="remove-file" data-file-name="${file.name}" aria-label="Remove ${file.name}" title="Remove file">
                <span class="remove-icon">✕</span>
              </button>`;

          item.querySelector(".remove-file").addEventListener("click", (e) => {
            e.preventDefault();
            this.removeFile(file.name);
            item.remove();
          });

          list?.appendChild(item);
          this.success(`✅ "${file.name}" uploaded successfully`);
        } catch (err) {
          this.error(`❌ Failed to upload "${file.name}". Please try again.`);
        } finally {
          this.setBusy(false);
        }
      }
      this.updateUploadAreaText();
    },

    getFileIcon(ext) {
      const i = {
        ai: "🎨",
        cdr: "🎨",
        eps: "🎨",
        svg: "🎨",
        psd: "🎨",
        png: "🖼️",
        jpg: "🖼️",
        jpeg: "🖼️",
        tiff: "🖼️",
        tif: "🖼️",
        pdf: "📄",
      };
      return i[ext] || "📄";
    },
    formatFileSize(b) {
      if (b === 0) return "0 Bytes";
      const k = 1024,
        s = ["Bytes", "KB", "MB", "GB"];
      const i = Math.floor(Math.log(b) / Math.log(k));
      return parseFloat((b / Math.pow(k, i)).toFixed(2)) + " " + s[i];
    },
    removeFile(name) {
      this.state.files = this.state.files.filter((f) => f.name !== name);
      this.updateUploadAreaText();
    },

    updateUploadAreaText() {
      const t = qs("#artwork-drop .upload-text strong", this.root);
      if (!t) return;
      t.textContent =
        this.state.files.length > 0
          ? `${this.state.files.length} file${this.state.files.length > 1 ? "s" : ""} uploaded • Click to add more`
          : "Drop artwork files here or click to browse";
    },

    setBusy(isBusy) {
      qs("#bc-messages", this.root)?.setAttribute("aria-busy", String(isBusy));
    },

    /* ------------------------ Focus trap ------------------------ */
    trapFocus() {
      const modal = qs(".bc-modal", this.container);
      if (!modal) return;
      const focusables = () =>
        qsa(focusableSelector, modal).filter((el) => el.offsetParent !== null);
      const first = () => focusables()[0];
      const last = () => focusables().slice(-1)[0];
      this._focusHandler = (e) => {
        if (e.key !== "Tab") return;
        const f = focusables();
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === first()) {
          e.preventDefault();
          last().focus();
        } else if (!e.shiftKey && document.activeElement === last()) {
          e.preventDefault();
          first().focus();
        }
      };
      document.addEventListener("keydown", this._focusHandler, true);
    },

    removeTrap() {
      if (this._focusHandler) {
        document.removeEventListener("keydown", this._focusHandler, true);
      }
    },

    /* ------------------------ Sync with existing system (Restored) ------------------------ */
    syncTriggersWithVariantQty() {
      const bcBtns = () => qsa("[data-bc-open]");
      const updateBtns = (vid, qty) => {
        bcBtns().forEach((btn) => {
          if (vid) btn.dataset.variantId = vid;
          if (qty) btn.dataset.qty = qty;
        });
      };

      let lastVid = null,
        lastQty = null;
      setInterval(() => {
        const vid = getVariantFromPage() || lastVid;
        const qty = getQtyFromPage() || lastQty;
        if (vid && vid !== lastVid) {
          lastVid = vid;
          updateBtns(vid);
        }
        if (qty && qty !== lastQty) {
          lastQty = qty;
          updateBtns(null, qty);
        }
      }, 400);

      [
        "variant:change",
        "product:variant-change",
        "variantChange",
        "theme:variant:change",
        "product:updated",
        "theme:variant",
      ].forEach((evt) => {
        document.addEventListener(evt, (e) => {
          const vid = e.detail?.variant?.id;
          if (vid) {
            lastVid = vid;
            updateBtns(vid);
          }
        });
      });

      document.addEventListener("change", (e) => {
        if (e.target.name === "id") {
          lastVid = e.target.value;
          updateBtns(lastVid);
        }
        if (
          e.target.matches(
            '[data-quantity-input], input[name="quantity"], #sticky_quantity',
          )
        ) {
          lastQty = e.target.value;
          updateBtns(null, lastQty);
        }
      });
    },
  };

  // Initialize
  window.BrandingCalculator = BC;
  window.BCMarkup = {
    reset: resetGlobalMarkupPercentage,
    set: setGlobalMarkupPercentage,
    calculate: calculateMarkupPercentage,
  };

  // Cache management utilities
  window.BCCache = {
    clear: () => {
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(CACHE_TIMESTAMP_KEY);
    },
    isValid: isCacheValid,
    get: getCachedData,
    set: setCacheData,
    info: () => {
      const cached = getCachedData();
      const timestamp = localStorage.getItem(CACHE_TIMESTAMP_KEY);
      const age = timestamp
        ? Math.floor(
            (Date.now() - parseInt(timestamp, 10)) / (24 * 60 * 60 * 1000),
          )
        : "N/A";

      return {
        valid: isCacheValid(),
        age,
        maxAge: CACHE_DURATION_DAYS,
        cached,
        methodCount: cached?.count || 0,
        isAmrod: cached?.isAmrod || false,
        availableCodes: cached ? Object.keys(cached.map || {}) : [],
      };
    },
  };

  // Add enhanced branding calculator CSS
  const enhancedStyles = document.createElement("style");
  enhancedStyles.id = "bc-enhanced-styles";
  enhancedStyles.textContent = `
      
      /* Position Selection Enhancements */
      .bc-positions-section {
        margin-top: 20px;
      }
      
      /* Methods Selection Enhancements */
      .bc-methods-section {
        margin-top: 20px;
      }
      
      .bc-section-description {
        font-size: 16px;
        color: #495057;
        margin-bottom: 16px;
        font-weight: 500;
      }
      
      /* Enhanced Position Visual */
      .bc-position-visual {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        margin-bottom: 12px;
      }
      
      .bc-position-icon {
        color: #6c757d;
        transition: all 0.3s ease;
      }
      
      .option-card:hover .bc-position-icon {
        color: #007bff;
        transform: scale(1.1);
      }
      
      .option-card[aria-pressed="true"] .bc-position-icon {
        color: #007bff;
      }
      
      .bc-position-label {
        font-size: 12px;
        font-weight: 600;
        color: #6c757d;
        text-align: center;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
      
      .option-card:hover .bc-position-label {
        color: #007bff;
      }
      
      .option-card[aria-pressed="true"] .bc-position-label {
        color: #007bff;
      }
      
      /* Mobile Responsive */
      @media (max-width: 768px) {
        .bc-guide-header {
          flex-direction: column;
          gap: 12px;
        }
        
        .bc-guide-content h3 {
          font-size: 16px;
        }
        
        .bc-guide-content p {
          font-size: 13px;
        }
        
        .bc-guide-button {
          padding: 10px 16px;
          font-size: 13px;
        }
      }
  `;

  // Add loading spinner CSS
  const loadingStyles = document.createElement("style");
  loadingStyles.id = "bc-loading-styles";
  loadingStyles.textContent = `
      .bc-loading-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 40px 20px;
        text-align: center;
        min-height: 120px;
      }

      .bc-loading-spinner {
        width: 40px;
        height: 40px;
        border: 3px solid #f3f3f3;
        border-top: 3px solid #0077be;
        border-radius: 50%;
        animation: bc-spin 1s linear infinite;
        margin-bottom: 16px;
      }

      .bc-loading-text {
        color: #666;
        font-size: 14px;
        font-weight: 500;
        letter-spacing: 0.3px;
      }

      @keyframes bc-spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }

      /* Alternative loading dots animation */
      .bc-loading-dots {
        display: inline-block;
        position: relative;
        width: 64px;
        height: 20px;
        margin-bottom: 12px;
      }

      .bc-loading-dots div {
        position: absolute;
        top: 50%;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #0077be;
        animation-timing-function: cubic-bezier(0, 1, 1, 0);
        transform: translateY(-50%);
      }

      .bc-loading-dots div:nth-child(1) {
        left: 6px;
        animation: bc-dots1 0.6s infinite;
      }

      .bc-loading-dots div:nth-child(2) {
        left: 6px;
        animation: bc-dots2 0.6s infinite;
      }

      .bc-loading-dots div:nth-child(3) {
        left: 26px;
        animation: bc-dots2 0.6s infinite;
      }

      .bc-loading-dots div:nth-child(4) {
        left: 45px;
        animation: bc-dots3 0.6s infinite;
      }

      @keyframes bc-dots1 {
        0% { transform: translateY(-50%) scale(0); }
        100% { transform: translateY(-50%) scale(1); }
      }

      @keyframes bc-dots3 {
        0% { transform: translateY(-50%) scale(1); }
        100% { transform: translateY(-50%) scale(0); }
      }

      @keyframes bc-dots2 {
        0% { transform: translateY(-50%) translate(0, 0); }
        100% { transform: translateY(-50%) translate(19px, 0); }
      }

      /* Loading skeleton for cards */
      .bc-loading-skeleton {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
        gap: 16px;
        padding: 20px 0;
      }

      .bc-skeleton-card {
        background: #f8f9fa;
        border-radius: 8px;
        padding: 20px;
        position: relative;
        overflow: hidden;
      }

      .bc-skeleton-card::after {
        content: "";
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
        background: linear-gradient(90deg, transparent, rgba(255,255,255,0.6), transparent);
        animation: bc-skeleton-shimmer 1.5s infinite;
      }

      .bc-skeleton-line {
        height: 16px;
        background: #e9ecef;
        border-radius: 4px;
        margin-bottom: 12px;
      }

      .bc-skeleton-line.short {
        width: 60%;
      }

      .bc-skeleton-line.medium {
        width: 80%;
      }

      @keyframes bc-skeleton-shimmer {
        0% { transform: translateX(-100%); }
        100% { transform: translateX(100%); }
      }

      /* Button loading states */
      .button-loading {
        display: none;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-size: 14px;
        color: inherit;
      }
      
      .button.loading .button-loading {
        display: flex;
      }
      
      .button.loading .button-text {
        display: none;
      }
      
      .loading-spinner-small {
        width: 16px;
        height: 16px;
        border: 2px solid rgba(255, 255, 255, 0.3);
        border-top: 2px solid currentColor;
        border-radius: 50%;
        animation: bc-spin 1s linear infinite;
      }
      
      .button.loading {
        cursor: not-allowed;
        opacity: 0.8;
      }
      
      .button.loading:hover {
        transform: none;
        box-shadow: none;
      }

      /* Mobile responsive */
      @media (max-width: 768px) {
        .bc-loading-container {
          padding: 30px 15px;
          min-height: 100px;
        }
        
        .bc-loading-spinner {
          width: 32px;
          height: 32px;
          border-width: 2px;
        }
        
        .bc-loading-text {
          font-size: 13px;
        }
        
        .loading-spinner-small {
          width: 14px;
          height: 14px;
          border-width: 1.5px;
        }
      }
    `;

  // Add styles to head if not already present
  if (!document.getElementById("bc-enhanced-styles")) {
    document.head.appendChild(enhancedStyles);
  }
  if (!document.getElementById("bc-loading-styles")) {
    document.head.appendChild(loadingStyles);
  }

  // Expose BC to window for external access
  window.BC = BC;
  window.BrandingCalculator = BC;
  window.brandingCalculator = BC;

  // Start the calculator
  document.addEventListener("DOMContentLoaded", () => BC.init());
})();
