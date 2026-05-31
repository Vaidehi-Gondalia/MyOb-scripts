const https = require('https');
const fs = require('fs');
const path = require('path');

// Read .env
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
  accessToken: env.MYOB_ACCESS_TOKEN,
  apiKey: env.MYOB_API_KEY || '0632fd17-9d61-42eb-8a05-072595407200',
  companyFileId: env.MYOB_BUSINESS_ID || '6c19cd48-2d01-4007-80b6-e4dc925c72ac',
  apiVersion: 'v2',
};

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

async function testEndpoint(name, method, path, body = null) {
  const cftoken = Buffer.from(':').toString('base64');
  const headers = {
    'Authorization': `Bearer ${CONFIG.accessToken}`,
    'x-myobapi-key': CONFIG.apiKey,
    'x-myobapi-version': CONFIG.apiVersion,
    'x-myobapi-cftoken': cftoken,
    'Accept': 'application/json'
  };
  
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = Buffer.byteLength(JSON.stringify(body));
  }

  const res = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}${path}`,
    method: method,
    headers: headers
  }, body ? JSON.stringify(body) : null);

  const status = res.status >= 200 && res.status < 300 ? '✅' : 
                 res.status === 401 ? '❌ 401' : `⚠️ ${res.status}`;
  
  console.log(`${status} ${method} ${path}`);
  
  if (res.status !== 200 && res.status !== 401 && res.status !== 201) {
    console.log('   Response:', JSON.stringify(res.body).substring(0, 100));
  }
  
  return res.status;
}

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('TESTING ALL PAYROLL ENDPOINTS');
  console.log('═══════════════════════════════════════════════════\n');

  // Test various payroll endpoints
  await testEndpoint('Payroll/Payslip GET', 'GET', '/Payroll/Payslip');
  await testEndpoint('Payroll/Payslip POST', 'POST', '/Payroll/Payslip', {
    Employee: { UID: "781f4891-f6b3-4179-aa20-af383df585c5" },
    PaymentDate: "/Date(1776470400000)/",
    StartDate: "/Date(1775001600000)/",
    EndDate: "/Date(1776124800000)/",
    PayLines: [{ PayrollCategory: { UID: "0aed8903-7e64-4c5b-a6f8-c36c1e648321" }, Hours: 5 }]
  });
  await testEndpoint('Payroll/PayrollCategory GET', 'GET', '/Payroll/PayrollCategory');
  await testEndpoint('Payroll/PayrollCategory/{id} GET', 'GET', '/Payroll/PayrollCategory/0aed8903-7e64-4c5b-a6f8-c36c1e648321');
  await testEndpoint('Payroll/Wage GET', 'GET', '/Payroll/Wage');
  await testEndpoint('Payroll/Deduction GET', 'GET', '/Payroll/Deduction');
  await testEndpoint('Payroll/Entitlement GET', 'GET', '/Payroll/Entitlement');
  await testEndpoint('Payroll/Superannuation GET', 'GET', '/Payroll/Superannuation');
  await testEndpoint('Payroll/Tax GET', 'GET', '/Payroll/Tax');
  
  // Test Employee endpoints
  console.log('\n--- Employee Endpoints ---');
  await testEndpoint('Contact/Employee GET', 'GET', '/Contact/Employee');
  await testEndpoint('Contact/Employee/{id} GET', 'GET', '/Contact/Employee/781f4891-f6b3-4179-aa20-af383df585c5');
  await testEndpoint('Contact/EmployeePayrollDetails GET', 'GET', '/Contact/EmployeePayrollDetails');
  
  // Test other endpoints
  console.log('\n--- Other Endpoints ---');
  await testEndpoint('GeneralLedger/Account GET', 'GET', '/GeneralLedger/Account');
  await testEndpoint('Sale/Invoice GET', 'GET', '/Sale/Invoice');
}

main().catch(e => console.error('💥', e.message));