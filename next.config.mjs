/** @type {import('next').NextConfig} */
const nextConfig = {
  // Режим сервера: задан GN_API_URL (адрес geonote-api) — данные идут через /api/v1.
  // Без него приложение работает на демо-данных в браузере, как раньше.
  env: {
    NEXT_PUBLIC_GN_API: process.env.GN_API_URL ? "1" : "",
  },
  // Для Docker-образа (server/docker-compose.yml, профиль web)
  output: process.env.GN_STANDALONE ? "standalone" : undefined,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
