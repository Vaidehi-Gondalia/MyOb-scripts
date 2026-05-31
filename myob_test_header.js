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

async function testEndpoint(token, method, endpoint, body = null) {
  const headers = getHeaders(token, body ? {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(JSON.stringify(body))
  } : {});

  const res = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}${endpoint}`, method, headers, body ? JSON.stringify(body) : null);
  
  const icon = res.status >= 200 && res.status < 300 ? '✅' : res.status === 401 ? '❌' : res.status === 405 ? '⚠️' : '⚠️';
  console.log(`   ${icon} ${method} ${endpoint} → ${res.status}`);
  
  return res.status;
}

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('FINAL TEST: ALL PAYROLL TRANSACTION ENDPOINTS');
  console.log('═══════════════════════════════════════════════════\n');

  const token = await refreshAccessToken();

  // Test ALL possible payroll transaction endpoints
  console.log('📋 Testing transactional endpoints...\n');

  // Payslip variations
  await testEndpoint(token, 'GET', '/Payroll/Payslip');
  await testEndpoint(token, 'POST', '/Payroll/Payslip', {
    Employee: { UID: "781f4891-f6b3-4179-aa20-af383df585c5" },
    PaymentDate: "/Date(1776470400000)/",
    StartDate: "/Date(1775001600000)/",
    EndDate: "/Date(1776124800000)/",
    PayLines: [{ PayrollCategory: { UID: "944fef3e-8ecd-46a8-88f3-c45062ad5a35" }, Hours: 5 }]
  });

  // PayRun variations
  await testEndpoint(token, 'GET', '/Payroll/PayRun');
  await testEndpoint(token, 'POST', '/Payroll/PayRun', {
    PayPeriodStartDate: "/Date(1775001600000)/",
    PayPeriodEndDate: "/Date(1776124800000)/",
    PaymentDate: "/Date(1776470400000)/"
  });

  // Timesheet variations
  await testEndpoint(token, 'GET', '/Payroll/Timesheet');
  await testEndpoint(token, 'POST', '/Payroll/Timesheet', {
    Employee: { UID: "781f4891-f6b3-4179-aa20-af383df585c5" },
    StartDate: "/Date(1775001600000)/",
    EndDate: "/Date(1776124800000)/",
    TimesheetEntries: [{ PayrollCategory: { UID: "944fef3e-8ecd-46a8-88f3-c45062ad5a35" }, Date: "/Date(1775001600000)/", Hours: 5 }]
  });

  // Wage/Deduction/Entitlement
  await testEndpoint(token, 'GET', '/Payroll/Wage');
  await testEndpoint(token, 'GET', '/Payroll/Deduction');
  await testEndpoint(token, 'GET', '/Payroll/Entitlement');

  // EmployeeStandardPay (known working)
  console.log('\n📋 Known working endpoint:');
  await testEndpoint(token, 'GET', '/Contact/EmployeeStandardPay/940ffed1-e692-45c1-932f-d69e2c994a1e');

  console.log('\n═══════════════════════════════════════════════════');
  console.log('CONCLUSION');
  console.log('═══════════════════════════════════════════════════');
  console.log('If all transactional endpoints show ❌ or ⚠️, then:');
  console.log('• Post-March 2025 API keys CANNOT create payments via API');
  console.log('• Only EmployeeStandardPay (template) can be updated');
  console.log('• Actual payslips must be created in MYOB UI');
  console.log('\nContact MYOB support to confirm this restriction.');
}

main().catch(e => console.error('💥', e.message));