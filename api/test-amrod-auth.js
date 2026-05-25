// Test Amrod Authentication
// Simple script to test Amrod credentials independently

import 'dotenv/config';
import axios from 'axios';

const AMROD_AUTH_URL = 'https://identity.amrod.co.za/VendorLogin';

async function testAmrodAuth() {
  console.log('🔍 Testing Amrod Authentication...\n');
  
  const credentials = {
    UserName: process.env.AMROD_EMAIL,
    Password: process.env.AMROD_PASSWORD,
    CustomerCode: process.env.AMROD_CUSTOMER_CODE
  };
  
  console.log('Using credentials:');
  console.log(`- Email: ${credentials.UserName}`);
  console.log(`- Password: ${credentials.Password ? '[PROVIDED]' : '[MISSING]'}`);
  console.log(`- Customer Code: ${credentials.CustomerCode}`);
  console.log(`- Auth URL: ${AMROD_AUTH_URL}\n`);
  
  try {
    console.log('📡 Sending authentication request...');
    
    const response = await axios.post(AMROD_AUTH_URL, credentials, {
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      timeout: 30000
    });
    
    console.log('✅ SUCCESS! Authentication worked');
    console.log('Response status:', response.status);
    console.log('Response data:', JSON.stringify(response.data, null, 2));
    
    const token = response.data.token || response.data.access_token;
    if (token) {
      console.log(`\n🎯 Token received: ${token.substring(0, 20)}...`);
    } else {
      console.log('\n⚠️  No token found in response');
    }
    
  } catch (error) {
    console.log('❌ FAILED! Authentication error');
    console.log('Error status:', error.response?.status);
    console.log('Error data:', JSON.stringify(error.response?.data, null, 2));
    console.log('Error message:', error.message);
    
    if (error.response?.status === 401) {
      console.log('\n💡 HTTP 401 suggests incorrect credentials');
    } else if (error.response?.status === 400) {
      console.log('\n💡 HTTP 400 suggests malformed request or invalid data');
    } else if (error.code === 'ECONNREFUSED') {
      console.log('\n💡 Connection refused - check if the URL is correct');
    } else if (error.code === 'ENOTFOUND') {
      console.log('\n💡 DNS resolution failed - check your internet connection');
    }
  }
}

// Test different variations
async function testVariations() {
  console.log('\n🔄 Testing credential variations...\n');
  
  const baseCredentials = {
    UserName: process.env.AMROD_EMAIL,
    Password: process.env.AMROD_PASSWORD,
    CustomerCode: process.env.AMROD_CUSTOMER_CODE
  };
  
  // Test with trimmed values
  const variations = [
    {
      name: 'Original',
      creds: baseCredentials
    },
    {
      name: 'Trimmed',
      creds: {
        UserName: baseCredentials.UserName?.trim(),
        Password: baseCredentials.Password?.trim(),
        CustomerCode: baseCredentials.CustomerCode?.trim()
      }
    },
    {
      name: 'Lowercase Email',
      creds: {
        ...baseCredentials,
        UserName: baseCredentials.UserName?.toLowerCase()
      }
    },
    {
      name: 'Uppercase Customer Code',
      creds: {
        ...baseCredentials,
        CustomerCode: baseCredentials.CustomerCode?.toUpperCase()
      }
    }
  ];
  
  for (const variation of variations) {
    console.log(`Testing ${variation.name} variation...`);
    try {
      const response = await axios.post(AMROD_AUTH_URL, variation.creds, {
        timeout: 10000
      });
      console.log(`✅ ${variation.name} variation WORKED!`);
      return; // Stop testing if one works
    } catch (error) {
      console.log(`❌ ${variation.name} variation failed: ${error.response?.data?.message || error.message}`);
    }
  }
}

// Run the tests
(async () => {
  await testAmrodAuth();
  await testVariations();
  
  console.log('\n📋 TROUBLESHOOTING SUGGESTIONS:');
  console.log('1. Verify your Amrod vendor portal credentials by logging in manually');
  console.log('2. Check if your account is active and not suspended');
  console.log('3. Ensure there are no special characters causing issues');
  console.log('4. Try logging into https://vendor.amrod.co.za manually');
  console.log('5. Contact Amrod support if credentials are definitely correct');
})();
