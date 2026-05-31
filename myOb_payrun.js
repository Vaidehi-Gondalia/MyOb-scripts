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

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('TESTING GET vs POST');
  console.log('═══════════════════════════════════════════════════\n');

  const cftoken = Buffer.from(':').toString('base64');

  // Test 1: GET Company (known to work)
  console.log('1️⃣  GET /Company (known working)...');
  const companyRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Company`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${CONFIG.accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${companyRes.status}\n`);

  // Test 2: GET Payroll/Payslip
  console.log('2️⃣  GET /Payroll/Payslip...');
  const getRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Payroll/Payslip`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${CONFIG.accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'x-myobapi-cftoken': cftoken,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${getRes.status}`);
  console.log('   Response:', JSON.stringify(getRes.body, null, 2), '\n');

  // Test 3: GET Payroll/PayrollCategory
  console.log('3️⃣  GET /Payroll/PayrollCategory...');
  const catRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Payroll/PayrollCategory`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${CONFIG.accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'x-myobapi-cftoken': cftoken,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${catRes.status}`);
  console.log('   Response:', JSON.stringify(catRes.body, null, 2), '\n');

  // Test 4: GET Contact/Employee
  console.log('4️⃣  GET /Contact/Employee...');
  const empRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Contact/Employee`,
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${CONFIG.accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'x-myobapi-cftoken': cftoken,
      'Accept': 'application/json'
    }
  });
  console.log(`   Status: ${empRes.status}`);
  console.log('   Response:', JSON.stringify(empRes.body, null, 2), '\n');

  // Test 5: POST Payslip
  console.log('5️⃣  POST /Payroll/Payslip...');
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
  const postRes = await makeRequest({
    hostname: 'api.myob.com',
    port: 443,
    path: `/accountright/${CONFIG.companyFileId}/Payroll/Payslip`,
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${CONFIG.accessToken}`,
      'x-myobapi-key': CONFIG.apiKey,
      'x-myobapi-version': CONFIG.apiVersion,
      'x-myobapi-cftoken': cftoken,
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(JSON.stringify(payslipData))
    }
  }, JSON.stringify(payslipData));
  console.log(`   Status: ${postRes.status}`);
  console.log('   Response:', JSON.stringify(postRes.body, null, 2));
}

main().catch(e => console.error('💥', e.message));