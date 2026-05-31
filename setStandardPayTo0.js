const https = require('https');
const fs = require('fs');
const path = require('path');

// ═══════════════════════════════════════════════════════════════
// READ .ENV FILE
// ═══════════════════════════════════════════════════════════════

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

// ═══════════════════════════════════════════════════════════════
// HTTP REQUEST HELPER
// ═══════════════════════════════════════════════════════════════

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
  
  if (res.body.refresh_token && res.body.refresh_token !== CONFIG.refreshToken) {
    CONFIG.refreshToken = res.body.refresh_token;
    saveTokensToEnv(res.body.access_token, res.body.refresh_token);
  }

  return res.body.access_token;
}

function saveTokensToEnv(accessToken, refreshToken) {
  const envPath = path.join(process.cwd(), '.env');
  let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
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
// GET EMPLOYEE PAYROLL DETAILS
// ═══════════════════════════════════════════════════════════════

async function getEmployeePayrollDetails(token, payrollDetailsUid) {
  console.log(`\n📥 Fetching payroll details (${payrollDetailsUid})...`);
  
  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeePayrollDetails/${payrollDetailsUid}`, 'GET', getHeaders(token));
  
  if (res.status !== 200) {
    console.error('❌ Failed:', JSON.stringify(res.body, null, 2));
    return null;
  }

  console.log(`✅ Retrieved payroll details`);
  console.log(`   PayBasis: ${res.body.Wage?.PayBasis}`);
  console.log(`   HoursInWeeklyPayPeriod: ${res.body.Wage?.HoursInWeeklyPayPeriod}`);
  console.log(`   HourlyRate: ${res.body.Wage?.HourlyRate}`);
  return res.body;
}

// ═══════════════════════════════════════════════════════════════
// UPDATE EMPLOYEE PAYROLL DETAILS - SET HoursInWeeklyPayPeriod TO 0
// ═══════════════════════════════════════════════════════════════

async function updatePayrollDetailsToTimesheetOnly(token, payrollDetailsUid, currentDetails) {
  console.log(`\n📤 Updating payroll details to disable auto Standard Pay hours...`);
  
  // CRITICAL: Must return the WHOLE response body with only the fields we want to change
  const updated = JSON.parse(JSON.stringify(currentDetails));
  
  // Set HoursInWeeklyPayPeriod to 0 - this should stop MYOB from auto-adding base hours
  if (updated.Wage) {
    updated.Wage.HoursInWeeklyPayPeriod = 0;
  }
  
  // Keep RowVersion for concurrency control
  console.log(`   Preserving RowVersion: ${updated.RowVersion}`);
  
  const jsonBody = JSON.stringify(updated);
  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  });

  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeePayrollDetails/${payrollDetailsUid}`, 'PUT', headers, jsonBody);
  
  console.log(`📡 Status: ${res.status}`);
  
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ Payroll details updated!');
    console.log('   HoursInWeeklyPayPeriod set to 0');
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
  console.log('MYOB - DISABLE AUTO STANDARD PAY HOURS');
  console.log('═══════════════════════════════════════════════════');
  console.log('');
  console.log('This sets HoursInWeeklyPayPeriod to 0 so MYOB');
  console.log('stops auto-adding Standard Pay hours to timesheets.');
  console.log('');

  const token = await refreshAccessToken();

  // yami yami
  const employeeUid = '781f4891-f6b3-4179-aa20-af383df585c5';
  
  // First get employee to find payroll details UID
  console.log(`\n📥 Fetching employee ${employeeUid}...`);
  const empRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/Employee/${employeeUid}`, 'GET', getHeaders(token));
  
  if (empRes.status !== 200) {
    console.error('❌ Failed to fetch employee');
    return;
  }
  
  const payrollDetailsUid = empRes.body.EmployeePayrollDetails?.UID;
  console.log(`✅ Employee found, PayrollDetails UID: ${payrollDetailsUid}`);

  // Get current payroll details
  const currentDetails = await getEmployeePayrollDetails(token, payrollDetailsUid);
  if (!currentDetails) return;

  // Update to set HoursInWeeklyPayPeriod to 0
  const success = await updatePayrollDetailsToTimesheetOnly(token, payrollDetailsUid, currentDetails);

  console.log('\n═══════════════════════════════════════════════════');
  if (success) {
    console.log('✅ SUCCESS');
    console.log('═══════════════════════════════════════════════════');
    console.log('');
    console.log('Next time you process payroll with timesheets:');
    console.log('• MYOB should NOT auto-add Standard Pay hours');
    console.log('• Only timesheet hours should appear');
    console.log('');
    console.log('TEST: Submit a timesheet and process payroll');
    console.log('to verify only timesheet hours appear.');
  } else {
    console.log('❌ FAILED');
  }
}

main().catch(e => console.error('💥', e.message));