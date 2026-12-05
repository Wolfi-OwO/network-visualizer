import { Packet } from '../types/index.js';
import { BROADCAST_MAC, GATEWAY, Host, LOCAL_SERVERS } from './packet-sim-hosts.js';
import {
  hex16,
  ipToOctets,
  macToBytes,
  pick,
  randFloat,
  randInt,
  rtt,
} from './packet-sim-helpers.js';
import {
  ethernetBytes,
  generateHexDump,
  getProtocolColor,
  ipv4Header,
  nextHopMacs,
  onesComplement16,
  ttlFor,
} from './packet-sim-bytes.js';
import { baseIpLayer, bytesOf, emitTcp, emitUdp, randomPayload } from './packet-sim-assemble.js';
import { schedule } from './packet-sim-schedule.js';

// ── DNS lookup (query -> response, matching transaction id) ───────────────────
export function emitDnsLookup(
  at: number,
  client: Host,
  resolver: Host,
  domain: string,
  resolvedIp: string,
): number {
  const txid = randInt(0, 0xffff);
  const sport = randInt(49152, 65535);
  emitUdp({
    at,
    src: client,
    dst: resolver,
    srcPort: sport,
    dstPort: 53,
    payload: randomPayload(28),
    protocol: 'DNS',
    info: `Standard query ${hex16(txid)} A ${domain}`,
    dns: {
      transactionId: hex16(txid),
      flags: '0x0100',
      isResponse: false,
      opcode: 'Standard query',
      questions: 1,
      answerRRs: 0,
      authorityRRs: 0,
      additionalRRs: 0,
      queries: [{ name: domain, type: 'A', class: 'IN' }],
      answers: [],
    },
  });
  const respAt = at + rtt(client, resolver);
  emitUdp({
    at: respAt,
    src: resolver,
    dst: client,
    srcPort: 53,
    dstPort: sport,
    payload: randomPayload(60),
    protocol: 'DNS',
    info: `Standard query response ${hex16(txid)} A ${domain} A ${resolvedIp}`,
    dns: {
      transactionId: hex16(txid),
      flags: '0x8180',
      isResponse: true,
      opcode: 'Standard query',
      questions: 1,
      answerRRs: 1,
      authorityRRs: 0,
      additionalRRs: 0,
      queries: [{ name: domain, type: 'A', class: 'IN' }],
      answers: [
        { name: domain, type: 'A', class: 'IN', ttl: 300, dataLength: 4, address: resolvedIp },
      ],
    },
  });
  return respAt;
}

// ── A full TCP web session: handshake -> request/response(s) -> teardown ───────
export function emitWebSession(startAt: number, client: Host, server: Host, secure: boolean): void {
  const sport = randInt(49152, 65535);
  const dport = secure ? 443 : 80;
  const r = rtt(client, server);
  let cSeq = randInt(0, 0xffffffff) >>> 0; // client ISN
  let sSeq = randInt(0, 0xffffffff) >>> 0; // server ISN
  let t = startAt;

  // 3-way handshake (SYN consumes one sequence number on each side)
  emitTcp({
    at: t,
    src: client,
    dst: server,
    srcPort: sport,
    dstPort: dport,
    seq: cSeq,
    ack: 0,
    flags: { syn: true },
    window: 64240,
    protocol: 'TCP',
    info: `${sport} -> ${dport} [SYN] Seq=${cSeq} Win=64240 Len=0 MSS=1460`,
  });
  t += r / 2;
  emitTcp({
    at: t,
    src: server,
    dst: client,
    srcPort: dport,
    dstPort: sport,
    seq: sSeq,
    ack: (cSeq + 1) >>> 0,
    flags: { syn: true, ack: true },
    window: 65160,
    protocol: 'TCP',
    info: `${dport} -> ${sport} [SYN, ACK] Seq=${sSeq} Ack=${(cSeq + 1) >>> 0} Win=65160 Len=0 MSS=1460`,
  });
  cSeq = (cSeq + 1) >>> 0;
  sSeq = (sSeq + 1) >>> 0;
  t += r / 2;
  emitTcp({
    at: t,
    src: client,
    dst: server,
    srcPort: sport,
    dstPort: dport,
    seq: cSeq,
    ack: sSeq,
    flags: { ack: true },
    protocol: 'TCP',
    info: `${sport} -> ${dport} [ACK] Seq=${cSeq} Ack=${sSeq} Win=64240 Len=0`,
  });

  const rounds = randInt(1, 3); // keep-alive request/response rounds
  for (let i = 0; i < rounds; i++) {
    t += randFloat(0.1, 1.5);
    if (secure && i === 0) {
      // TLS Client Hello / Server Hello
      const domain = server.name;
      const chPayload = randomPayload(180);
      emitTcp({
        at: t,
        src: client,
        dst: server,
        srcPort: sport,
        dstPort: dport,
        seq: cSeq,
        ack: sSeq,
        flags: { psh: true, ack: true },
        payload: chPayload,
        protocol: 'TLS',
        info: `Client Hello (SNI=${domain})`,
        tls: {
          contentType: 'Handshake',
          version: 'TLS 1.3',
          length: chPayload.length,
          handshakeType: 'Client Hello',
          cipherSuites: ['TLS_AES_256_GCM_SHA384', 'TLS_CHACHA20_POLY1305_SHA256'],
          serverName: domain,
        },
      });
      cSeq = (cSeq + chPayload.length) >>> 0;
      t += r;
      const shPayload = randomPayload(220);
      emitTcp({
        at: t,
        src: server,
        dst: client,
        srcPort: dport,
        dstPort: sport,
        seq: sSeq,
        ack: cSeq,
        flags: { psh: true, ack: true },
        payload: shPayload,
        protocol: 'TLS',
        info: 'Server Hello, Change Cipher Spec, Encrypted Extensions, Certificate',
        tls: {
          contentType: 'Handshake',
          version: 'TLS 1.3',
          length: shPayload.length,
          handshakeType: 'Server Hello',
        },
      });
      sSeq = (sSeq + shPayload.length) >>> 0;
      t += r / 2;
      emitTcp({
        at: t,
        src: client,
        dst: server,
        srcPort: sport,
        dstPort: dport,
        seq: cSeq,
        ack: sSeq,
        flags: { ack: true },
        protocol: 'TCP',
        info: `${sport} -> ${dport} [ACK] Seq=${cSeq} Ack=${sSeq} Win=64240 Len=0`,
      });
      continue;
    }

    // Plain HTTP request / response (or app data inside an established TLS conn)
    const method = pick(['GET', 'GET', 'GET', 'POST']);
    const uri = pick([
      '/',
      '/index.html',
      '/api/data',
      '/assets/app.js',
      '/style.css',
      '/favicon.ico',
    ]);
    const reqText = `${method} ${uri} HTTP/1.1\r\nHost: ${server.name}\r\nUser-Agent: Mozilla/5.0\r\nAccept: */*\r\n\r\n`;
    const reqPayload = bytesOf(reqText);
    emitTcp({
      at: t,
      src: client,
      dst: server,
      srcPort: sport,
      dstPort: dport,
      seq: cSeq,
      ack: sSeq,
      flags: { psh: true, ack: true },
      payload: reqPayload,
      protocol: secure ? 'TLS' : 'HTTP',
      info: secure ? 'Application Data' : `${method} ${uri} HTTP/1.1`,
      http: secure
        ? undefined
        : {
            isRequest: true,
            method,
            uri,
            version: 'HTTP/1.1',
            headers: { Host: server.name, 'User-Agent': 'Mozilla/5.0', Accept: '*/*' },
          },
    });
    cSeq = (cSeq + reqPayload.length) >>> 0;

    // server ACK of the request
    t += r;
    emitTcp({
      at: t,
      src: server,
      dst: client,
      srcPort: dport,
      dstPort: sport,
      seq: sSeq,
      ack: cSeq,
      flags: { ack: true },
      protocol: 'TCP',
      info: `${dport} -> ${sport} [ACK] Seq=${sSeq} Ack=${cSeq} Win=65160 Len=0`,
    });

    // server response after some processing time
    t += randFloat(1, 25);
    const status = pick([200, 200, 200, 304, 404, 500]);
    const statusMsg: Record<number, string> = {
      200: 'OK',
      304: 'Not Modified',
      404: 'Not Found',
      500: 'Internal Server Error',
    };
    const bodyLen = randInt(120, 1400);
    const respText = `HTTP/1.1 ${status} ${statusMsg[status]}\r\nContent-Type: text/html\r\nContent-Length: ${bodyLen}\r\nServer: nginx/1.24.0\r\n\r\n`;
    const respPayload = [...bytesOf(respText), ...randomPayload(Math.min(bodyLen, 200))];
    emitTcp({
      at: t,
      src: server,
      dst: client,
      srcPort: dport,
      dstPort: sport,
      seq: sSeq,
      ack: cSeq,
      flags: { psh: true, ack: true },
      payload: respPayload,
      protocol: secure ? 'TLS' : 'HTTP',
      info: secure ? 'Application Data' : `HTTP/1.1 ${status} ${statusMsg[status]}`,
      http: secure
        ? undefined
        : {
            isRequest: false,
            version: 'HTTP/1.1',
            statusCode: status,
            statusMessage: statusMsg[status],
            headers: {
              'Content-Type': 'text/html',
              'Content-Length': String(bodyLen),
              Server: 'nginx/1.24.0',
            },
          },
    });
    sSeq = (sSeq + respPayload.length) >>> 0;

    // client ACK of the response
    t += r / 2;
    emitTcp({
      at: t,
      src: client,
      dst: server,
      srcPort: sport,
      dstPort: dport,
      seq: cSeq,
      ack: sSeq,
      flags: { ack: true },
      protocol: 'TCP',
      info: `${sport} -> ${dport} [ACK] Seq=${cSeq} Ack=${sSeq} Win=64240 Len=0`,
    });
  }

  // graceful teardown (client-initiated FIN)
  t += randFloat(0.5, 6);
  emitTcp({
    at: t,
    src: client,
    dst: server,
    srcPort: sport,
    dstPort: dport,
    seq: cSeq,
    ack: sSeq,
    flags: { fin: true, ack: true },
    protocol: 'TCP',
    info: `${sport} -> ${dport} [FIN, ACK] Seq=${cSeq} Ack=${sSeq} Win=64240 Len=0`,
  });
  cSeq = (cSeq + 1) >>> 0;
  t += r / 2;
  emitTcp({
    at: t,
    src: server,
    dst: client,
    srcPort: dport,
    dstPort: sport,
    seq: sSeq,
    ack: cSeq,
    flags: { fin: true, ack: true },
    protocol: 'TCP',
    info: `${dport} -> ${sport} [FIN, ACK] Seq=${sSeq} Ack=${cSeq} Win=65160 Len=0`,
  });
  sSeq = (sSeq + 1) >>> 0;
  t += r / 2;
  emitTcp({
    at: t,
    src: client,
    dst: server,
    srcPort: sport,
    dstPort: dport,
    seq: cSeq,
    ack: sSeq,
    flags: { ack: true },
    protocol: 'TCP',
    info: `${sport} -> ${dport} [ACK] Seq=${cSeq} Ack=${sSeq} Win=64240 Len=0`,
  });
}

// ── ICMP echo session (request/reply pairs with matching id/seq) ─────────────
export function emitPingSession(startAt: number, src: Host, dst: Host): void {
  const identifier = randInt(0, 0xffff);
  const count = randInt(3, 5);
  let t = startAt;
  for (let seq = 1; seq <= count; seq++) {
    emitIcmp(t, src, dst, false, identifier, seq);
    t += rtt(src, dst);
    emitIcmp(t, dst, src, true, identifier, seq);
    t += randFloat(700, 1100); // ping spacing ~1s
  }
}

export function emitIcmp(
  at: number,
  src: Host,
  dst: Host,
  reply: boolean,
  identifier: number,
  seq: number,
): void {
  const data = randomPayload(32);
  const icmpHeader = [
    reply ? 0 : 8,
    0,
    0,
    0,
    (identifier >> 8) & 0xff,
    identifier & 0xff,
    (seq >> 8) & 0xff,
    seq & 0xff,
  ];
  const msg = [...icmpHeader, ...data];
  const cs = onesComplement16(msg);
  msg[2] = (cs >> 8) & 0xff;
  msg[3] = cs & 0xff;
  const ttl = ttlFor(src);
  const ipId = randInt(0, 0xffff);
  const ipH = ipv4Header(src.ip, dst.ip, 1, msg.length, ttl, ipId);
  const { srcMac, dstMac } = nextHopMacs(src, dst);
  const rawBytes = [...ethernetBytes(srcMac, dstMac, 0x0800), ...ipH.bytes, ...msg];
  schedule(at, {
    id: 0,
    timestamp: at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: 'ICMP',
    info: `Echo (ping) ${reply ? 'reply  ' : 'request'}  id=${hex16(identifier)}, seq=${seq}/${seq << 8}, ttl=${ttl}`,
    color: getProtocolColor('ICMP'),
    ethernet: { srcMac, dstMac, etherType: '0x0800', etherTypeName: 'IPv4' },
    ip: baseIpLayer(src.ip, dst.ip, 1, 'ICMP', msg.length, ttl, ipId, ipH.checksum),
    icmp: {
      type: reply ? 0 : 8,
      typeName: reply ? 'Echo (ping) reply' : 'Echo (ping) request',
      code: 0,
      checksum: hex16(cs),
      identifier,
      sequenceNumber: seq,
    },
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

// ── ARP request -> reply ──────────────────────────────────────────────────────
export function emitArpExchange(at: number, asker: Host, target: Host): void {
  emitArp(at, asker, target, false);
  emitArp(at + rtt(asker, target), target, asker, true);
}
export function emitArp(at: number, src: Host, dst: Host, reply: boolean): void {
  const dstMac = reply ? dst.mac : BROADCAST_MAC;
  const arp = [
    0x00,
    0x01,
    0x08,
    0x00,
    0x06,
    0x04,
    0x00,
    reply ? 0x02 : 0x01,
    ...macToBytes(src.mac),
    ...ipToOctets(src.ip),
    ...macToBytes(reply ? dst.mac : '00:00:00:00:00:00'),
    ...ipToOctets(dst.ip),
  ];
  const rawBytes = [...ethernetBytes(src.mac, dstMac, 0x0806), ...arp];
  schedule(at, {
    id: 0,
    timestamp: at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: 'ARP',
    info: reply ? `${src.ip} is at ${src.mac}` : `Who has ${dst.ip}? Tell ${src.ip}`,
    color: getProtocolColor('ARP'),
    ethernet: { srcMac: src.mac, dstMac, etherType: '0x0806', etherTypeName: 'ARP' },
    arp: {
      hardwareType: 1,
      protocolType: '0x0800',
      hardwareSize: 6,
      protocolSize: 4,
      opcode: reply ? 2 : 1,
      opcodeName: reply ? 'reply' : 'request',
      senderMac: src.mac,
      senderIp: src.ip,
      targetMac: reply ? dst.mac : '00:00:00:00:00:00',
      targetIp: dst.ip,
    },
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

// ── DHCP DORA (correlated 4-packet exchange) ─────────────────────────────────
export function emitDhcpDora(at: number, client: Host): void {
  const xid = hex16(randInt(0, 0xffffffff));
  const offered = `10.0.0.${randInt(100, 200)}`;
  const phases: Array<{ phase: 'Discover' | 'Offer' | 'Request' | 'ACK'; fromClient: boolean }> = [
    { phase: 'Discover', fromClient: true },
    { phase: 'Offer', fromClient: false },
    { phase: 'Request', fromClient: true },
    { phase: 'ACK', fromClient: false },
  ];
  let t = at;
  for (const { phase, fromClient } of phases) {
    const src = fromClient ? client : GATEWAY;
    const dst = fromClient ? GATEWAY : client;
    const srcIp = fromClient ? '0.0.0.0' : GATEWAY.ip;
    const dstIp = phase === 'Offer' || phase === 'ACK' ? offered : '255.255.255.255';
    const fields = [
      { key: 'Message Type', value: `Boot ${fromClient ? 'Request (1)' : 'Reply (2)'}` },
      { key: 'DHCP Message Type', value: phase },
      { key: 'Transaction ID', value: xid },
      { key: 'Client MAC', value: client.mac },
      {
        key: 'Your (client) IP',
        value: phase === 'Offer' || phase === 'ACK' ? offered : '0.0.0.0',
      },
      { key: 'DHCP Server', value: GATEWAY.ip },
      { key: 'Subnet Mask', value: '255.255.255.0' },
      { key: 'Router', value: GATEWAY.ip },
      { key: 'DNS', value: '8.8.8.8, 1.1.1.1' },
      { key: 'Lease Time', value: '86400s (1 day)' },
    ];
    emitUdp({
      at: t,
      src: { ...src, ip: srcIp },
      dst: { ...dst, ip: dstIp },
      srcPort: fromClient ? 68 : 67,
      dstPort: fromClient ? 67 : 68,
      payload: randomPayload(240),
      protocol: 'DHCP',
      info: `DHCP ${phase} - Transaction ID ${xid}${phase === 'Offer' || phase === 'ACK' ? ` - ${offered}` : ''}`,
      protoViews: [{ name: 'Dynamic Host Configuration Protocol', summary: `(${phase})`, fields }],
      multicastMac: dstIp === '255.255.255.255' ? BROADCAST_MAC : client.mac,
    });
    t += randFloat(1, 8);
  }
}

// ── Periodic control-plane single packets ────────────────────────────────────
export function emitNtp(at: number, client: Host): void {
  const sport = randInt(49152, 65535);
  emitUdp({
    at,
    src: client,
    dst: GATEWAY,
    srcPort: sport,
    dstPort: 123,
    payload: randomPayload(48),
    protocol: 'NTP',
    info: 'NTP Version 4, client',
    protoViews: [
      {
        name: 'Network Time Protocol',
        summary: '(client)',
        fields: [
          { key: 'Version', value: '4' },
          { key: 'Mode', value: 'client (3)' },
          { key: 'Stratum', value: 'unspecified (0)' },
        ],
      },
    ],
  });
  emitUdp({
    at: at + rtt(client, GATEWAY),
    src: GATEWAY,
    dst: client,
    srcPort: 123,
    dstPort: sport,
    payload: randomPayload(48),
    protocol: 'NTP',
    info: 'NTP Version 4, server',
    protoViews: [
      {
        name: 'Network Time Protocol',
        summary: '(server)',
        fields: [
          { key: 'Version', value: '4' },
          { key: 'Mode', value: 'server (4)' },
          { key: 'Stratum', value: 'secondary reference (2)' },
          { key: 'Reference ID', value: '129.6.15.28' },
        ],
      },
    ],
  });
}

export function emitSnmp(at: number): void {
  const target = LOCAL_SERVERS[0];
  emitUdp({
    at,
    src: GATEWAY,
    dst: target,
    srcPort: randInt(49152, 65535),
    dstPort: 161,
    payload: randomPayload(60),
    protocol: 'SNMP',
    info: 'get-request 1.3.6.1.2.1.1.3.0',
    protoViews: [
      {
        name: 'Simple Network Management Protocol',
        summary: '(get-request)',
        fields: [
          { key: 'Version', value: 'v2c (1)' },
          { key: 'Community', value: 'public' },
          { key: 'OID', value: '1.3.6.1.2.1.1.3.0 (sysUpTime)' },
        ],
      },
    ],
  });
}

export function emitOspfHello(at: number): void {
  const src = GATEWAY;
  const payload = randomPayload(44);
  const ipId = randInt(0, 0xffff);
  const ipH = ipv4Header(src.ip, '224.0.0.5', 89, payload.length, 1, ipId);
  const rawBytes = [
    ...ethernetBytes(src.mac, '01:00:5e:00:00:05', 0x0800),
    ...ipH.bytes,
    ...payload,
  ];
  schedule(at, {
    id: 0,
    timestamp: at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: 'OSPF',
    info: 'Hello Packet',
    color: getProtocolColor('OSPF'),
    ethernet: {
      srcMac: src.mac,
      dstMac: '01:00:5e:00:00:05',
      etherType: '0x0800',
      etherTypeName: 'IPv4',
    },
    ip: baseIpLayer(src.ip, '224.0.0.5', 89, 'OSPF', payload.length, 1, ipId, ipH.checksum),
    protoViews: [
      {
        name: 'Open Shortest Path First',
        summary: '(Hello Packet)',
        fields: [
          { key: 'Version', value: '2' },
          { key: 'Message Type', value: 'Hello Packet (1)' },
          { key: 'Source OSPF Router', value: src.ip },
          { key: 'Area ID', value: '0.0.0.0 (backbone)' },
          { key: 'Hello Interval', value: '10 seconds' },
          { key: 'Dead Interval', value: '40 seconds' },
        ],
      },
    ],
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

export function emitStpBpdu(at: number): void {
  const src = GATEWAY;
  const STP_MAC = '01:80:c2:00:00:00';
  const payload = randomPayload(35);
  const rawBytes = [...ethernetBytes(src.mac, STP_MAC, 0x0026), ...payload];
  schedule(at, {
    id: 0,
    timestamp: at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: 'STP',
    info: 'Conf. Root = 32768/00:1a:2b:3c:4d:00  Cost = 0',
    color: getProtocolColor('STP'),
    ethernet: {
      srcMac: src.mac,
      dstMac: STP_MAC,
      etherType: '0x0026',
      etherTypeName: 'IEEE 802.3',
    },
    protoViews: [
      {
        name: 'Spanning Tree Protocol',
        summary: '(Rapid/Configuration BPDU)',
        fields: [
          { key: 'Protocol', value: 'STP (0x0000)' },
          { key: 'Version', value: 'RSTP (2)' },
          { key: 'Root', value: '32768 / 00:1a:2b:3c:4d:00' },
          { key: 'Hello Time', value: '2' },
          { key: 'Max Age', value: '20' },
          { key: 'Forward Delay', value: '15' },
        ],
      },
    ],
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

export function emitLldp(at: number): void {
  const src = GATEWAY;
  const LLDP_MAC = '01:80:c2:00:00:0e';
  const payload = randomPayload(80);
  const port = `Gi0/${randInt(1, 24)}`;
  const rawBytes = [...ethernetBytes(src.mac, LLDP_MAC, 0x88cc), ...payload];
  schedule(at, {
    id: 0,
    timestamp: at,
    relativeTime: 0,
    length: rawBytes.length,
    capturedLength: rawBytes.length,
    protocol: 'LLDP',
    info: `${src.name} Port ${port} TTL=120`,
    color: getProtocolColor('LLDP'),
    ethernet: { srcMac: src.mac, dstMac: LLDP_MAC, etherType: '0x88cc', etherTypeName: 'LLDP' },
    protoViews: [
      {
        name: 'Link Layer Discovery Protocol',
        fields: [
          { key: 'Chassis ID', value: `MAC (${src.mac})` },
          { key: 'Port ID', value: port },
          { key: 'TTL', value: '120 seconds' },
          { key: 'System Name', value: src.name },
          { key: 'Capabilities', value: 'Bridge, Router' },
        ],
      },
    ],
    hexDump: generateHexDump(rawBytes),
    rawBytes,
  });
}

export function emitMdns(at: number, src: Host): void {
  const name = pick([
    '_services._dns-sd._udp.local',
    '_airplay._tcp.local',
    '_ipp._tcp.local',
    `${src.name}.local`,
  ]);
  emitUdp({
    at,
    src,
    dst: { ...src, ip: '224.0.0.251' },
    srcPort: 5353,
    dstPort: 5353,
    payload: randomPayload(40),
    protocol: 'mDNS',
    info: `Standard query 0x0000 PTR ${name}`,
    multicastMac: '01:00:5e:00:00:fb',
    protoViews: [
      {
        name: 'Multicast DNS',
        fields: [
          { key: 'Type', value: 'Standard query' },
          { key: 'Question', value: `${name}  PTR  IN` },
        ],
      },
    ],
  });
}

export function emitSsdp(at: number, src: Host): void {
  emitUdp({
    at,
    src,
    dst: { ...src, ip: '239.255.255.250' },
    srcPort: randInt(49152, 65535),
    dstPort: 1900,
    payload: randomPayload(120),
    protocol: 'SSDP',
    info: 'M-SEARCH * HTTP/1.1',
    multicastMac: '01:00:5e:7f:ff:fa',
    protoViews: [
      {
        name: 'Simple Service Discovery Protocol',
        fields: [
          { key: 'Method', value: 'M-SEARCH' },
          { key: 'Host', value: '239.255.255.250:1900' },
          { key: 'ST', value: 'ssdp:all' },
          { key: 'Man', value: '"ssdp:discover"' },
        ],
      },
    ],
  });
}
