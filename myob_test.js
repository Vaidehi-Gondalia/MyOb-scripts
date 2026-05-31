const https = require('https');
const http = require('http');
const url = require('url');
const fs = require('fs');
const crypto = require('crypto');

// ═══════════════════════════════════════════════════════════════
// CONFIGURATION
// ═══════════════════════════════════════════════════════════════

const CONFIG = {
  clientId: '0632fd17-9d61-42eb-8a05-072595407200',
  clientSecret: 'j8500eylDoiO6rUPzPXbwyT3',
  apiKey: '0632fd17-9d61-42eb-8a05-072595407200',
  redirectUri: 'https://tartaric-else-unconditioned.ngrok-free.dev/api/callback/myob',
  scopes: 'sme-company-file sme-payroll sme-contacts-employee sme-company-settings',
  companyFileId: '6c19cd48-2d01-4007-80b6-e4dc925c72ac',
  apiVersion: 'v2',
};

// ═══════════════════════════════════════════════════════════════
// STEP 1: GENERATE AUTHORIZATION URL
// ═══════════════════════════════════════════════════════════════



// ... (keep all your existing CONFIG)

function generateAuthUrl() {
  // Generate a fresh random state each time
  const state = crypto.randomBytes(16).toString('hex');
  
  const params = new URLSearchParams({
    client_id: CONFIG.clientId,
    redirect_uri: CONFIG.redirectUri,
    response_type: 'code',
    scope: CONFIG.scopes,
    prompt: 'consent',
    state: state, // Fresh state prevents reuse errors
  });

  return `https://secure.myob.com/oauth2/account/authorize?${params.toString()}`;
}

// ═══════════════════════════════════════════════════════════════
// HTTP REQUEST HELPER
// ═══════════════════════════════════════════════════════════════

function makeRequest(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

// ═══════════════════════════════════════════════════════════════
// STEP 2: EXCHANGE CODE FOR TOKENS
// ═══════════════════════════════════════════════════════════════

async function exchangeCodeForTokens(code) {
  console.log('\n🔄 Exchanging authorization code for tokens...');

  const body = [
    `client_id=${encodeURIComponent(CONFIG.clientId)}`,
    `client_secret=${encodeURIComponent(CONFIG.clientSecret)}`,
    `code=${encodeURIComponent(code)}`,
    `redirect_uri=${encodeURIComponent(CONFIG.redirectUri)}`,
    `scope=${encodeURIComponent(CONFIG.scopes)}`,
    `grant_type=authorization_code`
  ].join('&');

  const res = await makeRequest({
    hostname: 'secure.myob.com',
    port: 443,
    path: '/oauth2/v1/authorize',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body)
    }
  }, body);

  if (res.status !== 200) {
    console.error('❌ Token exchange failed:', JSON.stringify(res.body, null, 2));
    throw new Error(`Token exchange failed: ${res.status}`);
  }

  console.log('✅ Tokens received!');
  console.log(`   Access Token:  ${res.body.access_token?.substring(0, 40)}...`);
  console.log(`   Expires In:    ${res.body.expires_in} seconds`);
  console.log(`   Scope:         ${res.body.scope}`);
  console.log(`   Refresh Token: ${res.body.refresh_token?.substring(0, 50)}...`);

  return {
    accessToken: res.body.access_token,
    refreshToken: res.body.refresh_token,
    expiresIn: res.body.expires_in,
    scope: res.body.scope
  };
}

// ═══════════════════════════════════════════════════════════════
// STEP 3: TEST TOKEN AGAINST MYOB API
// ═══════════════════════════════════════════════════════════════

async function testToken(accessToken) {
  console.log('\n═══════════════════════════════════════════════════');
  console.log('TESTING NEW TOKEN');
  console.log('═══════════════════════════════════════════════════');

  // Test 1: Token validation
  console.log('\n1️⃣  Validating token...');
  const validateRes = await makeRequest({
    hostname: 'secure.myob.com',
    port: 443,
    path: '/oauth2/v1/Validate?scope=sme-company-file%20sme-payroll',
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'x-myobapi-key': CONFIG.apiKey
    }
  });
  console.log(`   Status: ${validateRes.status}`);
  if (validateRes.status === 200) {
    console.log('   User:', validateRes.body.username);
    console.log('   Expires:', validateRes.body.utc_token_expiry);
  }

  // Test 2: List company files
  console.log('\n2️⃣  Listing company files...');
  const listRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: '/accountright',
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${listRes.status}`);
  console.log('   Files:', JSON.stringify(listRes.body, null, 2));

  // Test 3: CurrentUser
  console.log('\n3️⃣  Getting CurrentUser...');
  const userRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/CurrentUser`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${userRes.status}`);
  if (userRes.status === 200) {
    console.log('   User:', JSON.stringify(userRes.body, null, 2));
  } else {
    console.log('   Error:', JSON.stringify(userRes.body, null, 2));
  }

  // Test 4: Company Info
  console.log('\n4️⃣  Getting Company Info...');
  const companyRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Company`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${companyRes.status}`);
  if (companyRes.status === 200) {
    console.log('   Company:', JSON.stringify(companyRes.body, null, 2));
  }

  // Test 5: Payslip POST
  console.log('\n5️⃣  Posting Payslip...');
  const payslipData = {
    Employee: { UID: "781f4891-f6b3-4179-aa20-af383df585c5" },
    PaymentDate: "/Date(1776470400000)/",
    StartDate: "/Date(1775001600000)/",
    EndDate: "/Date(1776124800000)/",
    PayLines: [
      { PayrollCategory: { UID: "0aed8903-7e64-4c5b-a6f8-c36c1e648321" }, Hours: 5 },
      { PayrollCategory: { UID: "73a980b2-7145-4f65-be1f-58441039e667" }, Hours: 2.5 }
    ]
  };
  const cftoken = Buffer.from(':').toString('base64');
  const payslipRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Payroll/Payslip`,
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'x-myobapi-cftoken': cftoken,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(JSON.stringify(payslipData))
    }
  }, JSON.stringify(payslipData));
  console.log(`   Status: ${payslipRes.status}`);
  if (payslipRes.status >= 200 && payslipRes.status < 300) {
    console.log('   ✅ Payslip created!');
    console.log('   Response:', JSON.stringify(payslipRes.body, null, 2));
  } else {
    console.log('   Error:', JSON.stringify(payslipRes.body, null, 2));
  }

  // Summary
  console.log('\n═══════════════════════════════════════════════════');
  console.log('RESULTS');
  console.log('═══════════════════════════════════════════════════');
  console.log(`Token Validation:     ${validateRes.status === 200 ? '✅' : '❌'}`);
  console.log(`List Company Files:   ${listRes.status === 200 ? '✅' : '❌'} (Count: ${Array.isArray(listRes.body) ? listRes.body.length : 'N/A'})`);
  console.log(`CurrentUser:          ${userRes.status === 200 ? '✅' : '❌'}`);
  console.log(`Company Info:         ${companyRes.status === 200 ? '✅' : '❌'}`);
  console.log(`Payslip POST:         ${payslipRes.status >= 200 && payslipRes.status < 300 ? '✅' : '❌'}`);
}

// ═══════════════════════════════════════════════════════════════
// SAVE TOKENS TO .ENV FILE
// ═══════════════════════════════════════════════════════════════

function saveTokensToEnv(accessToken, refreshToken) {
  const envPath = require('path').join(process.cwd(), '.env');
  
  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }

  // Update or add tokens
  const lines = envContent.split('\n').filter(line => 
    !line.startsWith('MYOB_ACCESS_TOKEN=') && 
    !line.startsWith('MYOB_REFRESH_TOKEN=')
  );
  
  lines.push(`MYOB_ACCESS_TOKEN=${accessToken}`);
  lines.push(`MYOB_REFRESH_TOKEN=${refreshToken}`);
  
  fs.writeFileSync(envPath, lines.join('\n') + '\n');
  console.log('\n💾 Tokens saved to .env file');
}

// ═══════════════════════════════════════════════════════════════
// MAIN: MANUAL FLOW (Copy URL → Browser → Paste Code)
// ═══════════════════════════════════════════════════════════════

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('MYOB OAUTH AUTHORIZATION FLOW');
  console.log('═══════════════════════════════════════════════════\n');

  // Step 1: Generate Auth URL
  const authUrl = generateAuthUrl();
  console.log('1️⃣  Open this URL in your browser:');
  console.log(`\n${authUrl}\n`);
  console.log('   Make sure:');
  console.log('   • You are logged in as support@isena.org');
  console.log('   • You select the company file: MYOB Shared Sandbox 24');
  console.log('   • You click "Allow Access"');
  console.log('   • Your ngrok tunnel is running!\n');

  // Step 2: Wait for user to paste the redirect URL
  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout
  });

  const redirectUrl = await new Promise(resolve => {
    readline.question('2️⃣  Paste the FULL redirect URL here:\n', resolve);
  });
  readline.close();

  // Step 3: Extract code and businessId
  const parsedUrl = new URL(redirectUrl);
  const code = parsedUrl.searchParams.get('code');
  const businessId = parsedUrl.searchParams.get('businessId');

  console.log(`\n📋 Extracted code: ${code?.substring(0, 20)}...`);
  console.log(`📋 Extracted businessId: ${businessId}`);

  if (!code) {
    console.error('❌ No authorization code found in URL!');
    process.exit(1);
  }

  if (businessId !== CONFIG.companyFileId) {
    console.warn(`⚠️  businessId (${businessId}) doesn't match expected (${CONFIG.companyFileId})`);
    console.warn('   This might cause issues!');
  }

  // Step 4: Exchange code for tokens
  const tokens = await exchangeCodeForTokens(code);

  // Step 5: Save tokens
  saveTokensToEnv(tokens.accessToken, tokens.refreshToken);

  // Step 6: Test the new token
  await testToken(tokens.accessToken);

  console.log('\n═══════════════════════════════════════════════════');
  console.log('DONE');
  console.log('═══════════════════════════════════════════════════');
  console.log('\nNext steps:');
  console.log('• Update your script with the new tokens from .env');
  console.log('• Or use the refresh token flow with the new refresh token');
}

main().catch(e => {
  console.error('💥 Fatal Error:', e.message);
  process.exit(1);
});