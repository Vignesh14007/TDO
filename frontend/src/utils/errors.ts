import axios from 'axios';

export function getErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  if (axios.isAxiosError(err)) {
    if (!err.response) {
      return 'Cannot reach the server. It may be waking up, please retry in a few seconds.';
    }
    const detail = (err.response.data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === 'string') {
      return detail;
    }
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) => (item && typeof item.msg === 'string' ? item.msg.replace(/^Value error, /, '') : ''))
        .filter(Boolean);
      if (messages.length > 0) {
        return messages.join('. ');
      }
    }
  }
  return fallback;
}
