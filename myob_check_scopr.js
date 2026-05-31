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

async function refreshAccessToken() {
  const body = [
    `client_id=${encodeURIComponent(env.MYOB_CLIENT_ID || '0632fd17-9d61-42eb-8a05-072595407200')}`,
    `client_secret=${encodeURIComponent(env.MYOB_CLIENT_SECRET || 'j8500eylDoiO6rUPzPXbwyT3')}`,
    `refresh_token=${encodeURIComponent(env.MYOB_REFRESH_TOKEN)}`,
    `grant_type=refresh_token`
  ].join('&');

  const res = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'secure.myob.com',
      port: 443,
      path: '/oauth2/v1/authorize',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });

  return res.body.access_token;
}

async function checkScopes(token) {
  console.log('═══════════════════════════════════════════════════');
  console.log('CHECKING AVAILABLE SCOPES & ENDPOINTS');
  console.log('═══════════════════════════════════════════════════\n');

  const res = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.myob.com',
      port: 443,
      path: '/accountright/DataScopes',
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'x-myobapi-key': env.MYOB_API_KEY || '0632fd17-9d61-42eb-8a05-072595407200',
        'x-myobapi-version': 'v2',
        'Accept': 'application/json'
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    req.end();
  });

  console.log('Status:', res.status);
  if (res.status === 200) {
    console.log('Available scopes and endpoints:');
    console.log(JSON.stringify(res.body, null, 2));
  } else {
    console.log('Error:', res.body);
  }
}

async function main() {
  const token = await refreshAccessToken();
  await checkScopes(token);
}

main().catch(e => console.error('💥', e.message));