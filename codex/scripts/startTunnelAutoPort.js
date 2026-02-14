/* eslint-disable no-console */

const net = require('net');
const { spawn } = require('child_process');

async function isPortFree(port, host = '0.0.0.0') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();

    server.on('error', () => resolve(false));
    server.listen({ port, host }, () => {
      server.close(() => resolve(true));
    });
  });
}

async function findFreePort(startPort, endPort) {
  for (let port = startPort; port <= endPort; port += 1) {
    // Expo typically needs more than one port (packager + devtools/websocket).
    // Require a small contiguous block to avoid "port is being used" after we pick a base.
    // eslint-disable-next-line no-await-in-loop
    const free0 = await isPortFree(port);
    if (!free0) continue;
    // eslint-disable-next-line no-await-in-loop
    const free1 = await isPortFree(port + 1);
    if (!free1) continue;
    // eslint-disable-next-line no-await-in-loop
    const free2 = await isPortFree(port + 2);
    if (!free2) continue;
    return port;
  }
  throw new Error(`No free port found in range ${startPort}-${endPort}`);
}

async function main() {
  const start = Number(process.env.CODEX_TUNNEL_PORT_START || 19000);
  // We need (port, port+1, port+2), so leave headroom.
  const end = Number(process.env.CODEX_TUNNEL_PORT_END || 19100);

  // Default to Expo Go to avoid scanning a dev-client QR code with Expo Go (which can open then immediately close).
  // Set CODEX_TUNNEL_MODE=dev-client to generate a dev-client QR instead.
  const mode = String(process.env.CODEX_TUNNEL_MODE || 'go').toLowerCase();
  const modeArgs = mode === 'dev-client' ? ['--dev-client'] : ['--go'];

  const port = await findFreePort(start, Math.max(start, end - 2));
  console.log(`[CODEX] Starting Expo tunnel on port ${port} (reserve ${port}-${port + 2})...`);

  const args = ['expo', 'start', '--tunnel', ...modeArgs, '--port', String(port)];

  // Use npx so we always use the local Expo CLI from node_modules.
  const child = spawn('npx', args, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env },
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[CODEX] Tunnel start failed:', err);
  console.error('[CODEX] If you already have Expo running, stop it first (only one Metro server is usually needed).');
  process.exit(1);
});
