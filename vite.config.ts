import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

function resolveGitShortSha(): string {
  if (process.env.GITHUB_SHA) {
    return process.env.GITHUB_SHA.slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    return 'local';
  }
}

const buildDate = new Date().toISOString().slice(0, 10);
const gitCommit = resolveGitShortSha();

export default defineConfig({
  base: '/J-Genesis/',
  define: {
    __APP_VERSION__: JSON.stringify('v0.3.9'),
    __APP_PHASE__: JSON.stringify('Phase 3.9'),
    __BUILD_DATE__: JSON.stringify(buildDate),
    __GIT_COMMIT__: JSON.stringify(gitCommit),
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
  },
});
