import { PROVIDER_INFO, type ProviderId } from './providers';

export interface PermissionsApi {
  contains: (permissions: { origins: string[] }) => Promise<boolean>;
  request: (permissions: { origins: string[] }) => Promise<boolean>;
}

export class NoAccessError extends Error {
  public override readonly name = 'NoAccessError';
  public constructor(provider: ProviderId, options?: ErrorOptions) {
    super(
      `Voran has no access to ${PROVIDER_INFO[provider].host}. Grant it on the options page.`,
      options,
    );
  }
}

function origins(provider: ProviderId): { origins: string[] } {
  return { origins: [PROVIDER_INFO[provider].origin] };
}

export async function hasApiAccess(
  permissions: PermissionsApi,
  provider: ProviderId,
): Promise<boolean> {
  try {
    return await permissions.contains(origins(provider));
  } catch {
    return false;
  }
}

export async function requireApiAccess(
  permissions: PermissionsApi,
  provider: ProviderId,
): Promise<void> {
  if (!(await hasApiAccess(permissions, provider))) {
    throw new NoAccessError(provider);
  }
}

export async function requestApiAccess(
  permissions: PermissionsApi,
  provider: ProviderId,
): Promise<boolean> {
  try {
    return await permissions.request(origins(provider));
  } catch {
    return false;
  }
}
