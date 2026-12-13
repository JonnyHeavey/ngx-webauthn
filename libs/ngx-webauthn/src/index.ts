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

// Core models and response types
export type {
  AuthenticateConfig,
  AuthenticationResponse,
  PresetName,
  RegisterConfig,
  WebAuthnSupport,
} from './lib/model';

// Error types for enhanced error handling
export {
  AuthenticatorError,
  InvalidOptionsError,
  InvalidRemoteOptionsError,
  NetworkError,
  RemoteEndpointError,
  SecurityError,
  TimeoutError,
  UnsupportedOperationError,
  UserCancelledError,
  WebAuthnError,
} from './lib/errors/webauthn.errors';

// Preset configurations
export {
  EXTERNAL_SECURITY_KEY_PRESET,
  PASSKEY_PRESET,
  PLATFORM_AUTHENTICATOR_PRESET,
} from './lib/presets/webauthn.presets';
