#!/bin/bash
# エントリポイントスクリプト
# ホストユーザーの UID/GID に合わせてコンテナ内ユーザーを調整

set -e

# 環境変数から UID/GID を取得（デフォルトは 1000）
HOST_UID=${HOST_UID:-1000}
HOST_GID=${HOST_GID:-1000}
USERNAME="user"

# 現在の UID/GID と異なる場合のみ変更
CURRENT_UID=$(id -u $USERNAME)
CURRENT_GID=$(id -g $USERNAME)

if [ "$HOST_GID" != "$CURRENT_GID" ]; then
    groupmod -g $HOST_GID $USERNAME 2>/dev/null || true
fi

if [ "$HOST_UID" != "$CURRENT_UID" ]; then
    usermod -u $HOST_UID $USERNAME 2>/dev/null || true
fi

# ホームディレクトリの所有権を修正
chown -R $USERNAME:$USERNAME /home/$USERNAME 2>/dev/null || true

# /work ディレクトリが存在する場合、書き込み可能にする
if [ -d /work ]; then
    chown $USERNAME:$USERNAME /work 2>/dev/null || true
fi

# results ディレクトリがあれば所有権を設定
if [ -d /work/results ]; then
    chown -R $USERNAME:$USERNAME /work/results 2>/dev/null || true
fi

# 引数がある場合はそのコマンドを実行、なければ bash
if [ $# -eq 0 ]; then
    exec gosu $USERNAME /bin/bash
else
    exec gosu $USERNAME "$@"
fi
