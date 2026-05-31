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

async function testValue(token, standardPayUid, currentPay, testHours, label) {
  console.log(`\n📤 Testing ${label} (${testHours} hrs)...`);

  const updatedPay = JSON.parse(JSON.stringify(currentPay));
  updatedPay.PayrollCategories = updatedPay.PayrollCategories.map(cat => {
    if (cat.PayrollCategory?.Name?.toLowerCase().includes('base hourly')) {
      return { ...cat, Hours: testHours };
    }
    return cat;
  });

  const jsonBody = JSON.stringify(updatedPay);
  const headers = getHeaders(token, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(jsonBody)
  });

  const res = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'PUT', headers, jsonBody);

  console.log(`📡 Status: ${res.status}`);
  if (res.status >= 200 && res.status < 300) {
    console.log(`✅ SUCCESS! Base Hourly set to ${testHours}`);
    return true;
  } else {
    console.log(`❌ Failed: ${JSON.stringify(res.body, null, 2)}`);
    return false;
  }
}

async function main() {
  console.log('═══════════════════════════════════════════════════');
  console.log('TEST: FIND MINIMUM BASE HOURLY VALUE VIA API');
  console.log('═══════════════════════════════════════════════════');

  const token = await refreshAccessToken();
  const standardPayUid = '940ffed1-e692-45c1-932f-d69e2c994a1e';

  // Get current Standard Pay
  const spRes = await makeRequest(API_HOST, `/accountright/${CONFIG.companyFileId}/Contact/EmployeeStandardPay/${standardPayUid}`, 'GET', getHeaders(token));

  if (spRes.status !== 200) {
    console.error('❌ Failed to fetch standard pay');
    return;
  }

  console.log(`\nCurrent Base Hourly: ${spRes.body.PayrollCategories?.find(c => c.PayrollCategory?.Name?.toLowerCase().includes('base hourly'))?.Hours}`);
  console.log(`RowVersion: ${spRes.body.RowVersion}`);

  // Test various values to find the minimum
  const tests = [
    { hours: 0.01, label: '0.01 hrs' },
    { hours: 0.1, label: '0.1 hrs' },
    { hours: 1, label: '1 hr' },
    { hours: 5, label: '5 hrs' },
    { hours: 10, label: '10 hrs' },
    { hours: 20, label: '20 hrs' },
  ];

  for (const test of tests) {
    const success = await testValue(token, standardPayUid, spRes.body, test.hours, test.label);
    if (success) {
      console.log(`\n🎯 FOUND! Minimum working value: ${test.hours} hrs`);

      // Revert back to 40 after testing
      console.log('\n📤 Reverting back to 40 hrs...');
      await testValue(token, standardPayUid, spRes.body, 40, '40 hrs (revert)');
      break;
    }
  }
}

main().catch(e => console.error('💥', e.message));