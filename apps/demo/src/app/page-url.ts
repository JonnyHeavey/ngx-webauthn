import { InjectionToken } from '@angular/core';

/** The address the page was opened at. */
export const PAGE_URL = new InjectionToken<string>('PAGE_URL', {
  factory: () => window.location.href,
});

/** As `URL.hostname` gives them: an IPv6 address keeps its brackets. */
const LOOPBACK_ADDRESSES = ['127.0.0.1', '[::1]'];

/**
 * The same page on `localhost`, for a page opened on a loopback IP address,
 * where no ceremony can work: WebAuthn takes no IP address as a relying party
 * id. Null for any other host.
 */
export function localhostUrlFor(pageUrl: string): string | null {
  const url = new URL(pageUrl);
  if (!LOOPBACK_ADDRESSES.includes(url.hostname)) {
    return null;
  }
  url.hostname = 'localhost';
  return url.href;
}
