import { expect, test } from '@playwright/test';

const OPTIONS = '/api/webauthn/authenticate/options';
const VERIFY = '/api/webauthn/authenticate/verify';

test('registers through the backend and signs in', async ({
  page,
  context,
}) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Backend mode/ }).click();
  await expect(
    page.getByText('Backend Connected', { exact: true })
  ).toBeVisible();

  await page.getByLabel('Username').first().fill('journey-user');
  await page.getByLabel('Display Name').fill('Journey User');
  await page.getByRole('button', { name: 'Register Credential' }).click();
  await expect(
    page.getByText('Registration verified by the backend for journey-user')
  ).toBeVisible();

  // With a credential held, the page's passkey-autofill request is answered
  // at once by a virtual authenticator, so the first sign-in needs no button.
  // Wait for it to end, so that the button press below is the only ceremony
  // left and the test does not race the autofill request.
  await page.getByRole('tab', { name: 'Preset Authentication' }).click();
  const autofillSignIn = page.getByText(
    'Authentication verified by the backend for journey-user'
  );
  await expect(autofillSignIn).toBeVisible();

  const options = page.waitForResponse((r) => r.url().endsWith(OPTIONS));
  const verify = page.waitForResponse((r) => r.url().endsWith(VERIFY));
  await page
    .getByRole('button', { name: 'Authenticate with Any Credential' })
    .click();
  expect((await options).status()).toBe(200);
  expect(await (await verify).json()).toMatchObject({
    verified: true,
    username: 'journey-user',
  });
  await expect(autofillSignIn).toBeVisible();
});
