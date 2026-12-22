// Isolate local tests from any deployment credentials exported in the shell.
for (const key of [
  'GEMINI_API_KEY',
  'AI_API_KEY',
  'REDIS_URL',
  'HUB_ONLY',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
])
  delete process.env[key]
