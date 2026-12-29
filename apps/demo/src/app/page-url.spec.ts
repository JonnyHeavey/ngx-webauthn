import { localhostUrlFor } from './page-url';

describe('localhostUrlFor', () => {
  it.each([
    [
      'http://127.0.0.1:4200/some/path?a=1#top',
      'http://localhost:4200/some/path?a=1#top',
    ],
    ['http://[::1]:4200/some/path', 'http://localhost:4200/some/path'],
    ['https://127.0.0.1/', 'https://localhost/'],
  ])('gives the localhost address of %s', (pageUrl, expected) => {
    expect(localhostUrlFor(pageUrl)).toBe(expected);
  });

  it.each([
    'http://localhost:4200/',
    'https://jonnyheavey.github.io/ngx-webauthn/',
    'http://192.168.1.20:4200/',
    'http://[fd00::1]:4200/',
  ])('gives nothing for %s', (pageUrl) => {
    expect(localhostUrlFor(pageUrl)).toBeNull();
  });
});
