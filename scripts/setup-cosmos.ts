/**
 * Cosmos DB セットアップスクリプト
 * データベースとコンテナを作成し、Stored Procedure を登録
 */

import { CosmosClient, ConnectionMode } from '@azure/cosmos';
import https from 'https';
import { STORED_PROCEDURE_CODE } from '../src/lib/cosmosClient.js';

const COSMOS_ENDPOINT = process.env.COSMOS_ENDPOINT || 'https://127.0.0.1:8081';
const COSMOS_KEY = process.env.COSMOS_KEY || 'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==';
const DATABASE_NAME = process.env.COSMOS_DATABASE || 'ratelimiter';
const CONTAINER_NAME = process.env.COSMOS_CONTAINER || 'RateLimits';

async function main() {
  console.log('Connecting to Cosmos DB...');
  console.log(`Endpoint: ${COSMOS_ENDPOINT}`);

  // エミュレータの自己署名証明書を許可
  const agent = new https.Agent({
    rejectUnauthorized: false,
  });

  const client = new CosmosClient({
    endpoint: COSMOS_ENDPOINT,
    key: COSMOS_KEY,
    agent,
    connectionPolicy: {
      connectionMode: ConnectionMode.Gateway,
      requestTimeout: 30000,
    },
  });

  // データベース作成
  console.log(`Creating database: ${DATABASE_NAME}`);
  const { database } = await client.databases.createIfNotExists({
    id: DATABASE_NAME,
  });
  console.log('Database ready.');

  // コンテナ作成
  console.log(`Creating container: ${CONTAINER_NAME}`);
  const { container } = await database.containers.createIfNotExists({
    id: CONTAINER_NAME,
    partitionKey: {
      paths: ['/id'],
    },
    defaultTtl: -1, // ドキュメントの TTL を有効化
  });
  console.log('Container ready.');

  // Stored Procedure 登録
  console.log('Registering stored procedure: incrementCounter');
  try {
    await container.scripts.storedProcedures.create({
      id: 'incrementCounter',
      body: STORED_PROCEDURE_CODE,
    });
    console.log('Stored procedure created.');
  } catch (error: any) {
    if (error.code === 409) {
      // 既に存在する場合は更新
      await container.scripts.storedProcedure('incrementCounter').replace({
        id: 'incrementCounter',
        body: STORED_PROCEDURE_CODE,
      });
      console.log('Stored procedure updated.');
    } else {
      throw error;
    }
  }

  console.log('');
  console.log('Setup complete!');
  console.log('');
  console.log('You can now start the Azure Functions with:');
  console.log('  npm start');
}

main().catch((error) => {
  console.error('Setup failed:', error);
  process.exit(1);
});
