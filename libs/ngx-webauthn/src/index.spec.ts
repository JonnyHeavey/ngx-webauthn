import { join } from 'node:path';
import * as ts from 'typescript';
import * as api from './index';

describe('the public API', () => {
  it.each([
    'TimeoutError',
    'SecurityError',
    'NetworkError',
    'UserCancelledError',
  ])('exports nothing named %s', (name) => {
    expect(Object.keys(api)).not.toContain(name);
  });

  it('exports the renamed and added error classes and WebAuthnErrorType', () => {
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'CeremonyNotAllowedError',
        'CeremonyAbortedError',
        'WebAuthnTimeoutError',
        'WebAuthnSecurityError',
        'WebAuthnErrorType',
      ])
    );
  });
});

describe('the exported names, types included', () => {
  /**
   * Asks the compiler for every name `index.ts` exports. A runtime check
   * cannot see an interface or a type alias, which D22 lists.
   */
  function exportedNames(): string[] {
    const entry = join(__dirname, 'index.ts');
    const program = ts.createProgram([entry], {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
      types: [],
      skipLibCheck: true,
      noEmit: true,
    });
    const checker = program.getTypeChecker();
    const source = program.getSourceFile(entry);
    if (!source) {
      throw new Error('index.ts is not part of the program');
    }
    const module = checker.getSymbolAtLocation(source);
    if (!module) {
      throw new Error('index.ts exports nothing');
    }
    return checker
      .getExportsOfModule(module)
      .map((symbol) => symbol.name)
      .sort();
  }

  it('is the list that D22 sets, and nothing else', () => {
    expect(exportedNames()).toEqual(
      [
        'AuthenticateCeremonyOptions',
        'AuthenticateConfig',
        'AuthenticatorError',
        'CeremonyAbortedError',
        'CeremonyAlreadyPendingError',
        'CeremonyNotAllowedError',
        'DEFAULT_WEBAUTHN_CONFIG',
        'EXTERNAL_SECURITY_KEY_PRESET',
        'InvalidOptionsError',
        'InvalidRemoteOptionsError',
        'PASSKEY_PRESET',
        'PLATFORM_AUTHENTICATOR_PRESET',
        'PresetName',
        'RegisterCeremonyOptions',
        'RegisterConfig',
        'RemoteEndpointError',
        'RemoteErrorContext',
        'UnsupportedOperationError',
        'WEBAUTHN_CONFIG',
        'WebAuthnConfig',
        'WebAuthnError',
        'WebAuthnErrorType',
        'WebAuthnSecurityError',
        'WebAuthnService',
        'WebAuthnSupport',
        'WebAuthnTimeoutError',
        'createWebAuthnConfig',
        'provideWebAuthn',
      ].sort()
    );
  });

  it.each([
    'WebAuthnErrorType',
    'RemoteErrorContext',
    'WebAuthnSupport',
    'RegisterConfig',
    'AuthenticateConfig',
    'PresetName',
    'WebAuthnConfig',
  ])('exports %s, which a public signature names', (name) => {
    expect(exportedNames()).toContain(name);
  });

  it.each([
    'EnhancedRelyingParty',
    'FlexibleUserId',
    'FlexibleChallenge',
    'FlexibleCredentialDescriptors',
    'RemoteRegistrationRequest',
    'RemoteAuthenticationRequest',
    'RegisterInput',
    'AuthenticateInput',
    'RelyingPartyConfig',
  ])('exports no alias named %s', (name) => {
    expect(exportedNames()).not.toContain(name);
  });
});
