const https = require('https');
const fs = require('fs');
const path = require('path');

const envPath = path.join(process.cwd(), '.env');
const envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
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

const API_HOST = 'arl2.api.myob.com';

function makeRequest(hostname, path, method, headers, body = null) {
  return new Promise((resolve, reject) => {
    const req = https.request({ hostname, port: 443, path, method, headers }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers }); }
        catch { resolve({ status: res.statusCode, body: data, headers: res.headers }); }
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

  if (res.body.refresh_token && res.body.refresh_token !== CONFIG.refreshToken) {
    CONFIG.refreshToken = res.body.refresh_token;
  }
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
  console.log('DIAGNOSTIC: CHECK CURRENT STANDARD PAY & TIMESHEET');
  console.log('═══════════════════════════════════════════════════');

  const token = await refreshAccessToken();
  const employeeUid = '781f4891-f6b3-4179-aa20-af383df585c5';
  const standardPayUid = '940ffed1-e692-45c1-932f-d69e2c994a1e';

  // 1. Get Employee to check PayrollDetails
  console.log('\n📥 [1] Fetching Employee...');
  const empRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/Employee/${employeeUid}`, 'GET', getHeaders(token));
  console.log(`   PayBasis: ${empRes.body.EmployeePayrollDetails?.PayBasis || 'N/A'}`);
  console.log(`   HoursInWeeklyPayPeriod: ${empRes.body.EmployeePayrollDetails?.HoursInWeeklyPayPeriod || 'N/A'}`);

  // 2. Get Standard Pay
  console.log('\n📥 [2] Fetching Standard Pay...');
  const spRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'GET', getHeaders(token));

  console.log(`   RowVersion: ${spRes.body.RowVersion}`);
  console.log(`   Total Categories: ${spRes.body.PayrollCategories?.length || 0}`);
  console.log('\n   Current Hours in Standard Pay:');

  spRes.body.PayrollCategories?.forEach(cat => {
    const name = cat.PayrollCategory?.Name || 'Unknown';
    const hours = cat.Hours !== undefined ? cat.Hours : 'N/A';
    const isCalc = cat.IsCalculated ? ' (CALCULATED)' : '';
    console.log(`     • ${name}: ${hours} hrs${isCalc}`);
  });

  // 3. Get Timesheet
  console.log('\n📥 [3] Fetching Timesheet (June 1-7)...');
  const tsRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Payroll/Timesheet/${employeeUid}?StartDate=2026-06-01T00:00:00&EndDate=2026-06-07T00:00:00`, 'GET', getHeaders(token));

  if (tsRes.status === 200) {
    console.log(`   Lines: ${tsRes.body.Lines?.length || 0}`);
    tsRes.body.Lines?.forEach(line => {
      const catName = line.PayrollCategory?.Name || 'Unknown';
      const totalHours = line.Entries?.reduce((sum, e) => sum + e.Hours, 0) || 0;
      console.log(`     • ${catName}: ${totalHours} hrs`);
    });
  } else {
    console.log(`   Status: ${tsRes.status} - No timesheet or error`);
  }

  // 4. Check PayrollDetails for Wage settings
  console.log('\n📥 [4] Fetching EmployeePayrollDetails...');
  const pdUid = empRes.body.EmployeePayrollDetails?.UID;
  if (pdUid) {
    const pdRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeePayrollDetails/${pdUid}`, 'GET', getHeaders(token));
    if (pdRes.status === 200) {
      console.log(`   PayBasis: ${pdRes.body.Wage?.PayBasis}`);
      console.log(`   HoursInWeeklyPayPeriod: ${pdRes.body.Wage?.HoursInWeeklyPayPeriod}`);
      console.log(`   HourlyRate: ${pdRes.body.Wage?.HourlyRate}`);
      console.log(`   AnnualSalary: ${pdRes.body.Wage?.AnnualSalary}`);
    }
  }

  console.log('\n═══════════════════════════════════════════════════');
  console.log('ANALYSIS:');
  console.log('═══════════════════════════════════════════════════');
  console.log('If Standard Pay shows 38 but payslip shows 62,');
  console.log('MYOB is adding hours from another source.');
  console.log('Check HoursInWeeklyPayPeriod - that might be the culprit!');
}

main().catch(e => console.error('💥', e.message));