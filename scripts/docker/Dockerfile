# Debian trixie matches the TeX Live 2025, LibreOffice, Poppler, and fontconfig toolchain verified for the strict transfer matrix; Node 24 matches setup-node.
# For immutable environment reproduction pass pinned image digests as build args.
ARG NODE_IMAGE=node:24-bookworm-slim
ARG OS_IMAGE=debian:trixie
FROM ${NODE_IMAGE} AS node
FROM ${OS_IMAGE}
ENV DEBIAN_FRONTEND=noninteractive PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers PATH=/opt/venv/bin:$PATH
COPY --from=node /usr/local/ /usr/local/
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libatomic1 python3 python3-venv poppler-utils unzip \
    texlive-luatex texlive-xetex texlive-latex-extra texlive-plain-generic lmodern libreoffice-writer \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/venv
WORKDIR /opt/deps
COPY package.json package-lock.json ./
COPY vendor/ vendor/
COPY fidelity-requirements.txt ./
RUN npm ci --no-audit --no-fund && python -m pip install --no-cache-dir -r fidelity-requirements.txt \
    && node node_modules/playwright-core/cli.js install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* \
    && chmod -R a+rX /opt/deps /opt/pw-browsers /opt/venv
COPY entrypoint.sh docx-native.sh /usr/local/bin/
RUN chmod 755 /usr/local/bin/entrypoint.sh /usr/local/bin/docx-native.sh
ENV HOME=/tmp/test-home LANG=C.UTF-8
USER 1000:1000
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
