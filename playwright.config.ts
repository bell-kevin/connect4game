import { defineConfig, devices } from '@playwright/test';

/** Plays the built game in real browsers, at the same path GitHub Pages uses. */
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  timeout: 20_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/connect4game/`,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx vite preview --base /connect4game/ --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/connect4game/`,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'], viewport: { width: 427, height: 795 }, colorScheme: 'dark' } },
    { name: 'iphone', use: { ...devices['iPhone 14'] } },
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        // Two browsers on one test machine can't look up each other's hidden address, so don't hide it.
        launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
      },
    },
  ],
});
