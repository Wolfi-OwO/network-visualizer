import { mergeConfig } from 'vite';
import base from './vite.config';
const t = { target: 'https://netviz.woofi-developments.at', changeOrigin: true, cookieDomainRewrite: 'localhost' };
export default mergeConfig(base, { server: { port: 5203, strictPort: true, proxy: { '/api': t, '/auth': t } } });
