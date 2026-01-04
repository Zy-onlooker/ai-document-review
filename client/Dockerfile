FROM qlchat-prod-acr-registry.cn-hangzhou.cr.aliyuncs.com/common/node:23
WORKDIR /app
COPY ./client .
# RUN sed -i 's/dl-cdn.alpinelinux.org/mirrors.aliyun.com/g' /etc/apk/repositories
RUN npm install -g pnpm && \
    pnpm config set registry https://registry.npmmirror.com && \
    pnpm install && \
    pnpm build
ENV PORT=80
ENTRYPOINT ["pnpm", "start"]