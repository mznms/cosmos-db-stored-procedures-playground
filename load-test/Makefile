# k6 負荷テスト用 Makefile

IMAGE_NAME := k6-loadtest
CONTAINER_NAME := k6-loadtest-container

# ホストのUID/GIDを取得
HOST_UID := $(shell id -u)
HOST_GID := $(shell id -g)

# 作業ディレクトリ（load-testディレクトリ）
WORK_DIR := $(shell pwd)

# 親ディレクトリ（infraの情報を読むため）
PARENT_DIR := $(shell dirname $(WORK_DIR))

# 渡されたコマンド（デフォルトは bash）
PASSED_COMMAND ?= /bin/bash

# 環境変数
BASE_URL ?= http://host.docker.internal:7071
SCENARIO ?= single_user_burst

.PHONY: help build docker-run clean shell k6-run

help:
	@echo "k6 Load Test Container"
	@echo ""
	@echo "Usage:"
	@echo "  make build        - Docker イメージをビルド"
	@echo "  make shell        - コンテナ内で bash を起動"
	@echo "  make k6-run       - k6 テストを実行"
	@echo "  make clean        - Docker イメージを削除"
	@echo ""
	@echo "Examples:"
	@echo "  make build"
	@echo "  make shell"
	@echo "  make k6-run SCENARIO=single_user_burst"
	@echo "  ./launch.sh k6 run k6-script.js"

build:
	docker build -t $(IMAGE_NAME) .

docker-run: build
	docker run --rm -it \
		--name $(CONTAINER_NAME) \
		--network host \
		-e HOST_UID=$(HOST_UID) \
		-e HOST_GID=$(HOST_GID) \
		-e BASE_URL=$(BASE_URL) \
		-e SCENARIO=$(SCENARIO) \
		-e USER_PREFIX=loadtest \
		-v $(WORK_DIR):/work \
		-v $(PARENT_DIR)/infra:/infra:ro \
		$(IMAGE_NAME) \
		$(PASSED_COMMAND)

shell: build
	$(MAKE) docker-run PASSED_COMMAND="/bin/bash"

k6-run: build
	$(MAKE) docker-run PASSED_COMMAND="k6 run /work/k6-script.js"

clean:
	docker rmi $(IMAGE_NAME) 2>/dev/null || true
