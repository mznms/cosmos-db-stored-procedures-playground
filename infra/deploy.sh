#!/bin/bash
# ============================================================================
# Deployment Script for Distributed Rate Limiter
# ============================================================================

set -e

# Configuration (modify these)
RESOURCE_GROUP="${RESOURCE_GROUP:-ratelimiter-rg}"
LOCATION="${LOCATION:-japaneast}"
BASE_NAME="${BASE_NAME:-ratelimiter}"
RATE_LIMIT_MODE="${RATE_LIMIT_MODE:-singleKey}"
RATE_LIMIT_REQUESTS="${RATE_LIMIT_REQUESTS:-10}"
RATE_LIMIT_WINDOW_SECONDS="${RATE_LIMIT_WINDOW_SECONDS:-10}"
SHARD_COUNT="${SHARD_COUNT:-10}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}Distributed Rate Limiter Deployment${NC}"
echo -e "${GREEN}========================================${NC}"

# Check if Azure CLI is installed
if ! command -v az &> /dev/null; then
    echo -e "${RED}Error: Azure CLI is not installed.${NC}"
    echo "Please install it from: https://docs.microsoft.com/en-us/cli/azure/install-azure-cli"
    exit 1
fi

# Check if logged in
echo -e "${YELLOW}Checking Azure CLI login status...${NC}"
if ! az account show &> /dev/null; then
    echo -e "${YELLOW}Not logged in. Running 'az login'...${NC}"
    az login
fi

# Show current subscription
SUBSCRIPTION=$(az account show --query name -o tsv)
echo -e "${GREEN}Using subscription: ${SUBSCRIPTION}${NC}"
echo ""

# Confirm deployment
echo "Deployment Configuration:"
echo "  Resource Group: ${RESOURCE_GROUP}"
echo "  Location: ${LOCATION}"
echo "  Base Name: ${BASE_NAME}"
echo "  Rate Limit Mode: ${RATE_LIMIT_MODE}"
echo "  Rate Limit: ${RATE_LIMIT_REQUESTS} requests / ${RATE_LIMIT_WINDOW_SECONDS} seconds"
echo "  Shard Count: ${SHARD_COUNT}"
echo ""
read -p "Proceed with deployment? (y/N) " -n 1 -r
echo ""
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Deployment cancelled."
    exit 0
fi

# Create resource group if it doesn't exist
echo -e "${YELLOW}Creating resource group...${NC}"
az group create \
    --name "${RESOURCE_GROUP}" \
    --location "${LOCATION}" \
    --output none

# Deploy Bicep template
echo -e "${YELLOW}Deploying infrastructure (this may take a few minutes)...${NC}"
DEPLOYMENT_OUTPUT=$(az deployment group create \
    --resource-group "${RESOURCE_GROUP}" \
    --template-file "$(dirname "$0")/main.bicep" \
    --parameters baseName="${BASE_NAME}" \
    --parameters location="${LOCATION}" \
    --parameters rateLimitMode="${RATE_LIMIT_MODE}" \
    --parameters rateLimitRequests="${RATE_LIMIT_REQUESTS}" \
    --parameters rateLimitWindowSeconds="${RATE_LIMIT_WINDOW_SECONDS}" \
    --parameters shardCount="${SHARD_COUNT}" \
    --query properties.outputs -o json)

# Extract outputs
FUNCTION_APP_NAME=$(echo "${DEPLOYMENT_OUTPUT}" | jq -r '.functionAppName.value')
FUNCTION_APP_URL=$(echo "${DEPLOYMENT_OUTPUT}" | jq -r '.functionAppUrl.value')
COSMOS_ACCOUNT_NAME=$(echo "${DEPLOYMENT_OUTPUT}" | jq -r '.cosmosAccountName.value')
APP_INSIGHTS_NAME=$(echo "${DEPLOYMENT_OUTPUT}" | jq -r '.appInsightsName.value')

echo -e "${GREEN}Infrastructure deployed successfully!${NC}"
echo ""

# Build the Function App
echo -e "${YELLOW}Building Function App...${NC}"
cd "$(dirname "$0")/.."
npm install
npm run build

# Deploy the Function App code
echo -e "${YELLOW}Deploying Function App code...${NC}"
func azure functionapp publish "${FUNCTION_APP_NAME}" --typescript

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}Deployment Complete!${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo "Resources:"
echo "  Function App: ${FUNCTION_APP_NAME}"
echo "  Function URL: ${FUNCTION_APP_URL}"
echo "  Cosmos DB: ${COSMOS_ACCOUNT_NAME}"
echo "  App Insights: ${APP_INSIGHTS_NAME}"
echo ""
echo "Test the endpoint:"
echo "  curl -X POST ${FUNCTION_APP_URL}/api/work -H 'X-Api-Key: testuser'"
echo ""
echo "Health check:"
echo "  curl ${FUNCTION_APP_URL}/api/health"
echo ""

# Save deployment info for later use
cat > "$(dirname "$0")/deployment-info.json" << EOF
{
  "resourceGroup": "${RESOURCE_GROUP}",
  "functionAppName": "${FUNCTION_APP_NAME}",
  "functionAppUrl": "${FUNCTION_APP_URL}",
  "cosmosAccountName": "${COSMOS_ACCOUNT_NAME}",
  "appInsightsName": "${APP_INSIGHTS_NAME}",
  "rateLimitMode": "${RATE_LIMIT_MODE}",
  "rateLimitRequests": ${RATE_LIMIT_REQUESTS},
  "rateLimitWindowSeconds": ${RATE_LIMIT_WINDOW_SECONDS},
  "shardCount": ${SHARD_COUNT}
}
EOF

echo -e "${GREEN}Deployment info saved to infra/deployment-info.json${NC}"
