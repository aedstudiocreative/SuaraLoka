interface CfWebSocketPair {
  0: WebSocket;
  1: WebSocket & { accept: () => void };
}

declare const WebSocketPair: {
  new (): CfWebSocketPair;
};

const activePeers = new Set<WebSocket>();

export async function onRequestGet(context: { request: Request }): Promise<Response> {
  const upgradeHeader = context.request.headers.get('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket Upgrade', { status: 426 });
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  activePeers.add(server);

  const peerId = `cf-${crypto.randomUUID().slice(0, 8)}`;

  server.send(
    JSON.stringify({
      type: 'init',
      selfId: peerId,
      channels: [
        {
          id: 'ch-umum',
          name: 'Kanal Umum LAN',
          frequencyMhz: '446.00625',
          description: 'Komunikasi terbuka seluruh perangkat',
          isEncrypted: false,
          createdBy: 'Cloudflare Edge',
          createdAt: Date.now(),
          udpPortOffset: 0,
        },
        {
          id: 'ch-keamanan',
          name: 'Grup Keamanan E2EE',
          frequencyMhz: '446.06875',
          description: 'Kanal terenkripsi AES-256-GCM (frasa sandi uji: loka2026)',
          isEncrypted: true,
          keySalt: 'suaraloka-salt-keamanan-v1',
          createdBy: 'Cloudflare Edge',
          createdAt: Date.now(),
          udpPortOffset: 2,
        },
      ],
      members: [
        {
          id: peerId,
          callsign: `Unit-${peerId.slice(-4).toUpperCase()}`,
          status: 'online',
          activeChannelId: 'ch-umum',
          monitoredChannelIds: ['ch-umum'],
          joinedAt: Date.now(),
          lastSeenAt: Date.now(),
          lanIp: 'Edge',
        },
      ],
      messages: [],
      scheduledCalls: [],
    })
  );

  server.addEventListener('message', (event) => {
    for (const peer of activePeers) {
      if (peer !== server && peer.readyState === WebSocket.OPEN) {
        try {
          peer.send(event.data);
        } catch {
          activePeers.delete(peer);
        }
      }
    }
  });

  server.addEventListener('close', () => {
    activePeers.delete(server);
  });

  return new Response(null, { status: 101, webSocket: client } as ResponseInit & {
    webSocket: WebSocket;
  });
}
