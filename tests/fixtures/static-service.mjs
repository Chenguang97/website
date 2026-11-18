// Explicit legacy/static environment for existing behavioral fixtures. No network
// error is converted to demo by production code; emulate the exact static server.
export function installStaticServiceTransport(window) {
  window.fetch = async () => ({
    ok: false, status: 404,
    headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/json' : null },
    text: async () => JSON.stringify({ error: '接口不存在。' }),
  });
}
