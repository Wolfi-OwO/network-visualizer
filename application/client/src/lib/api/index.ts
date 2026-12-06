// Barrel for the API layer — one module per backend resource.
export { api } from './client.ts'
export { auth } from './auth.ts'
export type { AuthUser, ProvidersInfo } from './auth.ts'
export { system } from './system.ts'
export type { Metrics } from './system.ts'
export { users } from './users.ts'
export { account } from './account.ts'
export type { AdminUser, Role } from './users.ts'
export { packets } from './packets.ts'
export { capture } from './capture.ts'
export { cidr } from './cidr.ts'
export { network } from './networks.ts'
export type {
  ValidationReport,
  ValidationFinding,
  Severity,
  ControlPlaneReport,
  VersionSummary,
  ExampleInfo,
} from './networks.ts'
export { send } from './traces.ts'
export type { TraceHop, TraceResult } from './traces.ts'
