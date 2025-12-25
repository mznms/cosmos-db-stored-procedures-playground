#!/bin/bash
# ============================================================================
# Cleanup Script - Delete all deployed resources
# ============================================================================

set -e

RESOURCE_GROUP="${RESOURCE_GROUP:-ratelimiter-rg}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${YELLOW}========================================${NC}"
echo -e "${YELLOW}Cleanup: Distributed Rate Limiter${NC}"
echo -e "${YELLOW}========================================${NC}"
echo ""
echo -e "${RED}WARNING: This will delete the resource group '${RESOURCE_GROUP}' and all its resources!${NC}"
echo ""
read -p "Are you sure you want to proceed? (y/N) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Cleanup cancelled."
    exit 0
fi

echo -e "${YELLOW}Deleting resource group...${NC}"
az group delete --name "${RESOURCE_GROUP}" --yes --no-wait

echo -e "${GREEN}Resource group deletion initiated (running in background).${NC}"
echo "You can check the status with: az group show --name ${RESOURCE_GROUP}"
