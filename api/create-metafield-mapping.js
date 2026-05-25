// Create metafield mapping based on your existing Shopify metafield definitions
import fs from 'fs';

// Based on the metafield list you provided, here's the mapping
const metafieldMappings = {
  // JSON fields
  'pricetiers': 'json',
  'fullbrandingguide': 'json',
  'brandingtemplate': 'json', 
  'categorisedattribute': 'json',
  'requiredbranding': 'json',
  'categories': 'json',
  'brand': 'json',
  'colourimages': 'json',
  'brandings': 'json',
  'inclusivebranding': 'json',
  'images': 'json',
  'relatedcodes': 'json',
  
  // Single line text
  'keywords': 'single_line_text_field',
  'simplecode': 'single_line_text_field',
  'productname': 'single_line_text_field',
  'gender': 'single_line_text_field',
  'fit': 'single_line_text_field',
  'feature': 'single_line_text_field',
  'behaviour': 'single_line_text_field',
  'type': 'single_line_text_field',
  'promotion': 'single_line_text_field',
  'nocobranding': 'single_line_text_field',
  'material': 'single_line_text_field',
  'matchingcodes': 'single_line_text_field',
  'logo24brandingguide': 'single_line_text_field',
  'logo24branding': 'single_line_text_field',
  'inventorytype': 'single_line_text_field',
  'groupingcodes': 'single_line_text_field',
  'fullcode': 'single_line_text_field',
  'displaycountryoforigin': 'single_line_text_field',
  'companioncodes': 'single_line_text_field',
  
  // Multi-line text
  'description': 'multi_line_text_field',
  'longdescription': 'multi_line_text_field',
  'madetoorder': 'multi_line_text_field',
  'madetoordermessage': 'multi_line_text_field',
  
  // Boolean (True or false)
  'custompruduct': 'boolean',
  'decoupled': 'boolean',
  'islogo24': 'boolean',
  
  // Integer
  'incrementedby': 'number_integer',
  'maximum': 'number_integer',
  'minimum': 'number_integer'
};

// Generate JavaScript code for the mapping
const mappingCode = `// Metafield type mapping for Amrod products
// Based on existing Shopify metafield definitions
// Generated on: ${new Date().toISOString()}

const amrodFieldTypeMap = {
${Object.entries(metafieldMappings)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, type]) => `  '${key}': '${type}'`)
  .join(',\n')}
};

export default amrodFieldTypeMap;`;

// Save the mapping
fs.writeFileSync('metafieldMap.txt', mappingCode);

console.log('✅ Created metafield mapping based on your existing Shopify definitions');
console.log(`📁 Saved to: metafieldMap.txt`);

console.log('\n📊 Mapping Summary:');
const typeCounts = {};
Object.values(metafieldMappings).forEach(type => {
  typeCounts[type] = (typeCounts[type] || 0) + 1;
});

Object.entries(typeCounts).forEach(([type, count]) => {
  console.log(`   ${type}: ${count} fields`);
});

console.log(`\n📋 Total fields mapped: ${Object.keys(metafieldMappings).length}`);
