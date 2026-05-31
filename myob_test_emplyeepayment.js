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

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('FINAL ATTEMPT: EXACT MYOB DOCUMENTATION FORMAT');
  console.log('═══════════════════════════════════════════════════\n');

  const token = await refreshAccessToken();

  // Payload EXACTLY matching MYOB documentation format
  const payload = {
    Employee: {
      UID: "781f4891-f6b3-4179-aa20-af383df585c5"
    },
    PayPeriodStartDate: "2026-05-15T00:00:00",
    PayPeriodEndDate: "2026-05-21T00:00:00",
    PaymentDate: "2026-05-22T00:00:00",
    PayFrequency: "Weekly",
    GrossPay: 1200.00,
    NetPay: 1000.00,
    Lines: [
      {
        PayrollCategory: {
          UID: "944fef3e-8ecd-46a8-88f3-c45062ad5a35",
          Name: "Base Hourly",
          Type: "Wage"
        },
        Hours: 40,
        CalculationRate: 30.00,
        Amount: 1200.00,
        YearToDate: 0.0
      },
      {
        PayrollCategory: {
          UID: "9f146b78-6b7e-4706-9b87-e04325a700a0",
          Name: "PAYG Withholding",
          Type: "Tax"
        },
        Hours: null,
        CalculationRate: null,
        Amount: -200.00,
        YearToDate: 0.0
      }
    ]
  };

  const jsonBody = JSON.stringify(payload);

  console.log('📤 POST /Payroll/EmployeePayment');
  console.log('Payload:', JSON.stringify(payload, null, 2));

  const headers = {
    'Authorization': `Bearer ${token}`,
    'x-myobapi-key': CONFIG.apiKey,
    'x-myobapi-version': CONFIG.apiVersion,
    'x-myobapi-cftoken': Buffer.from(':').toString('base64'),
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  };

  const res = await makeRequest('api.myob.com', `/accountright/${CONFIG.companyFileId}/Payroll/EmployeePayment`, 'POST', headers, jsonBody);

  console.log(`\n📡 Status: ${res.status}`);
  if (res.status >= 200 && res.status < 300) {
    console.log('✅ SUCCESS!');
    console.log(JSON.stringify(res.body, null, 2));
  } else {
    console.log('❌ Failed:', JSON.stringify(res.body, null, 2) || res.body);

    if (res.status === 406) {
      console.log('\n⚠️  406 = Not Acceptable');
      console.log('This likely means the endpoint does not support POST at all.');
      console.log('EmployeePayment may be READ-ONLY in the API.');
    }
  }
}

main().catch(e => console.error('💥', e.message));