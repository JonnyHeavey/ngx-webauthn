// Core service
export { WebAuthnService } from './lib/services/webauthn.service';

// Configuration system
export {
  DEFAULT_WEBAUTHN_CONFIG,
  WEBAUTHN_CONFIG,
  createWebAuthnConfig,
} from './lib/model/service-config';
export type {
  RelyingPartyConfig,
  WebAuthnConfig,
} from './lib/model/service-config';

// Providers
export { provideWebAuthn } from './lib/providers/webauthn.providers';

// Core models
export type {
  AuthenticateCeremonyOptions,
  AuthenticateConfig,
  PresetName,
  RegisterCeremonyOptions,
  RegisterConfig,
  WebAuthnSupport,
} from './lib/model';

// Error types for enhanced error handling
export {
  AuthenticatorError,
  CeremonyAbortedError,
  CeremonyNotAllowedError,
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  RemoteEndpointError,
  UnsupportedOperationError,
  WebAuthnError,
  WebAuthnErrorType,
  WebAuthnSecurityError,
  WebAuthnTimeoutError,
} from './lib/errors/webauthn.errors';
export type { RemoteErrorContext } from './lib/errors/webauthn.errors';

// Preset configurations
export {
  EXTERNAL_SECURITY_KEY_PRESET,
  PASSKEY_PRESET,
  PLATFORM_AUTHENTICATOR_PRESET,
} from './lib/presets/webauthn.presets';
