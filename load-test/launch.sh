#!/bin/bash
# ============================================================================
# k6 コンテナ起動スクリプト
#
# 使用例:
#   ./launch.sh                           # bash を起動
#   ./launch.sh k6 --help                 # k6 のヘルプを表示
#   ./launch.sh k6 run k6-script.js       # k6 テストを実行
#   BASE_URL=http://localhost:7071 ./launch.sh k6 run k6-script.js
# ============================================================================

set -e

# Docker がインストールされているか確認
if ! command -v docker &> /dev/null; then
    echo "Error: Docker is not installed."
    echo "Please install Docker and try again."
    echo ""
    echo "For Ubuntu:"
    echo "    sudo apt install docker.io"
    echo "    sudo usermod -aG docker \$USER"
    echo ""
    echo "For other systems, see: https://docs.docker.com/get-docker/"
    exit 1
fi

# スクリプトのディレクトリを取得
SCRIPT_DIR=$(dirname "$(readlink -f "$0")")

# 引数をそのまま渡す
PASSED_COMMAND="$@" make -C "$SCRIPT_DIR" docker-run
