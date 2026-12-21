/** Call the same-origin API. Vercel forwards /api to the Express service. */
export async function api(path, { body, accountId, allowSignedOut = false } = {}) {
  const options = { cache: 'no-store' };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json', 'X-Ledgerly-Request': '1' };
    options.body = JSON.stringify(body);
  }
  if (accountId) options.headers = { ...options.headers, 'X-Ledgerly-Account': accountId };
  const response = await fetch('/api/' + path, options);
  if (response.status === 204 || (allowSignedOut && response.status === 401)) return null;
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw Object.assign(new Error(problem.error || 'Unable to reach your ledger.'), {
      status: response.status,
    });
  }
  return response.json();
}
