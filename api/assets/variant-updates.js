class VariantUpdater {
  constructor() {
    this.init();
  }

  init() {
    // Listen for variant changes on all product forms
    document.addEventListener('change', (e) => {
      if (e.target.matches('input[name^="option"], select[name^="options"]')) {
        this.handleVariantChange(e.target);
      }
    });

    // Also listen for variant-selects custom events (if theme uses them)
    document.addEventListener('variant:change', (e) => {
      if (e.detail && e.detail.variant) {
        this.updateAllElements(e.detail.variant);
      }
    });
  }

  handleVariantChange(changedElement) {
    const form = changedElement.closest('form[data-type="add-to-cart-form"]');
    if (!form) return;

    // Get all variants from the JSON data
    const variantsScript = form.querySelector('[data-product-variants]');
    if (!variantsScript) return;

    try {
      const allVariants = JSON.parse(variantsScript.textContent);
      const selectedVariant = this.findSelectedVariant(form, allVariants);
      
      if (selectedVariant) {
        this.updateAllElements(selectedVariant, form);
      }
    } catch (error) {
      console.warn('Error updating variant:', error);
    }
  }

  findSelectedVariant(form, allVariants) {
    // Get selected options
    const selectedOptions = {};
    const optionInputs = form.querySelectorAll('input[name^="option"]:checked, select[name^="options"]');
    
    optionInputs.forEach((input, index) => {
      selectedOptions[`option${index + 1}`] = input.value;
    });

    // Find matching variant
    return allVariants.find(variant => {
      return Object.keys(selectedOptions).every(key => 
        variant[key] === selectedOptions[key]
      );
    });
  }

  updateAllElements(variant, form = null) {
    // If no form specified, find it
    if (!form) {
      form = document.querySelector('form[data-type="add-to-cart-form"]');
    }
    if (!form) return;

    // Update hidden variant ID input
    const variantInput = form.querySelector('input[name="id"]');
    if (variantInput) {
      variantInput.value = variant.id;
      variantInput.disabled = false;
    }

    // Update Add to Cart button
    this.updateAddToCartButton(variant, form);
    
    // Update price display
    this.updatePrice(variant);
    
    // Update SKU
    this.updateSKU(variant);
    
    // Update inventory status
    this.updateInventory(variant);
    
    // Update pickup availability
    this.updatePickupAvailability(variant);

    // Trigger custom event for other scripts
    document.dispatchEvent(new CustomEvent('variant:updated', {
      detail: { variant: variant }
    }));
  }

  updateAddToCartButton(variant, form) {
    const addToCartButton = form.querySelector('[data-add-to-cart]');
    const addToCartText = addToCartButton?.querySelector('[data-addtocart-text]');
    
    if (!addToCartButton) return;

    if (variant.available) {
      addToCartButton.disabled = false;
      addToCartButton.removeAttribute('disabled');
      if (addToCartText) {
        // Use the translations that should exist
        addToCartText.textContent = addToCartText.getAttribute('data-add-text') || 'Add to Cart';
      }
    } else {
      addToCartButton.disabled = true;
      addToCartButton.setAttribute('disabled', '');
      if (addToCartText) {
        addToCartText.textContent = addToCartText.getAttribute('data-sold-text') || 'Sold Out';
      }
    }

    // Update data attribute
    addToCartButton.setAttribute('data-variant-availability', variant.available);
  }

  updatePrice(variant) {
    // Update main price
    const priceElement = document.querySelector('[data-regular-price]');
    if (priceElement && variant.price) {
      // Format price (basic formatting - you may need to adjust this)
      const formattedPrice = this.formatMoney(variant.price);
      priceElement.textContent = formattedPrice;
    }

    // Update compare at price
    const compareElement = document.querySelector('[data-compare-price]');
    if (compareElement) {
      if (variant.compare_at_price && variant.compare_at_price > variant.price) {
        compareElement.textContent = this.formatMoney(variant.compare_at_price);
        compareElement.classList.remove('hidden');
      } else {
        compareElement.classList.add('hidden');
      }
    }

    // Update savings
    const savingsElement = document.querySelector('[data-price-saving]');
    if (savingsElement && variant.compare_at_price && variant.compare_at_price > variant.price) {
      const savings = variant.compare_at_price - variant.price;
      const percentage = Math.round((savings / variant.compare_at_price) * 100);
      savingsElement.textContent = `${percentage}% Off`;
      savingsElement.classList.remove('hidden');
    } else if (savingsElement) {
      savingsElement.classList.add('hidden');
    }

    // Update volume pricing elements
    const volumePriceElements = document.querySelectorAll('[data-variant-id]');
    volumePriceElements.forEach(el => {
      if (el.getAttribute('data-variant-id') !== variant.id.toString()) {
        el.setAttribute('data-variant-id', variant.id);
      }
    });
  }

  updateSKU(variant) {
    const skuElement = document.querySelector('[data-variant-sku]');
    if (skuElement) {
      if (variant.sku) {
        skuElement.textContent = variant.sku;
        skuElement.style.display = '';
      } else {
        skuElement.style.display = 'none';
      }
    }
  }

  updateInventory(variant) {
    const inventoryWrapper = document.querySelector('[data-product-inventory-bar-wrapper]');
    if (!inventoryWrapper) return;

    const inventoryStatus = inventoryWrapper.querySelector('[data-inventory-status]');
    const inventoryCount = inventoryWrapper.querySelector('.product-inventory-count');
    
    if (inventoryStatus && inventoryCount) {
      // Update data attribute
      inventoryWrapper.setAttribute('data-stock', variant.inventory_quantity || 0);
      
      // Update visibility and text
      if (variant.inventory_quantity > 0 || variant.available) {
        inventoryStatus.classList.remove('hidden');
        inventoryStatus.classList.add('avialable-stock');
        
        // Update stock level class
        const lowStockThreshold = parseInt(inventoryWrapper.getAttribute('data-min')) || 5;
        if (variant.inventory_quantity > lowStockThreshold) {
          inventoryStatus.classList.add('inventory-in-stock', 'instock');
          inventoryStatus.classList.remove('inventory-low-stock', 'lowstock');
        } else {
          inventoryStatus.classList.add('inventory-low-stock', 'lowstock');
          inventoryStatus.classList.remove('inventory-in-stock', 'instock');
        }
        
        // Update count text
        const stockText = variant.inventory_quantity > lowStockThreshold ? 'In Stock' : 'Low Stock';
        inventoryCount.innerHTML = `${variant.inventory_quantity || ''} ${stockText}`;
      } else {
        inventoryStatus.classList.add('hidden');
        inventoryStatus.classList.remove('avialable-stock');
      }
    }
  }

  updatePickupAvailability(variant) {
    const pickupContainer = document.querySelector('[data-pickup-availability]');
    if (!pickupContainer) return;

    // This would need to fetch new pickup data via AJAX
    // For now, just update the availability status
    if (variant.available) {
      pickupContainer.setAttribute('available', '');
      pickupContainer.classList.remove('hidden');
    } else {
      pickupContainer.removeAttribute('available');
      // Could hide it or show "unavailable" message
    }
  }

  formatMoney(cents) {
    // Basic money formatting - adjust currency symbol and format as needed
    const dollars = (cents / 100).toFixed(2);
    return `R ${dollars}`; // Adjust currency symbol for your store
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  new VariantUpdater();
});

// Also initialize immediately if DOM is already loaded
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new VariantUpdater());
} else {
  new VariantUpdater();
}
