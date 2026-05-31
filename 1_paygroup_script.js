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
  // Acumatica instance URL (e.g., https://mycompany.myobacumatica.com)
  baseUrl: env.MYOB_ACUMATICA_URL || 'https://mycompany.myobacumatica.com',
  username: env.MYOB_ACUMATICA_USER || 'admin',
  password: env.MYOB_ACUMATICA_PASS || 'password',
  companyId: env.MYOB_ACUMATICA_COMPANY || 'AU', // AU or NZ
  endpointVersion: '20.200.001',
};

// ═══════════════════════════════════════════════════════════════
// HTTP REQUEST HELPER (Acumatica uses Basic Auth)
// ═══════════════════════════════════════════════════════════════

function makeRequest(path, method, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(CONFIG.baseUrl);
    const auth = Buffer.from(`${CONFIG.username}:${CONFIG.password}`).toString('base64');
    
    const options = {
      hostname: url.hostname,
      port: 443,
      path: path,
      method: method,
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        ...headers
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

// ═══════════════════════════════════════════════════════════════
// CREATE PAY GROUP
// ═══════════════════════════════════════════════════════════════

async function createPayGroup(payGroupData) {
  console.log(`\n📤 Creating PayGroup (${payGroupData.PayGroupID.value})...`);
  
  const endpoint = `/entity/ADVPAU/${CONFIG.endpointVersion}/PayGroup`;
  
  const res = await makeRequest(endpoint, 'PUT', {}, payGroupData);
  
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ PayGroup created successfully!');
    return res.body;
  } else {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// ASSIGN EMPLOYEE TO PAY GROUP
// ═══════════════════════════════════════════════════════════════

async function assignEmployeePayGroup(employeeId, payGroupAssignments) {
  console.log(`\n📤 Assigning PayGroups to Employee (${employeeId})...`);
  
  const endpoint = `/entity/ADVPAU/${CONFIG.endpointVersion}/PayDetails?$expand=PayGroups`;
  
  const body = {
    "EmployeeID": { "value": employeeId },
    "PayGroups": payGroupAssignments.map(pg => ({
      "PayGroupID": { "value": pg.payGroupId },
      "DefaultPayGroup": { "value": pg.isDefault || false },
      "AnnualSalary": { "value": pg.annualSalary },
      "CalendarID": { "value": pg.calendarId || 'AUCALENDAR' },
      "EffectiveDate": { "value": pg.effectiveDate || new Date().toISOString() },
      "HoursPerDay": { "value": pg.hoursPerDay || 7.6 }
    }))
  };

  const res = await makeRequest(endpoint, 'PUT', {}, body);
  
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ Employee PayGroups assigned successfully!');
    return res.body;
  } else {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// GET EMPLOYEE PAY GROUPS (to retrieve auto-generated IDs)
// ═══════════════════════════════════════════════════════════════

async function getEmployeePayGroups(employeeId) {
  console.log(`\n📤 Retrieving PayGroups for Employee (${employeeId})...`);
  
  const endpoint = `/entity/ADVPAU/${CONFIG.endpointVersion}/PayDetails/${employeeId}?$expand=PayGroups`;
  
  const res = await makeRequest(endpoint, 'GET');
  
  if (res.status === 200) {
    console.log(`✅ Retrieved ${res.body.PayGroups?.length || 0} pay groups`);
    return res.body.PayGroups || [];
  } else {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// UPDATE EXISTING EMPLOYEE PAY GROUP
// ═══════════════════════════════════════════════════════════════

async function updateEmployeePayGroup(employeeId, payGroupCode, updates) {
  console.log(`\n📤 Updating PayGroup (${payGroupCode}) for Employee (${employeeId})...`);
  
  const endpoint = `/entity/ADVPAU/${CONFIG.endpointVersion}/PayDetails?$expand=PayGroups`;
  
  const body = {
    "EmployeeID": { "value": employeeId },
    "PayGroups": [
      {
        "EmployeePayGroupCode": { "value": payGroupCode }, // Required for updates
        ...updates
      }
    ]
  };

  const res = await makeRequest(endpoint, 'PUT', {}, body);
  
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ PayGroup updated successfully!');
    return true;
  } else {
    console.log('❌ Failed:', res.status, JSON.stringify(res.body, null, 2));
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════
// MAIN WORKFLOW
// ═══════════════════════════════════════════════════════════════

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('MYOB ACUMATICA - PAYGROUP MANAGEMENT');
  console.log('═══════════════════════════════════════════════════');
  console.log('');

  // ── Step 1: Create a new PayGroup ─────────────────────────
  const newPayGroup = {
    "PayGroupID": { "value": "NDISWEEKLY" },
    "Description": { "value": "NDIS Weekly Pay Group" },
    "CalendarID": { "value": "AUCALENDAR" },
    "PayPeriodType": { "value": "Weekly" },
    // Add other required fields based on your Acumatica setup
  };

  const createdPayGroup = await createPayGroup(newPayGroup);
  if (!createdPayGroup) {
    console.log('\n❌ Failed to create PayGroup');
    return;
  }

  // ── Step 2: Assign employee to PayGroup ─────────────────────
  const employeeId = 'EMP000111';
  const payGroupAssignments = [
    {
      payGroupId: 'NDISWEEKLY',
      isDefault: true,
      annualSalary: 85000,
      calendarId: 'AUCALENDAR',
      effectiveDate: '2026-05-01T00:00:00+10:00',
      hoursPerDay: 7.6
    },
    {
      payGroupId: 'ESSMONTHLYPAY', // Another existing pay group
      isDefault: false,
      annualSalary: 85000,
      hoursPerDay: 7.6
    }
  ];

  const assigned = await assignEmployeePayGroup(employeeId, payGroupAssignments);
  if (!assigned) {
    console.log('\n❌ Failed to assign PayGroups');
    return;
  }

  // ── Step 3: Retrieve to get auto-generated EmployeePayGroupCode ──
  const employeePayGroups = await getEmployeePayGroups(employeeId);
  console.log('\n📋 Current PayGroups:');
  employeePayGroups?.forEach(pg => {
    console.log(`  - Code: ${pg.EmployeePayGroupCode?.value}, Group: ${pg.PayGroupID?.value}, Default: ${pg.DefaultPayGroup?.value}`);
  });

  // ── Step 4: Update specific PayGroup (e.g., salary change) ──
  // Use the EmployeePayGroupCode from Step 3 for updates
  const payGroupCodeToUpdate = employeePayGroups?.[0]?.EmployeePayGroupCode?.value;
  if (payGroupCodeToUpdate) {
    await updateEmployeePayGroup(employeeId, payGroupCodeToUpdate, {
      "AnnualSalary": { "value": 90000 }
    });
  }

  console.log('\n═══════════════════════════════════════════════════');
  console.log('✅ PAYGROUP WORKFLOW COMPLETE');
  console.log('═══════════════════════════════════════════════════');
}

main().catch(e => console.error('💥', e.message));