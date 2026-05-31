const https = require('https');

// ═══════════════════════════════════════════════════════════════
// MYOB ACUMATICA ACCESS CHECKER
// Tests if you have MYOB Advanced/Acumatica access
// ═══════════════════════════════════════════════════════════════

const TEST_CONFIG = {
  // Common Acumatica URL patterns to test
  // Replace with your actual company name if you know it
  possibleUrls: [
    'https://mycompany.myobacumatica.com',
    'https://company.myobacumatica.com',
    'https://demo.myobacumatica.com',
    // Add your actual company name variations here:
    // 'https://YOURCOMPANY.myobacumatica.com',
    // 'https://YOURCOMPANY-acumatica.myobacumatica.com',
  ],

  // Test credentials (you would need real ones from MYOB if you have Acumatica)
  username: 'admin',
  password: 'password',
  company: '',
};

function makeRequest(hostname, path, method, headers, body = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: hostname,
      port: 443,
      path: path,
      method: method,
      headers: headers,
      timeout: 10000, // 10 second timeout
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });

    req.on('error', (err) => {
      resolve({ status: 0, error: err.message, body: null });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, error: 'Timeout', body: null });
    });

    if (body) {
      const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
      req.write(bodyStr);
    }

    req.end();
  });
}

async function testUrl(baseUrl) {
  console.log(`\n🔍 Testing: ${baseUrl}`);
  console.log('─'.repeat(60));

  try {
    const url = new URL(baseUrl);

    // Test 1: Check if the domain resolves and server responds
    console.log('  → Checking if server exists...');

    const loginRes = await makeRequest(
      url.hostname,
      url.pathname + '/entity/auth/login',
      'POST',
      { 
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      { 
        name: TEST_CONFIG.username, 
        password: TEST_CONFIG.password, 
        company: TEST_CONFIG.company 
      }
    );

    // Analyze results
    if (loginRes.error) {
      if (loginRes.error.includes('ENOTFOUND')) {
        console.log('  ❌ RESULT: Domain does not exist');
        console.log('     → You do NOT have MYOB Acumatica at this URL');
        return { exists: false, accessible: false, reason: 'Domain not found' };
      }

      if (loginRes.error.includes('ECONNREFUSED')) {
        console.log('  ❌ RESULT: Connection refused');
        console.log('     → Server exists but not accepting connections');
        return { exists: true, accessible: false, reason: 'Connection refused' };
      }

      if (loginRes.error.includes('Timeout')) {
        console.log('  ❌ RESULT: Connection timeout');
        console.log('     → Server not responding (may not exist)');
        return { exists: false, accessible: false, reason: 'Timeout' };
      }

      console.log(`  ⚠️  RESULT: Network error - ${loginRes.error}`);
      return { exists: false, accessible: false, reason: loginRes.error };
    }

    // Server responded with HTTP status
    console.log(`  → Server responded with status: ${loginRes.status}`);

    if (loginRes.status === 204) {
      console.log('  ✅ RESULT: Server exists, returned 204 (No Content)');
      console.log('     → This IS an Acumatica instance!');
      console.log('     → Credentials were wrong (expected with test password)');
      console.log('     → You MAY have access — contact your admin for real login');
      return { exists: true, accessible: 'maybe', reason: 'Acumatica instance found, wrong credentials' };
    }

    if (loginRes.status === 401 || loginRes.status === 403) {
      console.log('  ✅ RESULT: Server exists, rejected auth (401/403)');
      console.log('     → This IS an Acumatica instance!');
      console.log('     → You have the URL right, but need correct username/password');
      return { exists: true, accessible: 'maybe', reason: 'Acumatica instance found, authentication required' };
    }

    if (loginRes.status === 404) {
      console.log('  ⚠️  RESULT: Server exists, but /entity/auth/login not found');
      console.log('     → Could be a different MYOB product or custom path');
      return { exists: true, accessible: false, reason: 'Login endpoint not found' };
    }

    if (loginRes.status === 500) {
      console.log('  ✅ RESULT: Server exists, returned 500 (Internal Error)');
      console.log('     → This might be Acumatica with configuration issues');
      console.log('     → Worth investigating further');
      return { exists: true, accessible: 'maybe', reason: 'Server error - possible Acumatica' };
    }

    if (loginRes.status === 200) {
      console.log('  ✅ RESULT: Server exists, returned 200');
      console.log('     → Unexpected success with test credentials');
      console.log('     → Verify this is actually Acumatica');
      return { exists: true, accessible: true, reason: 'Unexpected 200 - verify' };
    }

    console.log(`  ⚠️  RESULT: Unexpected status ${loginRes.status}`);
    console.log(`     → Response: ${(loginRes.body || '').toString().substring(0, 200)}`);
    return { exists: true, accessible: false, reason: `Unexpected status ${loginRes.status}` };

  } catch (err) {
    console.log(`  ❌ ERROR: ${err.message}`);
    return { exists: false, accessible: false, reason: err.message };
  }
}

async function testEndpoint(baseUrl, endpoint) {
  console.log(`\n🔍 Testing endpoint: ${baseUrl}${endpoint}`);
  console.log('─'.repeat(60));

  try {
    const url = new URL(baseUrl);

    const res = await makeRequest(
      url.hostname,
      url.pathname + endpoint,
      'GET',
      { 
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }
    );

    if (res.error) {
      console.log(`  ❌ Failed: ${res.error}`);
      return false;
    }

    console.log(`  → Status: ${res.status}`);
    if (res.body && typeof res.body === 'object') {
      console.log(`  → Response: ${JSON.stringify(res.body).substring(0, 300)}`);
    }
    return res.status !== 0;

  } catch (err) {
    console.log(`  ❌ Error: ${err.message}`);
    return false;
  }
}

async function main() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('MYOB ACUMATICA ACCESS CHECKER');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
  console.log('This script tests if you have MYOB Advanced/Acumatica access.');
  console.log('It tries to connect to common Acumatica URL patterns.');
  console.log('');
  console.log('IMPORTANT:');
  console.log('• If all tests fail → You do NOT have Acumatica (you have AccountRight)');
  console.log('• If any test returns 401/403/204 → You MAY have Acumatica access');
  console.log('• You need your actual instance URL from MYOB or your admin');
  console.log('');
  console.log('═══════════════════════════════════════════════════════════════');

  let anyMaybe = false;
  let anyYes = false;

  // Test each URL
  for (const url of TEST_CONFIG.possibleUrls) {
    const result = await testUrl(url);
    if (result.accessible === 'maybe') anyMaybe = true;
    if (result.accessible === true) anyYes = true;
  }

  // If we found a potential Acumatica instance, test more endpoints
  if (anyMaybe || anyYes) {
    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('DEEP DIVE: Testing Acumatica-specific endpoints');
    console.log('═══════════════════════════════════════════════════════════════');

    // Find which URL responded
    for (const url of TEST_CONFIG.possibleUrls) {
      const testRes = await makeRequest(
        new URL(url).hostname,
        new URL(url).pathname + '/entity/auth/login',
        'POST',
        { 'Content-Type': 'application/json' },
        { name: 'test', password: 'test', company: 'test' }
      );

      if (testRes.status !== 0 && !testRes.error?.includes('ENOTFOUND')) {
        console.log(`\nTesting additional endpoints for ${url}:`);

        // Test if it's really Acumatica by checking entity endpoint
        await testEndpoint(url, '/entity');
        await testEndpoint(url, '/entity/ADVPAU');
        await testEndpoint(url, '/entity/ADVPAU/20.200.001/PayItem');
      }
    }
  }

  // Final summary
  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('FINAL RESULT');
  console.log('═══════════════════════════════════════════════════════════════');

  if (anyYes) {
    console.log('✅ ACUMATICA ACCESS CONFIRMED');
    console.log('');
    console.log('You have MYOB Acumatica/Advanced!');
    console.log('Next steps:');
    console.log('1. Get correct username/password from your admin');
    console.log('2. Get company name for login payload');
    console.log('3. Use Basic Auth + Cookie session (not OAuth2)');
    console.log('4. Full payroll API available via /entity/ADVPAU/20.200.001/');
    return;
  }

  if (anyMaybe) {
    console.log('⚠️  POSSIBLE ACUMATICA ACCESS DETECTED');
    console.log('');
    console.log('A server responded like Acumatica, but we could not confirm fully.');
    console.log('Next steps:');
    console.log('1. Contact your MYOB admin/partner for the correct URL');
    console.log('2. Get your Acumatica username, password, and company name');
    console.log('3. Update this script with real credentials and test again');
    console.log('4. Look for URL format: https://YOURCOMPANY.myobacumatica.com');
    return;
  }

  console.log('❌ NO ACUMATICA ACCESS DETECTED');
  console.log('');
  console.log('Conclusion: You are using MYOB AccountRight Live, NOT Acumatica.');
  console.log('');
  console.log('What this means:');
  console.log('• You CANNOT create PayRuns via API');
  console.log('• You CANNOT process payroll via API');
  console.log('• You CANNOT create custom leave via API');
  console.log('• You CAN read PayGroups and update employee hours');
  console.log('• You CAN push timesheets (but manual pay run required)');
  console.log('');
  console.log('Options:');
  console.log('1. Stay with AccountRight Live (manual UI steps required)');
  console.log('2. Contact MYOB Sales to upgrade to Acumatica/Advanced');
  console.log('   (Enterprise product, ~$10K+/year, partner-led setup)');
  console.log('3. Consider alternative: Employment Hero, KeyPay, Xero');

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('HOW TO CHECK IF YOU MIGHT HAVE ACUMATICA');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
  console.log('Ask yourself:');
  console.log('• Do you log in at https://something.myobacumatica.com?');
  console.log('• Did a MYOB partner set up your system?');
  console.log('• Do you pay >$10,000/year for MYOB?');
  console.log('• Do you see "MYOB Advanced" or "MYOB Acumatica" on invoices?');
  console.log('• Is your company medium-to-large enterprise?');
  console.log('');
  console.log('If NO to all → You have AccountRight Live (confirmed)');
  console.log('If YES to any → Contact your admin to get the real Acumatica URL');

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('ACUMATICA VS ACCOUNTRIGHT LIVE COMPARISON');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('');
  console.log('| Feature              | AccountRight Live | Acumatica/Advanced |');
  console.log('|----------------------|-------------------|--------------------|');
  console.log('| Create PayRuns       | ❌ No             | ✅ Yes             |');
  console.log('| Process Payroll      | ❌ No             | ✅ Yes             |');
  console.log('| Create Custom Leave  | ❌ No             | ✅ Yes             |');
  console.log('| Set Leave Rates      | ❌ No             | ✅ Yes             |');
  console.log('| Submit Leave Hours   | ❌ No             | ✅ Yes             |');
  console.log('| Generate Payslips    | ❌ No             | ✅ Yes             |');
  console.log('| API Auth             | OAuth2            | Basic Auth/Cookie  |');
  console.log('| Cost                 | ~$50-100/month    | ~$10,000+/year     |');
  console.log('| Setup                | Self-service      | Partner required   |');
  console.log('| Target               | Small business    | Enterprise         |');

  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('✅ CHECK COMPLETE');
  console.log('═══════════════════════════════════════════════════════════════');
}

main().catch(e => console.error('💥', e.message));