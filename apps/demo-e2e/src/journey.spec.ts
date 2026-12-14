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

  // Focusing the autofill field starts the passkey-autofill request, which a
  // virtual authenticator answers at once, so this sign-in needs no button.
  // Wait for it to end: the button press below then leaves the field, so no
  // new autofill request starts and that press is the only ceremony left.
  await page.getByRole('tab', { name: 'Preset Authentication' }).click();
  await page
    .getByRole('tabpanel', { name: 'Preset Authentication' })
    .getByRole('textbox', { name: 'Username' })
    .focus();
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
