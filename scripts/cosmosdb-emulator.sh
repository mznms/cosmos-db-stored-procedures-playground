#!/bin/bash
# ============================================================================
# Cosmos DB Emulator 管理スクリプト
# ============================================================================

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# エミュレータの固定キー（公式ドキュメントより）
EMULATOR_KEY="C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw=="
EMULATOR_ENDPOINT="https://127.0.0.1:8081"

# ホストIPを取得（WSL2やLinuxでのDocker接続用）
get_host_ip() {
    # WSL2の場合
    if grep -q microsoft /proc/version 2>/dev/null; then
        ip route show | grep -i default | awk '{ print $3}'
    else
        # 通常のLinux/macOS
        echo "127.0.0.1"
    fi
}

start_emulator() {
    echo -e "${YELLOW}Starting Cosmos DB Emulator...${NC}"

    export HOST_IP=$(get_host_ip)
    echo "Host IP: ${HOST_IP}"

    cd "$PROJECT_DIR"
    docker compose up -d cosmosdb

    echo -e "${YELLOW}Waiting for emulator to be ready (this may take 1-2 minutes)...${NC}"

    # ヘルスチェックを待つ
    local max_attempts=60
    local attempt=0
    while [ $attempt -lt $max_attempts ]; do
        if curl -fsk "${EMULATOR_ENDPOINT}/_explorer/emulator.pem" > /dev/null 2>&1; then
            echo -e "${GREEN}Cosmos DB Emulator is ready!${NC}"
            break
        fi
        attempt=$((attempt + 1))
        echo -n "."
        sleep 2
    done
    echo ""

    if [ $attempt -eq $max_attempts ]; then
        echo -e "${RED}Timeout waiting for emulator to start${NC}"
        echo "Check logs with: docker compose logs cosmosdb"
        exit 1
    fi

    # 証明書をエクスポート
    echo -e "${YELLOW}Exporting emulator certificate...${NC}"
    curl -fsk "${EMULATOR_ENDPOINT}/_explorer/emulator.pem" > "$PROJECT_DIR/cosmosdb-emulator.pem"
    echo -e "${GREEN}Certificate saved to cosmosdb-emulator.pem${NC}"

    echo ""
    echo -e "${GREEN}========================================${NC}"
    echo -e "${GREEN}Cosmos DB Emulator is running!${NC}"
    echo -e "${GREEN}========================================${NC}"
    echo ""
    echo "Endpoint: ${EMULATOR_ENDPOINT}"
    echo "Key: ${EMULATOR_KEY}"
    echo ""
    echo "Explorer: https://localhost:8081/_explorer/index.html"
    echo ""
    echo -e "${YELLOW}Note: Your browser will show a security warning for the self-signed certificate.${NC}"
    echo ""
}

stop_emulator() {
    echo -e "${YELLOW}Stopping Cosmos DB Emulator...${NC}"
    cd "$PROJECT_DIR"
    docker compose down
    echo -e "${GREEN}Emulator stopped.${NC}"
}

status_emulator() {
    if curl -fsk "${EMULATOR_ENDPOINT}/_explorer/emulator.pem" > /dev/null 2>&1; then
        echo -e "${GREEN}Cosmos DB Emulator is running${NC}"
        echo "Endpoint: ${EMULATOR_ENDPOINT}"
    else
        echo -e "${YELLOW}Cosmos DB Emulator is not running${NC}"
    fi
}

setup_database() {
    echo -e "${YELLOW}Setting up database and container...${NC}"

    # Node.jsスクリプトでセットアップ
    cd "$PROJECT_DIR"

    # 環境変数を設定してセットアップスクリプトを実行
    NODE_TLS_REJECT_UNAUTHORIZED=0 \
    COSMOS_ENDPOINT="${EMULATOR_ENDPOINT}" \
    COSMOS_KEY="${EMULATOR_KEY}" \
    npx ts-node scripts/setup-cosmos.ts

    echo -e "${GREEN}Database setup complete!${NC}"
}

show_local_settings() {
    echo ""
    echo "Add these to your local.settings.json:"
    echo ""
    echo "{"
    echo "  \"Values\": {"
    echo "    \"COSMOS_ENDPOINT\": \"${EMULATOR_ENDPOINT}\","
    echo "    \"COSMOS_KEY\": \"${EMULATOR_KEY}\","
    echo "    \"COSMOS_DATABASE\": \"ratelimiter\","
    echo "    \"COSMOS_CONTAINER\": \"RateLimits\","
    echo "    \"NODE_TLS_REJECT_UNAUTHORIZED\": \"0\""
    echo "  }"
    echo "}"
    echo ""
}

case "${1:-help}" in
    start)
        start_emulator
        show_local_settings
        ;;
    stop)
        stop_emulator
        ;;
    status)
        status_emulator
        ;;
    setup)
        setup_database
        ;;
    restart)
        stop_emulator
        sleep 2
        start_emulator
        ;;
    logs)
        docker compose logs -f cosmosdb
        ;;
    settings)
        show_local_settings
        ;;
    help|*)
        echo "Cosmos DB Emulator Management"
        echo ""
        echo "Usage: $0 <command>"
        echo ""
        echo "Commands:"
        echo "  start    - Start the Cosmos DB Emulator"
        echo "  stop     - Stop the Cosmos DB Emulator"
        echo "  status   - Check if emulator is running"
        echo "  setup    - Create database and container"
        echo "  restart  - Restart the emulator"
        echo "  logs     - Show emulator logs"
        echo "  settings - Show local.settings.json values"
        echo ""
        ;;
esac
