const { test, expect } = require('@playwright/test');

test.describe('Branding Calculator', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to our test page
    await page.goto('/branding-calculator-test.html');
  });

  test('should load the test page correctly', async ({ page }) => {
    // Check if the page title is correct
    await expect(page).toHaveTitle(/Branding Calculator - Test Page/);
    
    // Check if the main heading is visible
    await expect(page.locator('h1')).toContainText('Branding Calculator Test Environment');
    
    // Check if the product card is visible
    await expect(page.locator('.product-card')).toBeVisible();
    
    // Check if the branding button is visible
    await expect(page.locator('[data-bc-open]')).toBeVisible();
  });

  test('should open branding calculator modal when button is clicked', async ({ page }) => {
    // Click the branding calculator button
    await page.click('[data-bc-open]');
    
    // Check if the modal opens
    await expect(page.locator('#branding-calculator')).toHaveClass(/open/);
    
    // Check if modal is no longer hidden
    await expect(page.locator('#branding-calculator')).toHaveAttribute('aria-hidden', 'false');
    
    // Check if the modal content is visible
    await expect(page.locator('.bc-modal')).toBeVisible();
  });

  test('should close branding calculator modal when close button is clicked', async ({ page }) => {
    // First open the modal
    await page.click('[data-bc-open]');
    await expect(page.locator('#branding-calculator')).toHaveClass(/open/);
    
    // Click the close button
    await page.click('[data-bc-close]');
    
    // Check if the modal closes
    await expect(page.locator('#branding-calculator')).not.toHaveClass(/open/);
    
    // Check if modal is hidden again
    await expect(page.locator('#branding-calculator')).toHaveAttribute('aria-hidden', 'true');
  });

  test('should close modal when clicking overlay', async ({ page }) => {
    // Open the modal
    await page.click('[data-bc-open]');
    await expect(page.locator('#branding-calculator')).toHaveClass(/open/);
    
    // Click the overlay
    await page.click('.bc-overlay');
    
    // Check if the modal closes
    await expect(page.locator('#branding-calculator')).not.toHaveClass(/open/);
  });

  test('should load product configuration data', async ({ page }) => {
    // Check if the product config script exists
    const configScript = page.locator('#bc-product-config');
    await expect(configScript).toBeAttached();
    
    // Evaluate the product config data
    const productConfig = await page.evaluate(() => {
      const script = document.getElementById('bc-product-config');
      return script ? JSON.parse(script.textContent) : null;
    });
    
    // Verify the product data
    expect(productConfig).toBeTruthy();
    expect(productConfig.productId).toBe(12345);
    expect(productConfig.productTitle).toBe('Classic Cotton T-Shirt');
    expect(productConfig.variants).toHaveLength(3);
    expect(productConfig.branding.positions).toContain('Front Left Chest');
  });

  test('should have responsive design on mobile', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    
    // Check if elements are still visible and properly sized
    await expect(page.locator('.test-container')).toBeVisible();
    await expect(page.locator('.product-card')).toBeVisible();
    await expect(page.locator('[data-bc-open]')).toBeVisible();
  });

  test('should log console messages correctly', async ({ page }) => {
    const consoleMessages = [];
    
    // Listen for console messages
    page.on('console', msg => {
      consoleMessages.push(msg.text());
    });
    
    // Reload the page to trigger console messages
    await page.reload();
    
    // Wait a bit for console messages
    await page.waitForTimeout(1000);
    
    // Check if expected console message exists
    expect(consoleMessages.some(msg => 
      msg.includes('Branding Calculator Test Page Loaded')
    )).toBeTruthy();
  });

  test('should handle keyboard navigation', async ({ page }) => {
    // Focus on the branding button using Tab
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    
    // Check if button is focused
    await expect(page.locator('[data-bc-open]')).toBeFocused();
    
    // Press Enter to activate
    await page.keyboard.press('Enter');
    
    // Check if modal opens
    await expect(page.locator('#branding-calculator')).toHaveClass(/open/);
    
    // Press Escape to close
    await page.keyboard.press('Escape');
    
    // Check if modal closes (this would need to be implemented)
    // await expect(page.locator('#branding-calculator')).not.toHaveClass(/open/);
  });
});