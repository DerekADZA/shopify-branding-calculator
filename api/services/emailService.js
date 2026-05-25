/**
 * Enhanced Email Service for Branding Calculator
 * Sends professional quotes matching PDF template format
 */

import nodemailer from 'nodemailer';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class BrandingEmailService {
  constructor() {
    this.transporter = null;
    this.setupTransporter();
  }

  async setupTransporter() {
    // Configure your email service (Gmail, SendGrid, etc.)
    this.transporter = nodemailer.createTransport({
      // Gmail example - replace with your email service
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER || 'your-email@gmail.com',
        pass: process.env.EMAIL_PASS || 'your-app-password'
      }
    });

    // Alternative for SendGrid:
    // this.transporter = nodemailer.createTransport({
    //   service: 'SendGrid',
    //   auth: {
    //     user: 'apikey',
    //     pass: process.env.SENDGRID_API_KEY
    //   }
    // });
  }

  /**
   * Send quote email to customer and internal team
   */
  async sendQuoteEmail(quoteData) {
    try {
      const emailContent = await this.generateEmailContent(quoteData);
      
      // Send to customer
      const customerEmail = await this.sendCustomerEmail(quoteData, emailContent);
      
      // Send to sales team
      const salesEmail = await this.sendSalesNotification(quoteData, emailContent);

      return {
        success: true,
        customerMessageId: customerEmail.messageId,
        salesMessageId: salesEmail.messageId,
        quoteNumber: quoteData.quoteNumber
      };
      
    } catch (error) {
      console.error('Error sending quote email:', error);
      throw new Error(`Email sending failed: ${error.message}`);
    }
  }

  /**
   * Generate professional email content matching PDF template
   */
  async generateEmailContent(quoteData) {
    const {
      customer,
      quote,
      branding,
      products,
      files,
      quoteNumber,
      timestamp
    } = quoteData;

    // Company information from your template
    const company = {
      name: 'Action Distribution (Pty) TA WBS',
      trading_as: 'WeBrandStuff',
      registration_number: '2015/401404/07',
      vat_number: '4950272882',
      address: {
        street: '6 Hely Street',
        suburb: 'Ndabeni',
        city: 'Cape Town',
        province: 'Western Cape',
        postal_code: '7405',
        country: 'South Africa'
      },
      email: 'quotes@webrandstuff.co.za',
      website: 'webrandstuff.co.za',
      logo: 'https://webrandstuff.co.za/cdn/shop/files/WeBrandStuff_Logo_SVG_1500_x_300.svg?v=1752233199&width=200'
    };

    // Generate HTML email content
    const htmlContent = this.generateHTMLTemplate({
      company,
      customer,
      quote,
      branding,
      products,
      files,
      quoteNumber,
      timestamp
    });

    // Generate plain text version
    const textContent = this.generateTextTemplate({
      company,
      customer,
      quote,
      branding,
      products,
      quoteNumber
    });

    return { htmlContent, textContent };
  }

  /**
   * Generate professional HTML email template
   */
  generateHTMLTemplate(data) {
    const { company, customer, quote, branding, products, quoteNumber, timestamp } = data;
    
    // Generate quote number in your format (QU-XXXX)
    const formattedQuoteNumber = quoteNumber.replace(/^BQ/, 'QU-');
    
    // Calculate expiry date (14 days from quote date)
    const quoteDate = new Date(timestamp);
    const expiryDate = new Date(quoteDate);
    expiryDate.setDate(expiryDate.getDate() + 14);
    
    return `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Quote ${formattedQuoteNumber}</title>
    <style>
        body { font-family: Arial, sans-serif; line-height: 1.4; color: #333; max-width: 800px; margin: 0 auto; padding: 20px; background: #fff; }
        .header { border-bottom: 2px solid #e0e0e0; padding-bottom: 20px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: flex-start; }
        .company-logo { max-width: 200px; height: auto; }
        .company-info { text-align: right; font-size: 12px; line-height: 1.3; }
        .company-name { font-size: 16px; font-weight: bold; color: #333; margin: 0; }
        .quote-header { background-color: #f8f9fa; padding: 15px; margin: 20px 0; border-left: 4px solid #007bff; }
        .quote-title { font-size: 24px; color: #007bff; margin: 0 0 10px 0; font-weight: bold; }
        .quote-details { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; font-size: 14px; }
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 30px; margin: 20px 0; }
        .info-block { font-size: 14px; }
        .info-block h4 { margin: 0 0 10px 0; color: #007bff; font-size: 14px; text-transform: uppercase; font-weight: bold; }
        .info-block p { margin: 3px 0; }
        .items-table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px; }
        .items-table th, .items-table td { border: 1px solid #ddd; padding: 10px; text-align: left; }
        .items-table th { background-color: #f8f9fa; font-weight: bold; color: #333; }
        .items-table .number-col { text-align: right; }
        .pricing-summary { margin: 20px 0; }
        .pricing-summary table { width: 100%; }
        .pricing-summary td { padding: 5px 0; border: none; }
        .pricing-summary .label { text-align: left; }
        .pricing-summary .amount { text-align: right; font-weight: normal; }
        .total-row { font-weight: bold; font-size: 16px; border-top: 2px solid #333; padding-top: 10px; }
        .payment-terms { background-color: #f8f9fa; padding: 15px; margin: 20px 0; border-radius: 5px; }
        .banking-details { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin: 10px 0; }
        .footer { border-top: 2px solid #e0e0e0; padding-top: 20px; margin-top: 30px; font-size: 11px; color: #666; text-align: center; }
        .terms { background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0; }
        .highlight { background-color: #e7f3ff; padding: 2px 6px; border-radius: 3px; }
        .reg-info { font-size: 11px; color: #666; margin-top: 10px; }
    </style>
</head>
<body>
    <div class="header">
        <div>
            <img src="${company.logo}" alt="${company.trading_as}" class="company-logo" />
        </div>
        <div class="company-info">
            <div class="company-name">${company.name}</div>
            <div>T/A ${company.trading_as}</div>
            <div>Reg No: ${company.registration_number}</div>
            <div>VAT No: ${company.vat_number}</div>
            <div style="margin-top: 8px;">
                ${company.address.street}, ${company.address.suburb}<br>
                ${company.address.city}, ${company.address.province}, ${company.address.postal_code}<br>
                ${company.address.country}
            </div>
        </div>
    </div>

    <div class="quote-header">
        <h1 class="quote-title">QUOTE</h1>
        <div class="quote-details">
            <div><strong>Quote Number:</strong><br>${formattedQuoteNumber}</div>
            <div><strong>Date:</strong><br>${quoteDate.toLocaleDateString('en-ZA')}</div>
            <div><strong>Expiry Date:</strong><br>${expiryDate.toLocaleDateString('en-ZA')}</div>
        </div>
    </div>

    <div class="info-grid">
        <div class="info-block">
            <h4>Quote For:</h4>
            <p><strong>${customer.name}</strong></p>
            ${customer.company ? `<p>${customer.company}</p>` : ''}
            <p>${customer.email}</p>
            ${customer.phone ? `<p>${customer.phone}</p>` : ''}
        </div>
        
        <div class="info-block">
            <h4>From:</h4>
            <p><strong>${company.name}</strong></p>
            <p>${company.address}</p>
            <p>${company.phone}</p>
            <p>${company.email}</p>
        </div>
    </div>

    <div class="info-section">
        <p class="highlight"><strong>Branding Summary:</strong> ${branding.summary}</p>
    </div>

    <table class="items-table">
        <thead>
            <tr>
                <th>Description</th>
                <th class="number-col">Quantity</th>
                <th class="number-col">Unit Price</th>
                <th class="number-col">Amount</th>
            </tr>
        </thead>
        <tbody>
            ${products.map(product => `
                <tr>
                    <td>${product.title || product.variantTitle || 'Product'}</td>
                    <td class="number-col">${product.quantity}.00</td>
                    <td class="number-col">R${(product.price || 0).toFixed(2)}</td>
                    <td class="number-col">R${((product.price || 0) * product.quantity).toFixed(2)}</td>
                </tr>
            `).join('')}
            ${quote.setupCost > 0 ? `
                <tr>
                    <td>Setup Fee</td>
                    <td class="number-col">1.00</td>
                    <td class="number-col">R${quote.setupCost.toFixed(2)}</td>
                    <td class="number-col">R${quote.setupCost.toFixed(2)}</td>
                </tr>
            ` : ''}
            ${quote.brandingLines && quote.brandingLines.length > 0 ? 
                quote.brandingLines.map(line => `
                    <tr>
                        <td>${line.description}</td>
                        <td class="number-col">${line.quantity || 1}.00</td>
                        <td class="number-col">R${(line.unitPrice || 0).toFixed(2)}</td>
                        <td class="number-col">R${(line.total || 0).toFixed(2)}</td>
                    </tr>
                `).join('') : 
                quote.brandingTotal > 0 ? `
                    <tr>
                        <td>Branding per item up to 15000 stitches</td>
                        <td class="number-col">${products.reduce((sum, p) => sum + p.quantity, 0)}.00</td>
                        <td class="number-col">R${(quote.brandingTotal / products.reduce((sum, p) => sum + p.quantity, 0)).toFixed(2)}</td>
                        <td class="number-col">R${quote.brandingTotal.toFixed(2)}</td>
                    </tr>
                ` : ''
            }
        </tbody>
    </table>

    <div class="pricing-summary">
        <table style="width: 300px; margin-left: auto;">
            <tr><td class="label">Subtotal:</td><td class="amount">R${quote.subtotal.toFixed(2)}</td></tr>
            <tr><td class="label">Total VAT:</td><td class="amount">R${quote.vatAmount.toFixed(2)}</td></tr>
            <tr class="total-row"><td class="label"><strong>Total:</strong></td><td class="amount"><strong>R${quote.total.toFixed(2)}</strong></td></tr>
        </table>
    </div>

    ${data.files && data.files.length > 0 ? `
    <div class="info-section">
        <h3>Uploaded Files</h3>
        <ul>
            ${data.files.map(file => `<li>${file.name} (${(file.size / 1024).toFixed(1)}KB)</li>`).join('')}
        </ul>
    </div>
    ` : ''}

    <div class="payment-terms">
        <h4>Payment Terms</h4>
        <div class="banking-details">
            <div>
                <strong>Local Payments (ZAR)</strong><br>
                Bank: First National Bank<br>
                Branch Code: 200409<br>
                Account Number: 62575770683<br>
                Account Type: Cheque<br>
                Account Holder: Action Distribution (Pty) Ltd TA WBS
            </div>
            <div>
                <strong>International Payments</strong><br>
                Bank: First National Bank<br>
                SWIFT Code: FIRNZAJJ<br>
                Account Number: 62780699066<br>
                Account Holder: Action Distribution (Pty) Ltd TA WBS
            </div>
        </div>
    </div>

    <div class="terms">
        <h4>Terms & Conditions</h4>
        <ul>
            <li>Quote valid for ${Math.ceil((expiryDate - quoteDate) / (1000 * 60 * 60 * 24))} days from date of issue</li>
            <li>50% deposit required to commence production</li>
            <li>Balance due before delivery or collection</li>
            <li>Standard lead time: 7-10 working days after artwork approval and deposit payment</li>
            <li>Setup fees are once-off costs per design and apply to repeat orders</li>
            <li>All prices include VAT at 15%</li>
            <li>Delivery costs are excluded and will be quoted separately if required</li>
        </ul>
    </div>

    <div class="reg-info">
        <p>Company Registration No: ${company.registration_number}. 
        Registered Office: ${company.address.street}, ${company.address.suburb}, ${company.address.city}, ${company.address.province}, ${company.address.postal_code}, ${company.address.country}.</p>
    </div>

    <div class="footer">
        <p>Thank you for choosing ${company.name} for your branding needs.</p>
        <p>For any questions regarding this quote, please contact us at ${company.email} or ${company.phone}</p>
        <p>Visit us online: ${company.website}</p>
    </div>
</body>
</html>`;
  }

  /**
   * Generate plain text email version
   */
  generateTextTemplate(data) {
    const { company, customer, quote, branding, products, quoteNumber } = data;
    
    return `
BRANDING QUOTE #${quoteNumber}
${company.name}

Quote For: ${customer.name}
${customer.company ? customer.company + '\n' : ''}${customer.email}
${customer.phone ? customer.phone + '\n' : ''}

PRODUCTS:
${products.map(p => `- ${p.title || 'Product'} (Qty: ${p.quantity}) - R${((p.price || 0) * p.quantity).toFixed(2)}`).join('\n')}

BRANDING:
${branding.summary}

QUOTE SUMMARY:
Product Total: R${quote.productTotal.toFixed(2)}
Branding Total: R${quote.brandingTotal.toFixed(2)}
${quote.setupCost > 0 ? `Setup Fees: R${quote.setupCost.toFixed(2)}\n` : ''}Subtotal: R${quote.subtotal.toFixed(2)}
VAT (15%): R${quote.vatAmount.toFixed(2)}
TOTAL: R${quote.total.toFixed(2)}

Quote valid for 30 days. 50% deposit required to commence.

${company.name}
${company.email} | ${company.phone}
${company.website}
`;
  }

  /**
   * Send email to customer
   */
  async sendCustomerEmail(quoteData, emailContent) {
    const mailOptions = {
      from: `"WeBrandStuff Quotes" <quotes@webrandstuff.co.za>`,
      to: quoteData.customer.email,
      cc: quoteData.customer.cc || undefined, // Add CC if provided
      subject: `Your Branding Quote #${quoteData.quoteNumber}`,
      text: emailContent.textContent,
      html: emailContent.htmlContent
    };

    return await this.transporter.sendMail(mailOptions);
  }

  /**
   * Send notification to sales team
   */
  async sendSalesNotification(quoteData, emailContent) {
    const salesEmail = process.env.SALES_EMAIL || 'sales@webrandstuff.co.za';
    
    const mailOptions = {
      from: `"Branding Calculator" <noreply@webrandstuff.co.za>`,
      to: salesEmail,
      subject: `New Quote Request #${quoteData.quoteNumber} - ${quoteData.customer.name}`,
      text: `New quote request received:\n\n${emailContent.textContent}`,
      html: `
        <div style="background-color: #f8f9fa; padding: 20px; border-radius: 5px; margin-bottom: 20px;">
          <h3>🎯 New Quote Request</h3>
          <p><strong>Customer:</strong> ${quoteData.customer.name}</p>
          <p><strong>Email:</strong> ${quoteData.customer.email}</p>
          <p><strong>Total:</strong> R${quoteData.quote.total.toFixed(2)}</p>
          <p><strong>Quote #:</strong> ${quoteData.quoteNumber}</p>
        </div>
        ${emailContent.htmlContent}
      `
    };

    return await this.transporter.sendMail(mailOptions);
  }
}

export default new BrandingEmailService();
