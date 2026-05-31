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
// FETCH EMPLOYEE & STANDARD PAY
// ═══════════════════════════════════════════════════════════════

async function getEmployee(token, employeeUid) {
  console.log(`\n📥 Fetching employee ${employeeUid}...`);
  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/Employee/${employeeUid}`, 'GET', getHeaders(token));

  if (res.status !== 200) {
    console.error('❌ Failed to fetch employee:', JSON.stringify(res.body, null, 2));
    return null;
  }

  console.log(`✅ Found employee: ${res.body.FirstName || ''} ${res.body.LastName || ''}`);
  console.log(`   EmployeeStandardPay UID: ${res.body.EmployeeStandardPay?.UID || 'N/A'}`);
  return res.body;
}

async function getEmployeeStandardPay(token, standardPayUid) {
  console.log(`\n📥 Fetching standard pay using UID: ${standardPayUid}...`);
  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'GET', getHeaders(token));

  if (res.status !== 200) {
    console.error('❌ Failed to fetch standard pay:', JSON.stringify(res.body, null, 2));
    return null;
  }

  const wageCategories = (res.body.PayrollCategories || []).filter(
    cat => cat.PayrollCategory?.Type === 'Wage'
  );

  console.log(`✅ Found ${wageCategories.length} wage categories in standard pay`);
  return { ...res.body, WageCategories: wageCategories };
}

// ═══════════════════════════════════════════════════════════════
// UPDATE EMPLOYEE STANDARD PAY
// ═══════════════════════════════════════════════════════════════

async function updateEmployeeStandardPay(token, standardPayUid, hoursByCategory, currentStandardPay) {
  console.log(`\n📤 Updating EmployeeStandardPay (${standardPayUid})...`);

  // Create a copy and update hours for specified categories
  const updatedPay = JSON.parse(JSON.stringify(currentStandardPay));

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

  // Keep RowVersion for concurrency control
  console.log(`   Preserving RowVersion: ${updatedPay.RowVersion}`);

  const jsonBody = JSON.stringify(updatedPay);
  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  });

  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'PUT', headers, jsonBody);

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
// TIMESHEET FUNCTIONS
// ═══════════════════════════════════════════════════════════════

async function getTimesheet(token, employeeUid, startDate, endDate) {
  console.log(`\n📥 Getting timesheet for ${employeeUid} (${startDate} to ${endDate})...`);

  const queryPath = `/accountright/${CONFIG.companyFileId}/Payroll/Timesheet/${employeeUid}?StartDate=${startDate}&EndDate=${endDate}`;

  const res = await makeRequest(API_HOST, queryPath, 'GET', getHeaders(token));

  if (res.status === 200) {
    console.log(`✅ Retrieved timesheet with ${res.body.Lines?.length || 0} lines`);
    return res.body;
  } else if (res.status === 404) {
    console.log('ℹ️ No existing timesheet found - will create new one');
    return null;
  } else {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return null;
  }
}

async function submitTimesheet(token, timesheetData) {
  console.log(`\n📤 Submitting timesheet for ${timesheetData.Employee.UID}...`);

  const employeeUid = timesheetData.Employee.UID;
  const startDate = timesheetData.StartDate;
  const endDate = timesheetData.EndDate;

  const queryPath = `/accountright/${CONFIG.companyFileId}/Payroll/Timesheet/${employeeUid}?StartDate=${startDate}&EndDate=${endDate}`;

  const jsonBody = JSON.stringify(timesheetData);
  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  });

  const res = await makeRequest(API_HOST, queryPath, 'PUT', headers, jsonBody);

  console.log(`📡 Status: ${res.status}`);

  if (res.status >= 200 && res.status < 300) {
    console.log('✅ Timesheet submitted successfully!');
    if (res.headers.location) {
      console.log(`🔗 Location: ${res.headers.location}`);
    }
    return true;
  } else {
    console.log('❌ Failed:', JSON.stringify(res.body, null, 2));
    return false;
  }
}

function buildTimesheetPayload(employee, startDate, endDate, entries) {
  const linesMap = new Map();

  entries.forEach(entry => {
    const catUid = entry.category.UID;
    if (!linesMap.has(catUid)) {
      linesMap.set(catUid, {
        PayrollCategory: {
          UID: entry.category.UID,
          Name: entry.category.Name,
          Type: 'Wage',
          URI: entry.category.URI || `${API_HOST}/accountright/${CONFIG.companyFileId}/Payroll/PayrollCategory/Wage/${catUid}`
        },
        Job: entry.jobUid ? { UID: entry.jobUid } : null,
        Activity: null,
        Customer: null,
        Notes: entry.notes || '',
        Entries: []
      });
    }

    const line = linesMap.get(catUid);
    line.Entries.push({
      UID: '00000000-0000-0000-0000-000000000000',
      Date: entry.date,
      Hours: entry.hours,
      Processed: false
    });
  });

  return {
    Employee: {
      UID: employee.UID,
      Name: employee.Name || `${employee.FirstName || ''} ${employee.LastName || ''}`.trim(),
      URI: employee.URI || `${API_HOST}/accountright/${CONFIG.companyFileId}/Contact/Employee/${employee.UID}`
    },
    StartDate: startDate,
    EndDate: endDate,
    Lines: Array.from(linesMap.values())
  };
}

// ═══════════════════════════════════════════════════════════════
// MAIN WORKFLOW - TIMESHEET + STANDARD PAY UPDATE
// ═══════════════════════════════════════════════════════════════

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('MYOB TIMESHEET + STANDARD PAY UPDATE');
  console.log('═══════════════════════════════════════════════════');
  console.log('');
  console.log('This script does BOTH:');
  console.log('1. Submits timesheet for record keeping');
  console.log('2. Updates Standard Pay to control payslip hours');
  console.log('');

  const token = await refreshAccessToken();

  // ═══════════════════════════════════════════════════════════════
  // CONFIGURE EMPLOYEE
  // ═══════════════════════════════════════════════════════════════

  const employeeUid = '781f4891-f6b3-4179-aa20-af383df585c5'; // yami yami

  // ═══════════════════════════════════════════════════════════════
  // STEP 1: FETCH EMPLOYEE RECORD
  // ═══════════════════════════════════════════════════════════════

  const employee = await getEmployee(token, employeeUid);

  if (!employee) {
    console.error('❌ Could not fetch employee record');
    return;
  }

  const standardPayUid = employee.EmployeeStandardPay?.UID;
  if (!standardPayUid) {
    console.error('❌ Employee has no Standard Pay UID');
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // STEP 2: FETCH ASSIGNED WAGE CATEGORIES
  // ═══════════════════════════════════════════════════════════════

  const standardPay = await getEmployeeStandardPay(token, standardPayUid);

  if (!standardPay || !standardPay.WageCategories?.length) {
    console.error('❌ No wage categories assigned to this employee.');
    return;
  }

  const assignedWageCategories = standardPay.WageCategories.map(cat => cat.PayrollCategory);

  console.log('\n💰 Employee Assigned Wage Categories:');
  assignedWageCategories.forEach((cat, i) => {
    console.log(`  ${i + 1}. ${cat.Name} (UID: ${cat.UID})`);
  });

  const baseHourly = assignedWageCategories.find(c => 
    c.Name.toLowerCase().includes('base hourly')
  ) || assignedWageCategories[0];

  const holidayPay = assignedWageCategories.find(c => 
    c.Name.toLowerCase().includes('holiday') || 
    c.Name.toLowerCase().includes('leave')
  );

  console.log(`\n✅ Base Hourly: ${baseHourly?.Name || 'NOT FOUND'}`);
  console.log(`✅ Holiday/Leave: ${holidayPay?.Name || 'NOT FOUND'}`);

  if (!baseHourly) {
    console.error('❌ No base hourly category found. Cannot proceed.');
    return;
  }

  // ═══════════════════════════════════════════════════════════════
  // STEP 3: CONFIGURE TIMESHEET (June 1-7, 2026)
  // ═══════════════════════════════════════════════════════════════

  const startDate = '2026-06-01T00:00:00'; // Monday
  const endDate = '2026-06-07T00:00:00';   // Sunday

  const timesheetEntries = [];

  // ─── REGULAR WORK ───
  timesheetEntries.push(
    { date: '2026-06-01T00:00:00', hours: 8.00, category: baseHourly, notes: 'Regular shift - Monday' },
    { date: '2026-06-02T00:00:00', hours: 8.00, category: baseHourly, notes: 'Regular shift - Tuesday' },
    { date: '2026-06-03T00:00:00', hours: 8.00, category: baseHourly, notes: 'Regular shift - Wednesday' },
    { date: '2026-06-04T00:00:00', hours: 8.00, category: baseHourly, notes: 'Regular shift - Thursday' },
    { date: '2026-06-05T00:00:00', hours: 8.00, category: baseHourly, notes: 'Regular shift - Friday' }
  );

  // ─── NEGATIVE HOURS: HALF DAY LEAVE ───
  if (holidayPay) {
    timesheetEntries.push({
      date: '2026-06-03T00:00:00',
      hours: -4.00,
      category: holidayPay,
      notes: 'Half-day leave Wednesday afternoon'
    });
  }

  // ─── NEGATIVE RATE ADJUSTMENT ───
  timesheetEntries.push({
    date: '2026-06-05T00:00:00',
    hours: -2.00,
    category: baseHourly,
    notes: 'Correction: Overpaid 2hrs last week'
  });

  // ─── WEEKEND (no work) ───
  timesheetEntries.push(
    { date: '2026-06-06T00:00:00', hours: 0.00, category: baseHourly, notes: 'Weekend - Saturday' },
    { date: '2026-06-07T00:00:00', hours: 0.00, category: baseHourly, notes: 'Weekend - Sunday' }
  );

  // ═══════════════════════════════════════════════════════════════
  // STEP 4: SUBMIT TIMESHEET
  // ═══════════════════════════════════════════════════════════════

  const existingTimesheet = await getTimesheet(token, employeeUid, startDate, endDate);

  if (existingTimesheet) {
    console.log('\n⚠️ Existing timesheet found. PUT will REPLACE all entries.');
  }

  const timesheetPayload = buildTimesheetPayload(
    employee,
    startDate,
    endDate,
    timesheetEntries
  );

  console.log('\n📋 Timesheet Payload Preview:');
  console.log(JSON.stringify(timesheetPayload, null, 2));

  const timesheetSuccess = await submitTimesheet(token, timesheetPayload);

  // ═══════════════════════════════════════════════════════════════
  // STEP 5: UPDATE STANDARD PAY (THE IMPORTANT PART!)
  // ═══════════════════════════════════════════════════════════════
  // This controls what actually appears on the payslip

  console.log('\n═══════════════════════════════════════════════════');
  console.log('STEP 5: UPDATING STANDARD PAY');
  console.log('═══════════════════════════════════════════════════');
  console.log('This is what controls the payslip hours!');
  console.log('');

  // Calculate net hours per category from timesheet
  const baseHourlyNet = 40 - 2; // 5 days × 8hrs - 2hr correction = 38
  const holidayPayNet = holidayPay ? -4 : 0;

  // Build hours map for Standard Pay update
  const standardPayHours = {};

  // Set ALL categories to 0 first
  assignedWageCategories.forEach(cat => {
    standardPayHours[cat.UID] = 0;
  });

  // Then set only the ones we want
  standardPayHours[baseHourly.UID] = baseHourlyNet; // 38 hrs
  if (holidayPay) {
    standardPayHours[holidayPay.UID] = holidayPayNet; // -4 hrs
  }

  console.log('📋 Standard Pay Hours to Update:');
  Object.entries(standardPayHours).forEach(([uid, hours]) => {
    const cat = assignedWageCategories.find(c => c.UID === uid);
    if (cat) {
      const sign = hours < 0 ? '🔴' : hours > 0 ? '🟢' : '⚪';
      console.log(`  ${sign} ${cat.Name}: ${hours.toFixed(2)} hrs`);
    }
  });

  const standardPaySuccess = await updateEmployeeStandardPay(
    token,
    standardPayUid,
    standardPayHours,
    standardPay
  );

  // ═══════════════════════════════════════════════════════════════
  // RESULT
  // ═══════════════════════════════════════════════════════════════

  console.log('\n═══════════════════════════════════════════════════');
  if (timesheetSuccess && standardPaySuccess) {
    console.log('✅ SUCCESS - BOTH TIMESHEET & STANDARD PAY UPDATED');
    console.log('═══════════════════════════════════════════════════');
    console.log('');
    console.log('Timesheet submitted (for records):');
    let totalHours = 0;
    timesheetEntries.forEach(e => {
      const sign = e.hours < 0 ? '🔴' : e.hours > 0 ? '🟢' : '⚪';
      console.log(`  ${sign} ${e.date.split('T')[0]} | ${e.hours.toFixed(2)} hrs | ${e.category.Name}`);
      totalHours += e.hours;
    });
    console.log(`  Net timesheet hours: ${totalHours.toFixed(2)}`);
    console.log('');
    console.log('Standard Pay updated (controls payslip):');
    console.log(`  🟢 Base Hourly: ${baseHourlyNet} hrs`);
    if (holidayPay) console.log(`  🔴 ${holidayPay.Name}: ${holidayPayNet} hrs`);
    console.log(`  ⚪ All others: 0 hrs`);
    console.log('');
    console.log('Next steps:');
    console.log('1. Go to MYOB → Payroll → Process Payroll');
    console.log('2. Select period: 01/06/2026 to 07/06/2026');
    console.log('3. The payslip should show EXACTLY the Standard Pay hours above');
    console.log('4. Base Hourly 38 hrs + Leave -4 hrs = Net 34 hrs pay');
  } else {
    console.log('❌ PARTIAL FAILURE');
    console.log(`   Timesheet: ${timesheetSuccess ? '✅' : '❌'}`);
    console.log(`   Standard Pay: ${standardPaySuccess ? '✅' : '❌'}`);
  }
}

main().catch(e => console.error('💥', e.message));