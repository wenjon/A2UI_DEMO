import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {a2uiLlmPlugin} from './server/plugin.ts';

const shim = (name: string) => fileURLToPath(new URL(`./src/local/shim/${name}.ts`, import.meta.url));

export default defineConfig({
  plugins: [react(), a2uiLlmPlugin()],
  // WEB 侧把 node 内置换成本地 shim；服务端插件在 Node 里跑，不受影响。
  resolve: {
    alias: {
      'node:fs': shim('fs'),
      'node:path': shim('path'),
      'node:url': shim('url'),
    },
  },
  // App 里以 file:///android_asset/renderer/index.html 加载，资源必须是相对路径。
  base: './',
  build: {chunkSizeWarningLimit: 4000},
  // 控制台的预览 iframe 写死 http://127.0.0.1:5173，Windows 上 localhost 可能只解析到 ::1，
  // 所以这里显式绑定 IPv4，避免「预览里一直转圈」。
  server: {host: '127.0.0.1', port: 5173, open: false, watch: {ignored: ['**/.edge-cdp/**']}},
});
