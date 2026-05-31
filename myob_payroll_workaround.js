const https = require('https');
const fs = require('fs');
const path = require('path');

// ═══════════════════════════════════════════════════════════════
// READ .ENV FILE
// ═══════════════════════════════════════════════════════════════

const envPath = path.join(process.cwd(), '.env');
const envContent = fs.readFileSync(envPath, 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
  if (match) {
    let value = match[2] || '';
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    env[match[1]] = value;
  }
});

const CONFIG = {
  clientId: env.MYOB_CLIENT_ID || '0632fd17-9d61-42eb-8a05-072595407200',
  clientSecret: env.MYOB_CLIENT_SECRET || 'j8500eylDoiO6rUPzPXbwyT3',
  refreshToken: env.MYOB_REFRESH_TOKEN,
  apiKey: env.MYOB_API_KEY || '0632fd17-9d61-42eb-8a05-072595407200',
  companyFileId: env.MYOB_BUSINESS_ID || '6c19cd48-2d01-4007-80b6-e4dc925c72ac',
  apiVersion: 'v2',
};

// ═══════════════════════════════════════════════════════════════
// HTTP REQUEST HELPER
// ═══════════════════════════════════════════════════════════════

function makeRequest(hostname, path, method, headers, body = null) {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname, port: 443, path, method, headers }, (res) => {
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
// REFRESH ACCESS TOKEN
// ═══════════════════════════════════════════════════════════════

async function refreshAccessToken() {
  console.log('🔄 Refreshing access token...');
  
  const body = [
    `client_id=${encodeURIComponent(CONFIG.clientId)}`,
    `client_secret=${encodeURIComponent(CONFIG.clientSecret)}`,
    `refresh_token=${encodeURIComponent(CONFIG.refreshToken)}`,
    `grant_type=refresh_token`
  ].join('&');

  const res = await makeRequest('secure.myob.com', '/oauth2/v1/authorize', 'POST', {
    'Content-Type': 'application/x-www-form-urlencoded',
    'Content-Length': Buffer.byteLength(body)
  }, body);

  if (res.status !== 200) {
    console.error('❌ Token refresh failed:', JSON.stringify(res.body, null, 2));
    throw new Error('Refresh failed');
  }

  console.log('✅ Token refreshed!');
  
  // Save new refresh token if rotated
  if (res.body.refresh_token && res.body.refresh_token !== CONFIG.refreshToken) {
    CONFIG.refreshToken = res.body.refresh_token;
    saveTokensToEnv(res.body.access_token, res.body.refresh_token);
  }

  return res.body.access_token;
}

function saveTokensToEnv(accessToken, refreshToken) {
  const envPath = path.join(process.cwd(), '.env');
  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }
  const lines = envContent.split('\n').filter(line => 
    !line.startsWith('MYOB_ACCESS_TOKEN=') && 
    !line.startsWith('MYOB_REFRESH_TOKEN=')
  );
  lines.push(`MYOB_ACCESS_TOKEN=${accessToken}`);
  lines.push(`MYOB_REFRESH_TOKEN=${refreshToken}`);
  fs.writeFileSync(envPath, lines.join('\n') + '\n');
  console.log('💾 Tokens saved to .env');
}

function getHeaders(token, extra = {}) {
  return {
    'Authorization': `Bearer ${token}`,
    'x-myobapi-key': CONFIG.apiKey,
    'x-myobapi-version': CONFIG.apiVersion,
    'x-myobapi-cftoken': Buffer.from(':').toString('base64'),
    'Accept': 'application/json',
    ...extra
  };
}

// ═══════════════════════════════════════════════════════════════
// GET EMPLOYEE STANDARD PAY
// ═══════════════════════════════════════════════════════════════

async function getEmployeeStandardPay(token, employeeStandardPayUid) {
  console.log(`\n📤 Getting EmployeeStandardPay (${employeeStandardPayUid})...`);
  
  const res = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${employeeStandardPayUid}`, 'GET', getHeaders(token));
  
  if (res.status !== 200) {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return null;
  }

  console.log(`✅ Retrieved ${res.body.PayrollCategories?.length || 0} categories`);
  return res.body;
}

// ═══════════════════════════════════════════════════════════════
// UPDATE EMPLOYEE STANDARD PAY
// ═══════════════════════════════════════════════════════════════

async function updateEmployeeStandardPay(token, standardPayUid, hoursByCategory) {
  console.log(`\n📤 Updating EmployeeStandardPay (${standardPayUid})...`);
  
  // Step 1: Get current standard pay
  const currentPay = await getEmployeeStandardPay(token, standardPayUid);
  if (!currentPay) return false;

  // Step 2: Create updated pay with modified hours
  // IMPORTANT: Must include ALL existing categories
  const updatedPay = JSON.parse(JSON.stringify(currentPay));
  
  updatedPay.PayrollCategories = updatedPay.PayrollCategories.map(cat => {
    const uid = cat.PayrollCategory.UID;
    if (hoursByCategory[uid] !== undefined) {
      return {
        ...cat,
        Hours: hoursByCategory[uid]
      };
    }
    return cat;
  });

  // Step 3: PUT updated standard pay
  const jsonBody = JSON.stringify(updatedPay);
  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  });

  const res = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'PUT', headers, jsonBody);
  
  console.log(`📡 Status: ${res.status}`);
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ Standard pay updated successfully!');
    return true;
  } else {
    console.log('❌ Failed:', JSON.stringify(res.body, null, 2));
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN WORKFLOW
// ═══════════════════════════════════════════════════════════════

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('MYOB PAYROLL WORKAROUND - UPDATE STANDARD PAY');
  console.log('═══════════════════════════════════════════════════');
  console.log('');
  console.log('This script updates employee hours in Standard Pay.');
  console.log('User must manually process payroll in MYOB UI.');
  console.log('');

  const token = await refreshAccessToken();

  // Example: Update hours for employee
  const employeeStandardPayUid = '940ffed1-e692-45c1-932f-d69e2c994a1e';
  
  // Define hours by category UID
  const hoursToUpdate = {
    '944fef3e-8ecd-46a8-88f3-c45062ad5a35': 45,  // Base Hourly: 45 hours
    '73a980b2-7145-4f65-be1f-58441039e667': 10,  // NDIS Night Shift: 10 hours
    '0aed8903-7e64-4c5b-a6f8-c36c1e648321': 8,   // NDIS Sunday: 8 hours
  };

  const success = await updateEmployeeStandardPay(token, employeeStandardPayUid, hoursToUpdate);

  if (success) {
    console.log('\n═══════════════════════════════════════════════════');
    console.log('✅ SUCCESS');
    console.log('═══════════════════════════════════════════════════');
    console.log('');
    console.log('Next steps:');
    console.log('1. Log into MYOB AccountRight');
    console.log('2. Go to Payroll > Process Payroll');
    console.log('3. Select the pay period');
    console.log('4. MYOB will use the updated Standard Pay hours');
    console.log('5. Process and generate payslips');
    console.log('');
    console.log('Note: This is a workaround until MYOB enables Payslip API.');
  } else {
    console.log('\n❌ Failed to update standard pay');
  }
}

main().catch(e => console.error('💥', e.message));