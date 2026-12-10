/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_BASE define o caminho base. Em GitHub Pages de repositório: "/nome-do-repo/".
// O workflow de deploy preenche esse valor automaticamente.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'] },
});
