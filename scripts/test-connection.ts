/**
 * Cosmos DB 接続テスト
 */
import { CosmosClient } from '@azure/cosmos';
import https from 'https';

const COSMOS_ENDPOINT = 'https://127.0.0.1:8081';
const COSMOS_KEY = 'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';

async function main() {
  console.log('Testing connection to Cosmos DB Emulator...');
  console.log(`Endpoint: ${COSMOS_ENDPOINT}`);
  console.log('');

  const agent = new https.Agent({
    rejectUnauthorized: false,
  });

  const client = new CosmosClient({
    endpoint: COSMOS_ENDPOINT,
    key: COSMOS_KEY,
    agent,
  });

  console.log('Attempting to list databases...');

  // タイムアウト設定
  const timeout = setTimeout(() => {
    console.error('Operation timed out after 10 seconds');
    process.exit(1);
  }, 10000);

  try {
    const { resources: databases } = await client.databases.readAll().fetchAll();
    clearTimeout(timeout);
    console.log('Success! Found databases:', databases.map(d => d.id));
  } catch (error: any) {
    clearTimeout(timeout);
    console.error('Error:', error.message);
    console.error('Code:', error.code);
    if (error.body) {
      console.error('Body:', error.body);
    }
  }
}

main();
