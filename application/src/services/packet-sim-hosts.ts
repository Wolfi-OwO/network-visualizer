export interface Host {
  ip: string;
  mac: string;
  name: string;
  kind: 'gateway' | 'client' | 'server' | 'dns' | 'internet';
}

export const GATEWAY: Host = {
  ip: '10.0.0.1',
  mac: '00:1a:2b:3c:4d:01',
  name: 'gateway',
  kind: 'gateway',
};

export const CLIENTS: Host[] = [
  { ip: '10.0.0.10', mac: '00:1a:2b:3c:4d:10', name: 'pc1', kind: 'client' },
  { ip: '10.0.0.11', mac: '00:1a:2b:3c:4d:11', name: 'pc2', kind: 'client' },
  { ip: '10.0.0.12', mac: '00:1a:2b:3c:4d:12', name: 'laptop', kind: 'client' },
];

export const LOCAL_SERVERS: Host[] = [
  { ip: '10.0.0.20', mac: '00:1a:2b:3c:4d:20', name: 'intranet', kind: 'server' },
  { ip: '10.0.0.21', mac: '00:1a:2b:3c:4d:21', name: 'fileserver', kind: 'server' },
];

export const DNS_SERVERS: Host[] = [
  { ip: '8.8.8.8', mac: 'aa:bb:cc:dd:ee:ff', name: 'dns-google', kind: 'dns' },
  { ip: '1.1.1.1', mac: 'aa:bb:cc:00:11:22', name: 'dns-cloudflare', kind: 'dns' },
];

export const INTERNET: Host[] = [
  { ip: '93.184.216.34', mac: 'bb:cc:dd:ee:ff:00', name: 'example.com', kind: 'internet' },
  { ip: '151.101.1.140', mac: 'cc:dd:ee:ff:00:11', name: 'fastly-cdn', kind: 'internet' },
  { ip: '172.217.23.110', mac: 'dd:ee:ff:00:11:22', name: 'google', kind: 'internet' },
  { ip: '140.82.121.4', mac: 'ee:ff:00:11:22:33', name: 'github', kind: 'internet' },
];

export const BROADCAST_MAC = 'ff:ff:ff:ff:ff:ff';
