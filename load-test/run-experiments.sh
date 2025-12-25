#!/bin/bash
# ============================================================================
# Run Load Test Experiments
# ============================================================================

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INFRA_DIR="${SCRIPT_DIR}/../infra"

# k6 コマンド: launch.sh（Docker経由）を優先、なければシステムの k6
if [ -x "${SCRIPT_DIR}/launch.sh" ]; then
    USE_DOCKER=true
else
    USE_DOCKER=false
    K6_CMD="k6"
fi

# Load deployment info if available
if [ -f "${INFRA_DIR}/deployment-info.json" ]; then
    BASE_URL=$(jq -r '.functionAppUrl' "${INFRA_DIR}/deployment-info.json")
else
    BASE_URL="${BASE_URL:-http://localhost:7071}"
fi

# Create results directory
mkdir -p "${SCRIPT_DIR}/results"

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}Rate Limiter Load Test Experiments${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo "Base URL: ${BASE_URL}"
echo ""

run_test() {
    local scenario=$1
    local mode=$2
    local description=$3

    echo -e "${CYAN}----------------------------------------${NC}"
    echo -e "${CYAN}Experiment: ${description}${NC}"
    echo -e "${CYAN}Scenario: ${scenario}, Mode: ${mode}${NC}"
    echo -e "${CYAN}----------------------------------------${NC}"

    # Switch mode if needed
    if [ -f "${INFRA_DIR}/deployment-info.json" ]; then
        echo -e "${YELLOW}Switching to ${mode} mode...${NC}"
        "${INFRA_DIR}/switch-mode.sh" "${mode}"
        sleep 5  # Wait for restart
    fi

    # Run k6 test
    local timestamp=$(date +%Y%m%d_%H%M%S)
    local result_file="results/${scenario}_${mode}_${timestamp}.json"

    # 環境変数を設定してk6を実行
    if [ "$USE_DOCKER" = true ]; then
        # Docker 経由で実行
        # コンテナ内では /work にマウントされる
        BASE_URL="${BASE_URL}" \
        SCENARIO="${scenario}" \
        "${SCRIPT_DIR}/launch.sh" k6 run \
            --out "json=/work/results/${scenario}_${mode}_${timestamp}.json" \
            /work/k6-script.js
    else
        # ローカルの k6 で実行
        BASE_URL="${BASE_URL}" \
        SCENARIO="${scenario}" \
        "${K6_CMD}" run \
            --out "json=${SCRIPT_DIR}/results/${scenario}_${mode}_${timestamp}.json" \
            "${SCRIPT_DIR}/k6-script.js"
    fi

    echo ""
    echo -e "${GREEN}Results saved to: ${SCRIPT_DIR}/${result_file}${NC}"
    echo ""
}

# Main menu
case "${1:-menu}" in
    1|single_user_burst_single)
        run_test "single_user_burst" "singleKey" "Single User Burst (Hot Partition)"
        ;;
    2|single_user_burst_sharded)
        run_test "single_user_burst" "sharded" "Single User Burst (Sharded)"
        ;;
    3|multi_user_steady_single)
        run_test "multi_user_steady" "singleKey" "Multi User Steady (SingleKey)"
        ;;
    4|multi_user_steady_sharded)
        run_test "multi_user_steady" "sharded" "Multi User Steady (Sharded)"
        ;;
    5|ramp_up_single)
        run_test "ramp_up" "singleKey" "Ramp Up Test (SingleKey)"
        ;;
    6|ramp_up_sharded)
        run_test "ramp_up" "sharded" "Ramp Up Test (Sharded)"
        ;;
    all)
        echo "Running all experiments..."
        run_test "single_user_burst" "singleKey" "Single User Burst (Hot Partition)"
        sleep 10
        run_test "single_user_burst" "sharded" "Single User Burst (Sharded)"
        sleep 10
        run_test "multi_user_steady" "singleKey" "Multi User Steady (SingleKey)"
        sleep 10
        run_test "multi_user_steady_sharded" "sharded" "Multi User Steady (Sharded)"
        ;;
    menu|*)
        echo "Usage: $0 <experiment>"
        echo ""
        echo "Available experiments:"
        echo "  1 | single_user_burst_single  - Single user, high burst, singleKey mode (hot partition)"
        echo "  2 | single_user_burst_sharded - Single user, high burst, sharded mode"
        echo "  3 | multi_user_steady_single  - Multiple users, steady load, singleKey mode"
        echo "  4 | multi_user_steady_sharded - Multiple users, steady load, sharded mode"
        echo "  5 | ramp_up_single           - Ramp up test, singleKey mode"
        echo "  6 | ramp_up_sharded          - Ramp up test, sharded mode"
        echo "  all                          - Run all experiments sequentially"
        echo ""
        echo "Example:"
        echo "  $0 1                          # Run experiment 1"
        echo "  BASE_URL=http://localhost:7071 $0 1   # Run locally"
        ;;
esac
