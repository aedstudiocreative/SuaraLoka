export async function onRequestGet(): Promise<Response> {
  return new Response(
    JSON.stringify({
      port: 443,
      udp: {
        boundPort: 41234,
        multicastGroup: '239.255.42.99',
        localLanIps: ['cloudflare-edge'],
        packetsSent: 0,
        packetsReceived: 0,
        bytesTransferred: 0,
        lastUdpRttMs: null,
        transportMode: 'Cloudflare Edge WebSocket + Offline RF Mesh',
      },
      lanUrls: [],
      connectedPeers: 1,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
