#!/bin/bash
# ============================================================================
# Switch Rate Limiter Mode
# ============================================================================

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Load deployment info
SCRIPT_DIR="$(dirname "$0")"
if [ ! -f "${SCRIPT_DIR}/deployment-info.json" ]; then
    echo "Error: deployment-info.json not found. Please run deploy.sh first."
    exit 1
fi

FUNCTION_APP_NAME=$(jq -r '.functionAppName' "${SCRIPT_DIR}/deployment-info.json")
RESOURCE_GROUP=$(jq -r '.resourceGroup' "${SCRIPT_DIR}/deployment-info.json")

# Parse arguments
MODE="${1:-}"
if [ -z "$MODE" ]; then
    echo "Usage: $0 <mode> [shard_count]"
    echo "  mode: singleKey or sharded"
    echo "  shard_count: number of shards (default: 10, only used in sharded mode)"
    exit 1
fi

if [ "$MODE" != "singleKey" ] && [ "$MODE" != "sharded" ]; then
    echo "Error: mode must be 'singleKey' or 'sharded'"
    exit 1
fi

SHARD_COUNT="${2:-10}"

echo -e "${YELLOW}Switching to ${MODE} mode...${NC}"

# Update app settings
az functionapp config appsettings set \
    --name "${FUNCTION_APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}" \
    --settings "RATE_LIMIT_MODE=${MODE}" "RATE_LIMIT_SHARD_COUNT=${SHARD_COUNT}" \
    --output none

# Restart the function app to apply changes
echo -e "${YELLOW}Restarting Function App...${NC}"
az functionapp restart \
    --name "${FUNCTION_APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}"

echo -e "${GREEN}Mode switched to ${MODE}${NC}"
if [ "$MODE" = "sharded" ]; then
    echo "Shard count: ${SHARD_COUNT}"
fi
