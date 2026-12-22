import securityHeadersCjs from '../../security-headers.cjs';

export interface SecurityHeader {
  key: string;
  value: string;
}

const adapter = securityHeadersCjs as {
  themeScript: string;
  themeScriptHash: string;
  contentSecurityPolicy: (nodeEnv?: string) => string;
  securityHeaders: (nodeEnv?: string) => SecurityHeader[];
};

  // Friendbot origin is allowed only on testnet; on mainnet/futurenet it is omitted.
  const friendbotOrigin = site.network === 'testnet'
    ? origin('https://friendbot.stellar.org')
    : '';

  const connectSources = ["'self'"];
  if (friendbotOrigin) connectSources.push(friendbotOrigin);
  connectSources.push(origin(site.apiUrl));
  connectSources.push(origin(site.rpcUrl));

  // Friendbot origin is allowed only on testnet; on mainnet/futurenet it is omitted.
  const friendbotOrigin = site.network === 'testnet'
    ? origin('https://friendbot.stellar.org')
    : '';

  const connectSources = ["'self'"];
  if (friendbotOrigin) connectSources.push(friendbotOrigin);
  connectSources.push(origin(site.apiUrl));
  connectSources.push(origin(site.rpcUrl));

    `connect-src ${connectSources.join(' ')}`,
export const themeScript: string = adapter.themeScript;
export const THEME_SCRIPT_HASH: string = adapter.themeScriptHash;

export function contentSecurityPolicy(
  nodeEnv: string = process.env.NODE_ENV ?? 'production',
): string {
  return adapter.contentSecurityPolicy(nodeEnv);
}

export function securityHeaders(
  nodeEnv: string = process.env.NODE_ENV ?? 'production',
): SecurityHeader[] {
  return adapter.securityHeaders(nodeEnv);
}
