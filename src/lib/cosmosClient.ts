import { CosmosClient, Container, Database, StoredProcedure } from '@azure/cosmos';
import https from 'https';

let cosmosClient: CosmosClient | null = null;
let database: Database | null = null;
let container: Container | null = null;
let storedProcedure: StoredProcedure | null = null;

/**
 * Get or create Cosmos DB client (singleton pattern)
 */
export function getCosmosClient(): CosmosClient {
  if (!cosmosClient) {
    const endpoint = process.env.COSMOS_ENDPOINT;
    const key = process.env.COSMOS_KEY;

    if (!endpoint || !key) {
      throw new Error('COSMOS_ENDPOINT and COSMOS_KEY environment variables are required');
    }

    // エミュレータの自己署名証明書を許可するための設定
    const agent = new https.Agent({
      rejectUnauthorized: false,
    });

    cosmosClient = new CosmosClient({
      endpoint,
      key,
      agent,
    });
  }
  return cosmosClient;
}

/**
 * Get the rate limits container
 */
export async function getContainer(): Promise<Container> {
  if (!container) {
    const client = getCosmosClient();
    const databaseId = process.env.COSMOS_DATABASE || 'ratelimiter';
    const containerId = process.env.COSMOS_CONTAINER || 'RateLimits';

    database = client.database(databaseId);
    container = database.container(containerId);
  }
  return container;
}

/**
 * Get the stored procedure for atomic increment
 */
export async function getStoredProcedure(): Promise<StoredProcedure> {
  if (!storedProcedure) {
    const containerRef = await getContainer();
    storedProcedure = containerRef.scripts.storedProcedure('incrementCounter');
  }
  return storedProcedure;
}

/**
 * The stored procedure JavaScript code for atomic rate limit increment.
 *
 * This runs inside Cosmos DB with ACID guarantees within a partition.
 *
 * Logic:
 * 1. Calculate current window start time
 * 2. Try to read existing document for this userId
 * 3. If document exists and is in current window:
 *    - Check if count < maxRequests
 *    - If yes: increment and return allowed=true
 *    - If no: return allowed=false (rate limited)
 * 4. If document doesn't exist or is from old window:
 *    - Create/replace with count=1 and return allowed=true
 */
export const STORED_PROCEDURE_CODE = `
function incrementCounter(userId, maxRequests, windowSeconds, shardId) {
    var context = getContext();
    var container = context.getCollection();
    var response = context.getResponse();

    var now = Math.floor(Date.now() / 1000);
    var windowStart = Math.floor(now / windowSeconds) * windowSeconds;
    var ttl = windowSeconds * 2; // TTL = 2x window for safety

    // Document ID includes shard if provided
    var docId = shardId ? userId + "#" + shardId : userId;
    var docLink = container.getAltLink() + "/docs/" + docId;

    // Try to read the existing document
    var isAccepted = container.readDocument(docLink, {}, function(err, doc) {
        if (err) {
            if (err.number === 404) {
                // Document doesn't exist, create new one with count=1
                createNewDocument();
            } else {
                throw new Error("Read failed: " + err.message);
            }
        } else {
            // Document exists, check if it's in current window
            if (doc.windowStart === windowStart) {
                // Same window, check limit
                if (doc.count < maxRequests) {
                    // Increment counter
                    doc.count++;
                    doc.ttl = ttl;

                    var replaceAccepted = container.replaceDocument(doc._self, doc, function(replaceErr) {
                        if (replaceErr) {
                            throw new Error("Replace failed: " + replaceErr.message);
                        }
                        response.setBody({
                            allowed: true,
                            count: doc.count,
                            windowStart: windowStart,
                            isNewWindow: false
                        });
                    });
                    if (!replaceAccepted) throw new Error("Replace not accepted");
                } else {
                    // Limit exceeded
                    response.setBody({
                        allowed: false,
                        count: doc.count,
                        windowStart: windowStart,
                        isNewWindow: false
                    });
                }
            } else {
                // Old window, reset counter
                doc.windowStart = windowStart;
                doc.count = 1;
                doc.ttl = ttl;

                var resetAccepted = container.replaceDocument(doc._self, doc, function(resetErr) {
                    if (resetErr) {
                        throw new Error("Reset failed: " + resetErr.message);
                    }
                    response.setBody({
                        allowed: true,
                        count: 1,
                        windowStart: windowStart,
                        isNewWindow: true
                    });
                });
                if (!resetAccepted) throw new Error("Reset not accepted");
            }
        }
    });

    if (!isAccepted) throw new Error("Read not accepted");

    function createNewDocument() {
        var newDoc = {
            id: docId,
            userId: userId,
            windowStart: windowStart,
            count: 1,
            ttl: ttl
        };

        var createAccepted = container.createDocument(
            container.getAltLink(),
            newDoc,
            function(createErr) {
                if (createErr) {
                    // Handle race condition where another request created the doc
                    if (createErr.number === 409) {
                        // Conflict - retry by reading again
                        throw new Error("CONFLICT_RETRY");
                    }
                    throw new Error("Create failed: " + createErr.message);
                }
                response.setBody({
                    allowed: true,
                    count: 1,
                    windowStart: windowStart,
                    isNewWindow: true
                });
            }
        );
        if (!createAccepted) throw new Error("Create not accepted");
    }
}
`;

/**
 * Initialize the stored procedure (create if not exists)
 */
export async function initializeStoredProcedure(): Promise<void> {
  const containerRef = await getContainer();

  try {
    // Try to replace existing stored procedure
    await containerRef.scripts.storedProcedure('incrementCounter').replace({
      id: 'incrementCounter',
      body: STORED_PROCEDURE_CODE
    });
    console.log('Stored procedure updated');
  } catch (error: any) {
    if (error.code === 404) {
      // Create new stored procedure
      await containerRef.scripts.storedProcedures.create({
        id: 'incrementCounter',
        body: STORED_PROCEDURE_CODE
      });
      console.log('Stored procedure created');
    } else {
      throw error;
    }
  }
}
