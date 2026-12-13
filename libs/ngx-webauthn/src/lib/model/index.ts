/**
 * Public API for model types
 *
 * This file re-exports all model types for easy consumption by the library users.
 */

// Service configuration
export type { RelyingPartyConfig, WebAuthnConfig } from './service-config';

export {
  DEFAULT_WEBAUTHN_CONFIG,
  WEBAUTHN_CONFIG,
  createWebAuthnConfig,
} from './service-config';

// Operation configuration
export type {
  AuthenticateConfig,
  AuthenticateInput,
  PresetName,
  RegisterConfig,
  RegisterInput,
} from './operation-config';

// Remote configuration
export type {
  RemoteAuthenticationRequest,
  RemoteRegistrationRequest,
} from './remote-config';

// Response interfaces (includes both raw and enhanced responses)
export type {
  AuthenticationResponse,
  RegistrationResponse,
  WebAuthnAuthenticationResult,
  WebAuthnRegistrationResult,
  WebAuthnSupport,
} from './response';
