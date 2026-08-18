export type EndpointValidation =
  | { valid: true; url: string }
  | { valid: false; message: string };

export function validateAndJoinEndpoint(
  baseUrl: string,
  endpoint: string,
): EndpointValidation {
  const trimmedBase = baseUrl.trim();
  const trimmedEndpoint = endpoint.trim();
  let parsedBase: URL;

  try {
    parsedBase = new URL(trimmedBase);
  } catch {
    return { valid: false, message: 'Enter a valid base URL.' };
  }

  if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
    return { valid: false, message: 'The base URL must use HTTP or HTTPS.' };
  }
  if (parsedBase.username || parsedBase.password) {
    return {
      valid: false,
      message: 'Put credentials in the API key field, not the URL.',
    };
  }
  if (parsedBase.search || parsedBase.hash) {
    return {
      valid: false,
      message: 'The base URL cannot contain a query or fragment.',
    };
  }
  if (!trimmedEndpoint.startsWith('/')) {
    return { valid: false, message: 'The endpoint must start with a slash.' };
  }
  if (trimmedEndpoint.includes('?') || trimmedEndpoint.includes('#')) {
    return {
      valid: false,
      message: 'The endpoint cannot contain a query or fragment.',
    };
  }

  const basePath = parsedBase.pathname.replace(/\/+$/, '');
  const endpointPath = trimmedEndpoint.replace(/^\/+/, '');
  parsedBase.pathname = `${basePath}/${endpointPath}`.replace(/\/{2,}/g, '/');
  return { valid: true, url: parsedBase.toString() };
}
