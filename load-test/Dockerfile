FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && \
    apt-get install -y \
        curl \
        gnupg \
        ca-certificates \
        sudo \
        bash-completion \
        less \
        vim \
        jq \
        gosu

# k6 のインストール
# https://grafana.com/docs/k6/latest/set-up/install-k6/
RUN curl -fsSL https://dl.k6.io/key.gpg | gpg --dearmor -o /usr/share/keyrings/k6-archive-keyring.gpg && \
    echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" | tee /etc/apt/sources.list.d/k6.list && \
    apt-get update && \
    apt-get install -y k6

# クリーンアップ
RUN apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Set root password
RUN echo "root:root" | chpasswd

# ubuntu ユーザーを1000からどかすために新しい UID を指定
ARG TMP_UID=3000
ARG TMP_GID=3000
RUN usermod -u ${TMP_UID} ubuntu && \
    find /home -user 1000 -exec chown -h ${TMP_UID} {} \; 2>/dev/null || true
RUN groupmod -g ${TMP_GID} ubuntu && \
    find /home -group 1000 -exec chown -h :${TMP_GID} {} \; 2>/dev/null || true

# 一時的なユーザーを作る（entrypoint.sh で UID を動的に変更）
ARG USERNAME=user
ARG USER_UID=2000
ARG USER_GID=$USER_UID
RUN groupadd --gid $USER_GID $USERNAME \
    && useradd --uid $USER_UID --gid $USER_GID -m $USERNAME

# sudo できるようにパスワードを設定し、sudo グループに追加
RUN echo "user:user" | chpasswd && \
    usermod -aG sudo user

# 作業ディレクトリ
WORKDIR /work

# エントリポイント
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["/bin/bash"]
