// ============================================================================
// Distributed Rate Limiter Infrastructure
// Azure Functions + Cosmos DB (Serverless) + Application Insights
// ============================================================================

@description('Base name for all resources')
param baseName string = 'ratelimiter'

@description('Location for all resources')
param location string = resourceGroup().location

@description('Rate limit mode: singleKey or sharded')
@allowed(['singleKey', 'sharded'])
param rateLimitMode string = 'singleKey'

@description('Maximum requests per window')
param rateLimitRequests int = 10

@description('Window size in seconds')
param rateLimitWindowSeconds int = 10

@description('Number of shards (only used in sharded mode)')
param shardCount int = 10

// Unique suffix for globally unique names
var uniqueSuffix = uniqueString(resourceGroup().id)
var functionAppName = '${baseName}-func-${uniqueSuffix}'
var storageAccountName = 'st${take(replace(baseName, '-', ''), 10)}${take(uniqueSuffix, 8)}'
var cosmosAccountName = '${baseName}-cosmos-${uniqueSuffix}'
var appInsightsName = '${baseName}-insights-${uniqueSuffix}'
var hostingPlanName = '${baseName}-plan-${uniqueSuffix}'

// ============================================================================
// Storage Account (required for Azure Functions)
// ============================================================================
resource storageAccount 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: storageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

// ============================================================================
// Cosmos DB Account (Serverless for cost optimization)
// ============================================================================
resource cosmosAccount 'Microsoft.DocumentDB/databaseAccounts@2023-11-15' = {
  name: cosmosAccountName
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [
      {
        locationName: location
        failoverPriority: 0
        isZoneRedundant: false
      }
    ]
    // Serverless capacity mode for cost optimization
    capabilities: [
      {
        name: 'EnableServerless'
      }
    ]
    // Session consistency is sufficient for rate limiting
    // (Strong would be more accurate but more expensive)
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
  }
}

// Cosmos DB Database
resource cosmosDatabase 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2023-11-15' = {
  parent: cosmosAccount
  name: 'ratelimiter'
  properties: {
    resource: {
      id: 'ratelimiter'
    }
  }
}

// Cosmos DB Container with TTL enabled
resource cosmosContainer 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2023-11-15' = {
  parent: cosmosDatabase
  name: 'RateLimits'
  properties: {
    resource: {
      id: 'RateLimits'
      partitionKey: {
        paths: ['/id']
        kind: 'Hash'
      }
      // Enable TTL for automatic document cleanup
      defaultTtl: -1 // Inherit TTL from document
      indexingPolicy: {
        indexingMode: 'consistent'
        automatic: true
        includedPaths: [
          {
            path: '/*'
          }
        ]
        excludedPaths: [
          {
            path: '/"_etag"/?'
          }
        ]
      }
    }
  }
}

// ============================================================================
// Application Insights
// ============================================================================
resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: appInsightsName
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
  }
}

// ============================================================================
// App Service Plan (Consumption for cost optimization)
// ============================================================================
resource hostingPlan 'Microsoft.Web/serverfarms@2023-01-01' = {
  name: hostingPlanName
  location: location
  sku: {
    name: 'Y1'
    tier: 'Dynamic'
  }
  properties: {
    reserved: true // Linux
  }
}

// ============================================================================
// Azure Function App
// ============================================================================
resource functionApp 'Microsoft.Web/sites@2023-01-01' = {
  name: functionAppName
  location: location
  kind: 'functionapp,linux'
  properties: {
    serverFarmId: hostingPlan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|20'
      appSettings: [
        {
          name: 'AzureWebJobsStorage'
          value: 'DefaultEndpointsProtocol=https;AccountName=${storageAccount.name};EndpointSuffix=${environment().suffixes.storage};AccountKey=${storageAccount.listKeys().keys[0].value}'
        }
        {
          name: 'FUNCTIONS_EXTENSION_VERSION'
          value: '~4'
        }
        {
          name: 'FUNCTIONS_WORKER_RUNTIME'
          value: 'node'
        }
        {
          name: 'WEBSITE_NODE_DEFAULT_VERSION'
          value: '~20'
        }
        {
          name: 'COSMOS_ENDPOINT'
          value: cosmosAccount.properties.documentEndpoint
        }
        {
          name: 'COSMOS_KEY'
          value: cosmosAccount.listKeys().primaryMasterKey
        }
        {
          name: 'COSMOS_DATABASE'
          value: cosmosDatabase.name
        }
        {
          name: 'COSMOS_CONTAINER'
          value: cosmosContainer.name
        }
        {
          name: 'RATE_LIMIT_REQUESTS'
          value: string(rateLimitRequests)
        }
        {
          name: 'RATE_LIMIT_WINDOW_SECONDS'
          value: string(rateLimitWindowSeconds)
        }
        {
          name: 'RATE_LIMIT_MODE'
          value: rateLimitMode
        }
        {
          name: 'RATE_LIMIT_SHARD_COUNT'
          value: string(shardCount)
        }
        {
          name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
          value: appInsights.properties.ConnectionString
        }
      ]
    }
  }
}

// ============================================================================
// Outputs
// ============================================================================
output functionAppName string = functionApp.name
output functionAppUrl string = 'https://${functionApp.properties.defaultHostName}'
output cosmosAccountName string = cosmosAccount.name
output cosmosEndpoint string = cosmosAccount.properties.documentEndpoint
output appInsightsName string = appInsights.name
output appInsightsInstrumentationKey string = appInsights.properties.InstrumentationKey
