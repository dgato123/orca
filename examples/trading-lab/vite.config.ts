import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base: the build works at a domain root or under any sub-path.
export default defineConfig({ base: './', plugins: [react()] })
