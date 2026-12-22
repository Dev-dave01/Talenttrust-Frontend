import { stellarConfig } from './config';

/**
 * Returns the configured Stellar network passphrase, honouring any
 * NEXT_PUBLIC_NETWORK_PASSPHRASE override.
 */
export function expectedPassphrase(): string {
  return stellarConfig.passphrase;
}
