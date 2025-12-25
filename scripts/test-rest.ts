/**
 * Cosmos DB REST API 直接テスト
 */
import crypto from 'crypto';
import https from 'https';

const COSMOS_ENDPOINT = 'https://127.0.0.1:8081';
const COSMOS_KEY = 'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';

// 認証トークンを生成
function generateAuthToken(
  verb: string,
  resourceType: string,
  resourceId: string,
  date: string,
  masterKey: string
): string {
  const text = `${verb.toLowerCase()}\n${resourceType.toLowerCase()}\n${resourceId}\n${date.toLowerCase()}\n\n`;
  const body = Buffer.from(text, 'utf8');
  const key = Buffer.from(masterKey, 'base64');
  const signature = crypto.createHmac('sha256', key).update(body).digest('base64');
  return encodeURIComponent(`type=master&ver=1.0&sig=${signature}`);
}

async function listDatabases(): Promise<void> {
  const date = new Date().toUTCString();
  const auth = generateAuthToken('GET', 'dbs', '', date, COSMOS_KEY);

  const url = new URL('/dbs', COSMOS_ENDPOINT);

  console.log('Making request to:', url.toString());
  console.log('Date:', date);

  const agent = new https.Agent({ rejectUnauthorized: false });

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': auth,
      'x-ms-version': '2018-12-31',
      'x-ms-date': date,
      'Content-Type': 'application/json',
    },
    // @ts-ignore - agent is valid for Node.js fetch
    agent,
  });

  console.log('Status:', response.status);
  const body = await response.text();
  console.log('Response:', body);
}

async function main() {
  console.log('Testing Cosmos DB REST API directly...\n');

  const timeout = setTimeout(() => {
    console.error('Operation timed out after 10 seconds');
    process.exit(1);
  }, 10000);

  try {
    await listDatabases();
    clearTimeout(timeout);
  } catch (error: any) {
    clearTimeout(timeout);
    console.error('Error:', error.message);
  }
}

main();
