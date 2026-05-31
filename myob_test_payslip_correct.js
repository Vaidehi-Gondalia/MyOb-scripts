const https = require('https');
const fs = require('fs');
const path = require('path');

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

async function refreshAccessToken() {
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

  if (res.status !== 200) throw new Error('Refresh failed');
  return res.body.access_token;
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

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('TESTING PAYSLIP WITH CORRECT PAYLOAD');
  console.log('═══════════════════════════════════════════════════\n');

  const token = await refreshAccessToken();

  // Step 1: Get employee's standard pay to see valid categories
  console.log('📤 Getting EmployeeStandardPay...');
  const stdPayRes = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/940ffed1-e692-45c1-932f-d69e2c994a1e`, 'GET', getHeaders(token));
  
  if (stdPayRes.status !== 200) {
    console.log('❌ Cannot read standard pay');
    return;
  }

  console.log('✅ Standard pay retrieved');
  console.log('Available categories:');
  stdPayRes.body.PayrollCategories.forEach(cat => {
    console.log(`  - ${cat.PayrollCategory.Name} (${cat.PayrollCategory.Type}): ${cat.PayrollCategory.UID}`);
  });

  // Step 2: Build payslip using ONLY categories from standard pay
  // Use the exact structure from standard pay
  const payLines = stdPayRes.body.PayrollCategories.map(cat => ({
    PayrollCategory: { UID: cat.PayrollCategory.UID },
    Hours: cat.Hours || 0,
    Amount: cat.Amount || 0,
    IsCalculated: cat.IsCalculated || false,
    Job: cat.Job || null
  }));

  // Modify hours for specific categories (example: add overtime)
  payLines.forEach(line => {
    if (line.PayrollCategory.UID === '944fef3e-8ecd-46a8-88f3-c45062ad5a35') {
      // Base Hourly — add 5 hours
      line.Hours += 5;
    }
  });

  const payslipData = {
    Employee: { UID: "781f4891-f6b3-4179-aa20-af383df585c5" },
    PaymentDate: "/Date(1776470400000)/",
    StartDate: "/Date(1775001600000)/",
    EndDate: "/Date(1776124800000)/",
    PayLines: payLines
  };

  console.log('\n📤 POSTing Payslip with employee categories...');
  console.log('PayLines count:', payLines.length);

  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(JSON.stringify(payslipData))
  });

  const res = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}/Payroll/Payslip`, 'POST', headers, JSON.stringify(payslipData));
  
  console.log(`\nStatus: ${res.status}`);
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ PAYSLIP CREATED SUCCESSFULLY!');
    console.log(JSON.stringify(res.body, null, 2));
  } else {
    console.log('❌ Failed:', JSON.stringify(res.body, null, 2));
  }
}

main().catch(e => console.error('💥', e.message));